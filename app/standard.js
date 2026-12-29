'use strict';
// Er Nattugle standardnettleseren? Windows lar bare brukeren selv velge, så vi viser vei til riktig sted.
const path = require('node:path');
const { app, shell } = require('electron');
const { MAC } = require('./mac');

module.exports = {
  /** 'ja', 'nei', eller 'ukjent' når programmet ikke er installert. */
  async state() {
    if (!app.isPackaged && !process.env.NATTUGLE_TEST) return 'ukjent';
    // Spørsmålet under henter også ikonet til programmet, og det kan låse hele nettleseren på en Mac.
    if (MAC) return ['https', 'http'].every((p) => app.isDefaultProtocolClient(p)) ? 'ja' : 'nei';
    try {
      const of = async (url) => path.normalize((await app.getApplicationInfoForProtocol(url)).path).toLowerCase() === process.execPath.toLowerCase();
      return (await of('https://')) && (await of('http://')) ? 'ja' : 'nei';
    } catch { return 'nei'; }
  },
  // På Mac er det systemet som spør brukeren.
  choose: async () => (MAC ? void (app.setAsDefaultProtocolClient('http') && app.setAsDefaultProtocolClient('https')) : shell.openExternal('ms-settings:defaultapps?registeredAppUser=Nattugle').catch(() => shell.openExternal('ms-settings:defaultapps'))),
};
