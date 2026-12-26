'use strict';
// Oppdateringer. Motoren må holdes fersk, så nye versjoner hentes i bakgrunnen og legges inn når Nattugle lukkes.
const { app } = require('electron');

module.exports = ({ say }) => {
  let updater = null, ready = false, again = false;
  function start() {
    if (!app.isPackaged) return;
    updater = require('electron-updater').autoUpdater;
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = false; // finish() gjør det, etter at alt er lagret
    updater.allowDowngrade = false;
    updater.logger = null;
    updater.on('error', () => {}); // uten nett prøver vi bare igjen senere
    updater.on('update-downloaded', (i) => {
      ready = true;
      say(`Nattugle ${i.version} er klar, og legges inn neste gang du lukker nettleseren.`, 'restart', 'Start på nytt nå', 0);
    });
    const look = () => { if (!ready) updater.checkForUpdates().catch(() => {}); };
    setTimeout(look, 15e3);
    setInterval(look, 4 * 3600e3);
  }
  return {
    start,
    restart: () => { again = true; },
    /** Kalles helt til slutt. Gir true hvis installeren tar over og avslutter programmet. */
    finish() {
      if (!ready) return false;
      try { updater.quitAndInstall(true, again); return true; } catch { return false; }
    },
  };
};
