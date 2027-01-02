'use strict';
// Fyller hull i chrome.* for utvidelser, etter at electron-chrome-extensions har lagt inn sitt.
// Uten dette stopper en utvidelse helt på det første kallet som mangler.
const { contextBridge, ipcRenderer } = require('electron');

if (process.type === 'service-worker' || location.protocol === 'chrome-extension:') {
  contextBridge.executeInMainWorld({
    func: (send, hear) => {
      if (!globalThis.chrome?.runtime?.id) return;
      // Mens skriptet til bakgrunnsdelen kjører for første gang, holder motoren en lås som hovedtråden kan stå og vente på.
      // Den første tegningen på et lerret venter på hovedtråden, så da stopper begge for godt. Derfor huskes tegningene
      // imens, og gjøres i samme rekkefølge rett etterpå. Kontekstens egenskaper settes også med en gang, så de kan leses.
      let drawn = Promise.resolve();
      if (globalThis.ServiceWorkerGlobalScope && globalThis.OffscreenCanvasRenderingContext2D) {
        const wait = [], fresh = new Set(), undo = [];
        const swap = (o, name, make) => { const d = Object.getOwnPropertyDescriptor(o, name); if (!d?.configurable) return; undo.push(() => Object.defineProperty(o, name, d)); Object.defineProperty(o, name, { ...d, ...make(d) }); };
        const later = (ctx, f) => { fresh.add(ctx); wait.push(f); };
        const flush = () => {
          while (undo.length) undo.pop()();
          for (const c of fresh) c.reset(); // egenskapene er alt satt, og skal følge tegningene på nytt
          for (const f of wait.splice(0)) try { f(); } catch {}
          fresh.clear();
        };
        drawn = new Promise((r) => setTimeout(() => { flush(); r(); }));
        const P = OffscreenCanvasRenderingContext2D.prototype, C = OffscreenCanvas.prototype;
        const now = new Set(['constructor', 'canvas', 'measureText', 'createImageData', 'createLinearGradient', 'createRadialGradient', 'createConicGradient', 'createPattern', 'getContextAttributes', 'isContextLost', 'getLineDash', 'getTransform', 'isPointInPath', 'isPointInStroke']);
        for (const name of Object.getOwnPropertyNames(P)) if (!now.has(name)) swap(P, name, (d) => {
          if (d.set) return { set(v) { d.set.call(this, v); later(this, () => d.set.call(this, v)); } };
          if (name === 'getImageData') return { value(x, y, w, h, o) { const to = new ImageData(Math.abs(w), Math.abs(h), o); later(this, () => to.data.set(d.value.call(this, x, y, w, h, o).data)); return to; } };
          return typeof d.value === 'function' ? { value(...a) { later(this, () => d.value.apply(this, a)); } } : {};
        });
        for (const name of ['width', 'height']) swap(C, name, (d) => ({ set(v) { d.set.call(this, v); wait.push(() => d.set.call(this, v)); } }));
        swap(C, 'convertToBlob', (d) => ({ value(...a) { return drawn.then(() => d.value.apply(this, a)); } }));
        swap(C, 'transferToImageBitmap', (d) => ({ value() { flush(); return d.value.call(this); } })); // må ha bildet nå
        swap(globalThis, 'createImageBitmap', (d) => ({ value(...a) { return drawn.then(() => d.value.apply(globalThis, a)); } }));
      }
      const event = () => ({ addListener() {}, removeListener() {}, hasListener: () => false, hasListeners: () => false });
      const answer = (value) => (...a) => { const f = a.at(-1); if (typeof f === 'function') return void queueMicrotask(() => f(value)); return Promise.resolve(value); };
      const fill = (o, extra) => { if (o) for (const [k, v] of Object.entries(extra)) if (!(k in o)) try { o[k] = v; } catch {} };
      for (const a of [chrome.action, chrome.browserAction]) fill(a, { enable: answer(), disable: answer(), isEnabled: answer(true), getUserSettings: answer({ isOnToolbar: true }), setBadgeTextColor: answer(), getBadgeTextColor: answer([255, 255, 255, 255]) });
      if (chrome.contextMenus) chrome.contextMenus.update = (id, { onclick, ...rest }, done) => { const p = send(chrome.runtime.id, 'contextMenus.update', id, rest).catch(() => {}); if (done) p.then(() => done()); return done ? undefined : p; };
      // Beskjedene kommer frem i rekkefølge, så svaret trenger ikke vente. Ellers rekker Bitwarden å tømme menyen midt i at den bygges.
      if (chrome.contextMenus) for (const k of ['create', 'removeAll']) {
        const f = chrome.contextMenus[k];
        chrome.contextMenus[k] = (...a) => { const done = typeof a.at(-1) === 'function' ? a.pop() : null, r = f(...a); if (!done) return r; queueMicrotask(() => done()); return k === 'create' ? r : undefined; };
      }
      // Et ikon utvidelsen har tegnet selv, sendes som bilde.
      for (const a of [chrome.action, chrome.browserAction]) {
        if (!a?.setIcon || !globalThis.OffscreenCanvas) continue;
        const draw = async (d) => { const c = new OffscreenCanvas(d.width, d.height); c.getContext('2d').putImageData(d, 0, 0); return `data:image/png;base64,${btoa(String.fromCharCode(...new Uint8Array(await (await c.convertToBlob()).arrayBuffer())))}`; };
        a.setIcon = (details, done) => {
          const p = (async () => {
            await drawn;
            const { tabId, path, imageData } = details, sizes = imageData && Object.entries(imageData instanceof ImageData ? { [imageData.width]: imageData } : imageData);
            await send(chrome.runtime.id, 'browserAction.setIcon', { tabId, ...(sizes ? { imageData: Object.fromEntries(await Promise.all(sizes.map(async ([k, v]) => [k, await draw(v)]))) } : { path }) });
          })().catch(() => {});
          if (done) p.then(() => done());
          return done ? undefined : p;
        };
      }
      // Bibliotekets hendelser mangler hasListener, og klarer ikke å fjerne en lytter igjen.
      const proto = Object.getPrototypeOf(chrome.tabs?.onUpdated || {}), { addListener } = proto;
      if (addListener && proto !== Object.prototype) {
        const sets = new WeakMap(), of = (e) => { if (!sets.has(e)) sets.set(e, new Set()); return sets.get(e); };
        Object.assign(proto, {
          addListener(f) { const s = of(this), first = !s.size && !s.on; s.add(f); if (first) { s.on = true; addListener.call(this, (...a) => { for (const g of [...s]) g(...a); }); } },
          removeListener(f) { of(this).delete(f); }, hasListener(f) { return of(this).has(f); }, hasListeners() { return of(this).size > 0; }, addRules() {}, removeRules() {}, getRules() {},
        });
      }
      fill(chrome.tabs, { move: answer([]), duplicate: answer(), highlight: answer(), captureVisibleTab: answer(''), group: answer(-1), ungroup: answer(), getZoom: answer(1), setZoom: answer(), detectLanguage: answer('und'), onMoved: event(), onAttached: event(), onDetached: event(), onHighlighted: event(), onZoomChange: event() });
      // Biblioteket fryser `chrome`, men noen utvidelser legger til noe selv. Mange bruker `browser` i stedet.
      // De får derfor en åpen kopi med de samme funksjonene, under begge navnene.
      const own = {};
      const m = chrome.runtime.getManifest?.() || {}, asked = [...(m.permissions || []), ...(m.optional_permissions || [])];
      for (const k of Object.keys(chrome)) if (k !== 'cookies' || asked.includes(k)) own[k] = chrome[k];
      // Trafikken kommer fra Nattugle, for motoren melder ikke fra selv (se extension-requests.js).
      if (chrome.webRequest) {
        const heard = new Map(); // nummer → { event, f, … }
        let last = 0;
        const tell = () => send(chrome.runtime.id, 'webRequest.listen', [...heard].map(([n, { f, ...l }]) => ({ n, ...l }))).catch(() => {});
        hear((to, details) => { for (const n of to) try { heard.get(n)?.f(details); } catch (e) { console.error(e); } });
        const on = (event) => {
          const of = (f) => [...heard].find(([, l]) => l.event === event && l.f === f)?.[0];
          return {
            addListener(f, filter) { if (of(f)) return; heard.set(++last, { event, f, urls: filter?.urls || ['<all_urls>'], types: filter?.types, tabId: filter?.tabId }); tell(); },
            removeListener(f) { if (heard.delete(of(f))) tell(); }, hasListener: (f) => !!of(f), hasListeners: () => [...heard.values()].some((l) => l.event === event),
          };
        };
        own.webRequest = { ...chrome.webRequest };
        for (const e of ['onBeforeRequest', 'onBeforeRedirect', 'onResponseStarted', 'onCompleted', 'onErrorOccurred']) own.webRequest[e] = on(e);
      }
      for (const name of ['chrome', 'browser']) try { Object.defineProperty(globalThis, name, { value: own, configurable: true, writable: true }); } catch {}
      fill(chrome.commands, { update: answer(), reset: answer(), onCommand: event() });
    },
    args: [(id, name, ...a) => ipcRenderer.invoke('crx-msg', id, name, ...a), (f) => { ipcRenderer.on('nattugle-trafikk', (_, to, details) => f(to, details)); }],
  });
}
