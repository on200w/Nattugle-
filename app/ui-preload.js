'use strict';
const { ipcRenderer, contextBridge } = require('electron');
contextBridge.exposeInMainWorld('app', {
  words: () => ipcRenderer.sendSync('words'),
  send: (t, m = {}) => ipcRenderer.send('ui', { ...m, t }),
  suggest: (typed, complete) => ipcRenderer.invoke('suggest', typed, complete),
  on: (f) => { ipcRenderer.on('ui', (_, m) => f(m)); },
});
