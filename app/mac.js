'use strict';
const { tr } = require('./lang');
// Det som er annerledes på Mac: menylinjen øverst på skjermen, nøkkelringen, merking av nedlastinger og innlegging av nye versjoner.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');
const { systemPreferences } = require('electron');

const MAC = process.platform === 'darwin';
/** Selve programmet, som /Applications/Nattugle.app. */
const bundle = () => path.resolve(process.execPath, '../../..');

/** Kjører et av Apples egne verktøy. `input` sendes inn uten å vises i listen over programmer som kjører. */
const run = (file, args, input) => new Promise((ok, no) => {
  const p = execFile(file, args, { timeout: 120e3 }, (e, out) => (e ? no(e) : ok(out)));
  if (input !== undefined) p.stdin.end(input);
});

// ---- menylinjen ----

const FIRST = { newtab: 'Ny fane', secret: 'Åpne inkognito', reopen: 'Åpne lukket fane igjen', close: 'Lukk fanen' };
/** `act` gjør en handling, `keys` er tasten for hver av dem slik kjernen skriver den. */
function menuBar(Menu, { act, keys, report, checkUpdate }) {
  const line = { type: 'separator' };
  const it = (label, id, combo = keys[id]) => ({
    label, click: () => act(id),
    // Piltastene flytter markøren i tekstfelt, så dem får ikke menylinjen ta. De virker likevel, se preload.js.
    ...(combo && !/(Left|Right|Up|Down|Home|End)$/.test(combo) && { accelerator: /Tab$/.test(combo) ? combo : combo.replace('Ctrl', 'Cmd') }),
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Nattugle', submenu: [
      { role: 'about', label: tr('Om Nattugle') }, { label: tr('Se etter ny versjon'), click: checkUpdate }, line, it(tr('Innstillinger …'), 'settings'), it(tr('Utvidelser'), 'extensions'), it(tr('Passord'), 'passwords'), line,
      { role: 'services', label: tr('Tjenester') }, line, { role: 'hide', label: tr('Skjul Nattugle') }, { role: 'hideOthers', label: tr('Skjul andre') }, { role: 'unhide', label: tr('Vis alle') }, line, { role: 'quit', label: tr('Avslutt Nattugle') },
    ] },
    { label: tr('Arkiv'), submenu: [...Object.entries(FIRST).map(([id, label]) => it(tr(label), id)), line, it(tr('Skriv ut …'), 'print', 'Ctrl+P')] },
    { label: tr('Rediger'), submenu: [
      { role: 'undo', label: tr('Angre') }, { role: 'redo', label: tr('Gjør om') }, line, { role: 'cut', label: tr('Klipp ut') }, { role: 'copy', label: tr('Kopier') }, { role: 'paste', label: tr('Lim inn') },
      { role: 'pasteAndMatchStyle', label: tr('Lim inn som ren tekst') }, { role: 'selectAll', label: tr('Marker alt') }, line, it(tr('Søk på siden'), 'find', 'Ctrl+F'),
    ] },
    { label: tr('Vis'), submenu: [
      it(tr('Last på nytt'), 'reload'), line, it(tr('Større'), 'zoomin', 'Ctrl+Plus'), it(tr('Mindre'), 'zoomout', 'Ctrl+-'), it(tr('Vanlig størrelse'), 'zoom0', 'Ctrl+0'), line,
      it(tr('Faner øverst eller på siden'), 'sidetabs'), it(tr('Bokmerkelinjen'), 'marksbar'), it(tr('Fullskjerm'), 'fullscreen'),
    ] },
    { label: tr('Gå'), submenu: [it(tr('Tilbake'), 'back'), it(tr('Frem'), 'forward'), it(tr('Startsiden'), 'home'), line, it(tr('Bokmerker'), 'bookmarks'), it(tr('Historikk'), 'history'), it(tr('Nedlastinger'), 'downloads')] },
    { role: 'window', label: tr('Vindu'), submenu: [{ role: 'minimize', label: tr('Minimer') }, { role: 'zoom', label: 'Zoom' }, line, it(tr('Neste fane'), 'next'), it(tr('Forrige fane'), 'prev'), it(tr('Neste arbeidsområde'), 'nextroom')] },
    { role: 'help', label: tr('Hjelp'), submenu: [it(tr('Velkomstsiden'), 'welcome'), it(tr('Nytt i Nattugle'), 'nytt'), { label: tr('Meld feil eller send forslag'), click: report }] },
  ]));
}

// ---- nøkkelringen ----

/**
 * Nøkkelen til passordfilen. Den ligger i nøkkelringen til brukeren og hentes med Apples eget verktøy. Motorens egen
 * måte er knyttet til signaturen, som er ny i hver versjon, og ville spurt etter Mac-passordet etter hver oppdatering.
 */
async function secretKey(account = 'passord') {
  const of = ['-s', 'Nattugle', '-a', account];
  const read = async () => { const k = Buffer.from((await run('/usr/bin/security', ['find-generic-password', ...of, '-w'])).trim(), 'hex'); if (k.length !== 32) throw new Error(tr('Nøkkelen i nøkkelringen er skadet')); return k; };
  try { return await read(); } catch (e) { if (e.code !== 44) throw e; } // 44: den finnes ikke
  await run('/usr/bin/security', ['-i'], `add-generic-password -s Nattugle -a ${account} -l Nattugle -w ${crypto.randomBytes(32).toString('hex')}\n`);
  return read(); // slik vet vi at den faktisk ble lagret
}

/** Samme oppførsel som safeStorage i Electron, men med nøkkelen over. */
function safeStorage() {
  let key = null;
  return {
    isAsyncEncryptionAvailable: async () => !!(key ??= await secretKey()),
    async encryptStringAsync(text) {
      const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv), body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
      return Buffer.concat([Buffer.from('N1'), iv, c.getAuthTag(), body]);
    },
    async decryptStringAsync(b) {
      if (b.toString('latin1', 0, 2) !== 'N1') throw new Error(tr('Ukjent format'));
      const d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(2, 14), { authTagLength: 16 });
      d.setAuthTag(b.subarray(14, 30));
      return { result: Buffer.concat([d.update(b.subarray(30)), d.final()]).toString('utf8'), shouldReEncrypt: false };
    },
  };
}

/** Er disken kryptert? Uten svar sier vi ja, så ingen blir bedt om noe de alt har gjort. */
const vault = () => (MAC ? run('/usr/bin/fdesetup', ['status']).then((x) => !/FileVault is Off/.test(x), () => true) : Promise.resolve(true));

let sure = 0;
/** Er det eieren som sitter der? Spør med Touch ID der Mac-en har det, og ikke igjen de neste to minuttene. */
async function owner() {
  if (!MAC || Date.now() < sure || !systemPreferences.canPromptTouchID()) return true;
  try { await systemPreferences.promptTouchID(tr('vise lagrede passord')); } catch { return false; }
  sure = Date.now() + 120e3;
  return true;
}

// ---- nedlastinger ----

/** Merker filen som hentet fra nettet, så macOS kontrollerer den før den åpnes. */
const quarantine = (file) => run('/usr/bin/xattr', ['-w', 'com.apple.quarantine', `0081;${Math.floor(Date.now() / 1000).toString(16)};Nattugle;${crypto.randomUUID().toUpperCase()}`, file]).catch((e) => console.error(e));

// ---- nye versjoner ----

/** Kan programmet byttes ut der det ligger? Ikke fra en diskfil, og ikke når macOS kjører det fra et midlertidig sted. */
function replaceable() {
  const app = bundle();
  if (/\/AppTranslocation\/|^\/Volumes\//.test(app)) return false;
  try { fs.accessSync(path.dirname(app), fs.constants.W_OK); fs.accessSync(app, fs.constants.W_OK); return true; } catch { return false; }
}

/** Pakker ut den nye versjonen ved siden av den som kjører, og ser at den er hel. Gir stedet den ligger. */
async function unpack(zip) {
  const dir = path.join(path.dirname(bundle()), '.Nattugle-ny'), app = path.join(dir, 'Nattugle.app');
  fs.rmSync(dir, { recursive: true, force: true });
  await run('/usr/bin/ditto', ['-x', '-k', zip, dir]);
  await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app]);
  return app;
}

/** Bytter ut programmet. Går noe galt, står det gamle igjen. */
function swap(fresh) {
  const app = bundle(), old = path.join(path.dirname(fresh), 'gammel.app');
  fs.renameSync(app, old);
  try { fs.renameSync(fresh, app); } catch (e) { fs.renameSync(old, app); throw e; }
  // Programmet kjører ennå fra den gamle mappen, så den slettes når det er avsluttet.
  after(`rm -rf "$2"`, path.dirname(fresh));
}

/** Gjør noe når Nattugle er avsluttet. */
const after = (what, arg) => spawn('/bin/sh', ['-c', `while /bin/kill -0 "$1" 2>/dev/null; do /bin/sleep 0.2; done; ${what}`, 'sh', String(process.pid), arg], { detached: true, stdio: 'ignore' }).unref();
const reopen = () => after('/usr/bin/open "$2"', bundle());

module.exports = { MAC, PC: MAC ? 'Mac-en' : 'PC-en', bundle, run, menuBar, safeStorage, owner, vault, quarantine, replaceable, unpack, swap, reopen };
