'use strict';
// Kjører i hver ramme før siden selv, atskilt fra sidens egne skript.
const { ipcRenderer, webFrame, contextBridge } = require('electron');

const post = (m) => ipcRenderer.send('page', m);
const on = (f) => { ipcRenderer.on('page', (_, m) => f(m)); };

/** Kjører `code` i sidens verden. Koden henter forbindelsen under et tilfeldig navn og sletter den straks. */
function inject(code) {
  const key = 'n' + crypto.getRandomValues(new Uint32Array(3)).join('');
  contextBridge.executeInMainWorld({
    func: (k, port) => Object.defineProperty(window, k, { value: port, configurable: true }),
    args: [key, { post, on }],
  });
  webFrame.executeJavaScript(code.replaceAll('__NATTUGLE_PORT__', key)).catch(() => {});
}

if (location.protocol === 'nattugle:') {
  contextBridge.exposeInMainWorld('nattugle', { post, on });
} else if (/^https?:$/.test(location.protocol)) {
  const code = ipcRenderer.sendSync('script', location.href);
  if (code) inject(code);
  on((m) => { if (m.t === 'picker') inject(m.code); });
}
