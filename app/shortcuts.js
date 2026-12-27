'use strict';
// Retter snarveier til Nattugle som peker feil. Når programmet byttes ut under en oppdatering, flyttes det gamle til en
// midlertidig mappe. Brukes en snarvei akkurat da, følger Windows etter dit, og snarveien blir ødelagt når mappen slettes.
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
        const to = target.toLowerCase();
        // Brukeren kan ha laget andre snarveier med samme navn. De røres ikke.
        if (to === exe.toLowerCase() || !(to.startsWith(dir) || to.endsWith('\\old-install\\nattugle.exe'))) continue;
        shell.writeShortcutLink(link, 'replace', { target: exe, cwd: path.dirname(exe), icon: exe, iconIndex: 0, appUserModelId: 'no.nattugle.chromium' });
      } catch (e) { console.error(e); }
    }
  }
};
