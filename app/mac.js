'use strict';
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
      { role: 'about', label: 'Om Nattugle' }, { label: 'Se etter ny versjon', click: checkUpdate }, line, it('Innstillinger …', 'settings'), it('Utvidelser', 'extensions'), it('Passord', 'passwords'), line,
      { role: 'services', label: 'Tjenester' }, line, { role: 'hide', label: 'Skjul Nattugle' }, { role: 'hideOthers', label: 'Skjul andre' }, { role: 'unhide', label: 'Vis alle' }, line, { role: 'quit', label: 'Avslutt Nattugle' },
    ] },
    { label: 'Arkiv', submenu: [...Object.entries(FIRST).map(([id, label]) => it(label, id)), line, it('Skriv ut …', 'print', 'Ctrl+P')] },
    { label: 'Rediger', submenu: [
      { role: 'undo', label: 'Angre' }, { role: 'redo', label: 'Gjør om' }, line, { role: 'cut', label: 'Klipp ut' }, { role: 'copy', label: 'Kopier' }, { role: 'paste', label: 'Lim inn' },
      { role: 'pasteAndMatchStyle', label: 'Lim inn som ren tekst' }, { role: 'selectAll', label: 'Marker alt' }, line, it('Søk på siden', 'find', 'Ctrl+F'),
    ] },
    { label: 'Vis', submenu: [
      it('Last på nytt', 'reload'), line, it('Større', 'zoomin', 'Ctrl+Plus'), it('Mindre', 'zoomout', 'Ctrl+-'), it('Vanlig størrelse', 'zoom0', 'Ctrl+0'), line,
      it('Faner øverst eller på siden', 'sidetabs'), it('Bokmerkelinjen', 'marksbar'), it('Fullskjerm', 'fullscreen'),
    ] },
    { label: 'Gå', submenu: [it('Tilbake', 'back'), it('Frem', 'forward'), it('Startsiden', 'home'), line, it('Bokmerker', 'bookmarks'), it('Historikk', 'history'), it('Nedlastinger', 'downloads')] },
    { role: 'window', label: 'Vindu', submenu: [{ role: 'minimize', label: 'Minimer' }, { role: 'zoom', label: 'Zoom' }, line, it('Neste fane', 'next'), it('Forrige fane', 'prev'), it('Neste arbeidsområde', 'nextroom')] },
    { role: 'help', label: 'Hjelp', submenu: [it('Velkomstsiden', 'welcome'), it('Nytt i Nattugle', 'nytt'), { label: 'Meld feil eller send forslag', click: report }] },
  ]));
}

// ---- nøkkelringen ----

/**
 * Nøkkelen til passordfilen. Den ligger i nøkkelringen til brukeren og hentes med Apples eget verktøy. Motorens egen
 * måte er knyttet til signaturen, som er ny i hver versjon, og ville spurt etter Mac-passordet etter hver oppdatering.
 */
async function secretKey(account = 'passord') {
  const of = ['-s', 'Nattugle', '-a', account];
  const read = async () => { const k = Buffer.from((await run('/usr/bin/security', ['find-generic-password', ...of, '-w'])).trim(), 'hex'); if (k.length !== 32) throw new Error('Nøkkelen i nøkkelringen er skadet'); return k; };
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
      if (b.toString('latin1', 0, 2) !== 'N1') throw new Error('Ukjent format');
      const d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(2, 14), { authTagLength: 16 });
      d.setAuthTag(b.subarray(14, 30));
      return { result: Buffer.concat([d.update(b.subarray(30)), d.final()]).toString('utf8'), shouldReEncrypt: false };
    },
  };
}

let sure = 0;
/** Er det eieren som sitter der? Spør med Touch ID der Mac-en har det, og ikke igjen de neste to minuttene. */
async function owner() {
  if (!MAC || Date.now() < sure || !systemPreferences.canPromptTouchID()) return true;
  try { await systemPreferences.promptTouchID('vise lagrede passord'); } catch { return false; }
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

module.exports = { MAC, PC: MAC ? 'Mac-en' : 'PC-en', bundle, run, menuBar, safeStorage, owner, quarantine, replaceable, unpack, swap, reopen };
