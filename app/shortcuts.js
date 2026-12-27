'use strict';
// Retter snarveier til Nattugle som peker feil. Brukes en snarvei mens programmet byttes ut under en oppdatering,
// kan Windows peke den til en annen fil i programmappen, og da åpnes den hver gang.
const fs = require('node:fs');
const path = require('node:path');
const { app, shell } = require('electron');

module.exports = function repair() {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  const exe = process.execPath, dir = path.dirname(exe).toLowerCase() + path.sep, roaming = app.getPath('appData');
  const places = [path.join(roaming, 'Microsoft/Windows/Start Menu/Programs'), app.getPath('desktop'), path.join(roaming, 'Microsoft/Internet Explorer/Quick Launch/User Pinned/TaskBar')];
  for (const place of places) {
    let names = [];
    try { names = fs.readdirSync(place).filter((n) => /^nattugle.*\.lnk$/i.test(n)); } catch {}
    for (const n of names) {
      const link = path.join(place, n);
      try {
        const { target } = shell.readShortcutLink(link);
        // Bare snarveier til noe i vår egen mappe røres. Brukeren kan ha laget andre med samme navn.
        if (target.toLowerCase() === exe.toLowerCase() || !target.toLowerCase().startsWith(dir)) continue;
        shell.writeShortcutLink(link, 'replace', { target: exe, cwd: path.dirname(exe), icon: exe, iconIndex: 0, appUserModelId: 'no.nattugle.chromium' });
      } catch (e) { console.error(e); }
    }
  }
};
