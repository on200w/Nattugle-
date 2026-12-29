'use strict';
// Er Nattugle standardnettleseren? Windows lar bare brukeren selv velge, så vi viser vei til riktig sted.
const path = require('node:path');
const { app, shell } = require('electron');
const { MAC, bundle } = require('./mac');

module.exports = {
  /** 'ja', 'nei', eller 'ukjent' når programmet ikke er installert. */
  async state() {
    if (!app.isPackaged && !process.env.NATTUGLE_TEST) return 'ukjent';
    try {
      const of = async (url) => path.normalize((await app.getApplicationInfoForProtocol(url)).path).toLowerCase() === (MAC ? bundle() : process.execPath).toLowerCase();
      return (await of('https://')) && (await of('http://')) ? 'ja' : 'nei';
    } catch { return 'nei'; }
  },
  // På Mac er det systemet som spør brukeren.
  choose: async () => (MAC ? void (app.setAsDefaultProtocolClient('http') && app.setAsDefaultProtocolClient('https')) : shell.openExternal('ms-settings:defaultapps?registeredAppUser=Nattugle').catch(() => shell.openExternal('ms-settings:defaultapps'))),
};
