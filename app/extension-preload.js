'use strict';
// Fyller hull i chrome.* for utvidelser, etter at electron-chrome-extensions har lagt inn sitt.
// Uten dette stopper en utvidelse helt på det første kallet som mangler.
const { contextBridge, ipcRenderer } = require('electron');

if (process.type === 'service-worker' || location.protocol === 'chrome-extension:') {
  contextBridge.executeInMainWorld({
    func: (send) => {
      if (!globalThis.chrome?.runtime?.id) return;
      const event = () => ({ addListener() {}, removeListener() {}, hasListener: () => false, hasListeners: () => false });
      const answer = (value) => (...a) => { const f = a.at(-1); if (typeof f === 'function') return void queueMicrotask(() => f(value)); return Promise.resolve(value); };
      const fill = (o, extra) => { if (o) for (const [k, v] of Object.entries(extra)) if (!(k in o)) try { o[k] = v; } catch {} };
      for (const a of [chrome.action, chrome.browserAction]) fill(a, { enable: answer(), disable: answer(), isEnabled: answer(true), getUserSettings: answer({ isOnToolbar: true }), setBadgeTextColor: answer(), getBadgeTextColor: answer([255, 255, 255, 255]) });
      fill(chrome.contextMenus, { update: (id, props, done) => { const { onclick, ...rest } = props; const p = send(chrome.runtime.id, 'contextMenus.update', id, rest); if (done) p.then(() => done()); return done ? undefined : p; } });
      fill(chrome.tabs, { move: answer([]), duplicate: answer(), highlight: answer(), captureVisibleTab: answer(''), group: answer(-1), ungroup: answer(), getZoom: answer(1), setZoom: answer(), detectLanguage: answer('und'), onMoved: event(), onAttached: event(), onDetached: event(), onHighlighted: event(), onZoomChange: event() });
      fill(chrome.commands, { update: answer(), reset: answer(), onCommand: event() });
    },
    args: [(id, name, ...a) => ipcRenderer.invoke('crx-msg', id, name, ...a)],
  });
}
