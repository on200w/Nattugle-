'use strict';
// Fyller hull i chrome.* for utvidelser, etter at electron-chrome-extensions har lagt inn sitt.
// Uten dette stopper en utvidelse helt på det første kallet som mangler.
const { contextBridge, ipcRenderer } = require('electron');

if (process.type === 'service-worker' || location.protocol === 'chrome-extension:') {
  contextBridge.executeInMainWorld({
    func: (send) => {
      if (!globalThis.chrome?.runtime?.id) return;
      // Mange utvidelser tegner ikonet sitt mens bakgrunnsdelen starter. Uten et skjermkort som svarer, stopper den der og
      // kommer aldri i gang. Bildet skal uansett leses tilbake med en gang, så det tegnes av prosessoren.
      if (globalThis.ServiceWorkerGlobalScope && globalThis.OffscreenCanvas) {
        const { getContext } = OffscreenCanvas.prototype;
        OffscreenCanvas.prototype.getContext = function (type, options) { return getContext.call(this, type, type === '2d' ? { ...options, willReadFrequently: true } : options); };
      }
      const event = () => ({ addListener() {}, removeListener() {}, hasListener: () => false, hasListeners: () => false });
      const answer = (value) => (...a) => { const f = a.at(-1); if (typeof f === 'function') return void queueMicrotask(() => f(value)); return Promise.resolve(value); };
      const fill = (o, extra) => { if (o) for (const [k, v] of Object.entries(extra)) if (!(k in o)) try { o[k] = v; } catch {} };
      for (const a of [chrome.action, chrome.browserAction]) fill(a, { enable: answer(), disable: answer(), isEnabled: answer(true), getUserSettings: answer({ isOnToolbar: true }), setBadgeTextColor: answer(), getBadgeTextColor: answer([255, 255, 255, 255]) });
      if (chrome.contextMenus) chrome.contextMenus.update = (id, { onclick, ...rest }, done) => { const p = send(chrome.runtime.id, 'contextMenus.update', id, rest).catch(() => {}); if (done) p.then(() => done()); return done ? undefined : p; };
      // Et ikon utvidelsen har tegnet selv, sendes som bilde.
      for (const a of [chrome.action, chrome.browserAction]) {
        if (!a?.setIcon || !globalThis.OffscreenCanvas) continue;
        const draw = async (d) => { const c = new OffscreenCanvas(d.width, d.height); c.getContext('2d').putImageData(d, 0, 0); return `data:image/png;base64,${btoa(String.fromCharCode(...new Uint8Array(await (await c.convertToBlob()).arrayBuffer())))}`; };
        a.setIcon = (details, done) => {
          const p = (async () => {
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
      for (const k of Object.keys(chrome)) own[k] = chrome[k];
      for (const name of ['chrome', 'browser']) try { Object.defineProperty(globalThis, name, { value: own, configurable: true, writable: true }); } catch {}
      fill(chrome.commands, { update: answer(), reset: answer(), onCommand: event() });
    },
    args: [(id, name, ...a) => ipcRenderer.invoke('crx-msg', id, name, ...a)],
  });
}
