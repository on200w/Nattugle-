'use strict';
// Er Nattugle standardnettleseren? Windows lar bare brukeren selv velge, så vi viser vei til riktig sted.
const path = require('node:path');
const { app, shell } = require('electron');

module.exports = {
  /** 'ja', 'nei', eller 'ukjent' når programmet ikke er installert. */
  async state() {
    if (!app.isPackaged && !process.env.NATTUGLE_TEST) return 'ukjent';
    try {
      const of = async (url) => path.normalize((await app.getApplicationInfoForProtocol(url)).path).toLowerCase() === process.execPath.toLowerCase();
      return (await of('https://')) && (await of('http://')) ? 'ja' : 'nei';
    } catch { return 'nei'; }
  },
  choose: () => shell.openExternal('ms-settings:defaultapps?registeredAppUser=Nattugle').catch(() => shell.openExternal('ms-settings:defaultapps')),
};
