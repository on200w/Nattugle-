'use strict';
const { tr } = require('./lang');
// Oppdateringer. Motoren må holdes fersk, så nye versjoner hentes i bakgrunnen og legges inn når Nattugle lukkes.
const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');
const mac = require('./mac');

module.exports = ({ say }) => {
  let updater = null, ready = '', again = false, asked = false, fresh = ''; // fresh: den nye versjonen, pakket ut på Mac
  const tell = () => say(tr('Nattugle {0} er klar, og legges inn neste gang du lukker nettleseren.', ready), 'restart', tr('Start på nytt nå'), 0);
  /** `soon`: Nattugle krasjer tidlig, så rettelsen må hentes før det skjer igjen. */
  function start(soon = false) {
    if (!app.isPackaged || (mac.MAC && !mac.replaceable())) return;
    updater = require('electron-updater').autoUpdater;
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = false; // finish() gjør det, etter at alt er lagret
    updater.allowDowngrade = false;
    updater.logger = null;
    if (mac.MAC) {
      // Apples egen vei krever en betalt signatur. Filen er alt kontrollert mot SHA-512 i utgivelsen når vi får den her.
      updater.disableDifferentialDownload = true;
      updater.updateDownloaded = async (_, e) => { fresh = await mac.unpack(e.downloadedFile); updater.dispatchUpdateDownloaded(e); return []; };
    }
    // electron-updater lager et fast nummer for hver bruker og sender det med hver gang. Det skal ingen kjenne oss igjen på.
    const headers = updater.computeFinalHeaders.bind(updater);
    updater.computeFinalHeaders = (h) => { const all = headers(h); for (const k of Object.keys(all)) if (/staging/i.test(k)) delete all[k]; return all; };
    updater.getOrCreateStagingUserId = async () => '00000000-0000-0000-0000-000000000000';
    fs.rm(path.join(app.getPath('userData'), '.updaterId'), { force: true }, () => {});
    updater.on('error', () => {}); // uten nett prøver vi bare igjen senere
    updater.on('update-downloaded', (i) => { ready = i.version; asked = false; tell(); });
    const look = () => { if (!ready) updater.checkForUpdates().then((r) => r?.downloadPromise).catch(() => {}); };
    setTimeout(look, soon ? 500 : 15e3);
    setInterval(look, 4 * 3600e3);
  }
  return {
    start,
    /** Brukeren spør selv, og skal alltid få et svar. */
    async check() {
      if (ready) return tell();
      if (!updater) return say(mac.MAC && app.isPackaged ? tr('Flytt Nattugle til Programmer, så kan den oppdatere seg.') : tr('Oppdateringer virker bare i den installerte utgaven.'));
      if (asked) return;
      asked = true;
      say(tr('Ser etter ny versjon …'), null, '', 0);
      try {
        const r = await updater.checkForUpdates();
        if (!r?.isUpdateAvailable) return say(tr('Du har den nyeste versjonen, {0}.', app.getVersion()));
        say(tr('Henter Nattugle {0} …', r.updateInfo.version), null, '', 0);
        await r.downloadPromise;
      } catch { if (!ready) say(tr('Fikk ikke sett etter ny versjon. Prøv igjen senere.')); } finally { asked = false; }
    },
    restart: () => { again = true; },
    /** Kalles helt til slutt. Gir true hvis installeren tar over og avslutter programmet. */
    finish() {
      if (!ready) return false;
      if (mac.MAC) {
        try { mac.swap(fresh); } catch (e) { console.error(e); }
        if (again) mac.reopen();
        return false;
      }
      // Ber brukeren om omstart, vises installeringen. Den kan ta et halvt minutt, og uten den ser det ut som ingenting skjer.
      try { updater.quitAndInstall(!again, again); return true; } catch { return false; }
    },
  };
};
