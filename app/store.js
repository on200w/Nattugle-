'use strict';
const lang = require('./lang');
const { tr } = lang;
// Kjernen og filene på disk.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { load } = require('./core');

const FILES = ['settings.json', 'bookmarks.json', 'history.json', 'session.json'];
const core = load();
let dir = '', cached = null;
/** Det som sist ble lest eller skrevet av hver fil. */
const last = {};
/** Filer som finnes, men ikke kunne leses. De skrives ikke, så innholdet ikke går tapt. */
const locked = new Set();
/** Det brukeren bør få vite om filene ved oppstart. */
const trouble = [];
/** Beskjedene lages når språket er kjent, og det er først etter at innstillingene er lest. */
const later = [];

/** Et virusprogram kan holde filen et øyeblikk på Windows. Da prøver vi litt, ellers ville for eksempel en ny lås ikke vært lagret før neste runde. */
function swap(from, to) {
  for (let n = 0; ; n++) {
    try { return fs.renameSync(from, to); } catch (e) {
      if (n >= 10 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
}

/** Skriver ved siden av og bytter navn, så en krasj aldri gir en halv fil. `fsync` gjør at det også gjelder når strømmen går. */
function write(name, text) {
  if (last[name] === text || locked.has(name)) return;
  const f = path.join(dir, name);
  try { fs.writeFileSync(f + '.tmp', text, { flush: true }); swap(f + '.tmp', f); last[name] = text; } catch (e) { console.error(e); }
}

/** Teksten i en fil, tom hvis den ikke finnes. Et virusprogram kan holde filen et øyeblikk, så vi prøver litt. */
function read(name) {
  for (let n = 0; ; n++) {
    try { return fs.readFileSync(path.join(dir, name), 'utf8').replace(/^\uFEFF/, ''); } catch (e) {
      if (e.code === 'ENOENT') return '';
      if (n >= 10) { console.error(e); locked.add(name); return ''; }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
}

const sound = (text, list) => { try { const v = JSON.parse(text); return !!v && typeof v === 'object' && Array.isArray(v) === list; } catch { return false; } };

/**
 * Innstillinger og bokmerker kan ikke lages på nytt. En skadet fil tas vare på som `.skadet`, og kopien fra forrige start brukes i stedet.
 * Historikk og økt kopieres ikke, for det brukeren sletter der, skal være borte.
 */
function readSafe(name, what, list) {
  const f = path.join(dir, name), text = read(name);
  if (locked.has(name)) { later.push(() => tr('{0} kunne ikke leses, og endringer lagres ikke nå. Lukk Nattugle og åpne den igjen.', tr(what))); return ''; }
  if (sound(text, list)) { try { fs.copyFileSync(f, f + '.bak'); } catch (e) { console.error(e); } return text; }
  if (!fs.existsSync(f)) return '';
  try { fs.copyFileSync(f, f + '.skadet'); } catch (e) { console.error(e); }
  const old = read(name + '.bak'), ok = sound(old, list);
  later.push(() => (ok ? tr('{0} var skadet. Nattugle bruker kopien fra forrige start.', tr(what)) : tr('{0} var skadet og kunne ikke leses. Filen er tatt vare på som {1}.skadet.', tr(what), name)));
  if (!ok) return '';
  write(name, old);
  return old;
}

// Disse endrer ikke innstillingene.
const PURE = new Set(['settings', 'check', 'nav', 'foreign', 'script', 'css', 'page', 'theme', 'site', 'suggest', 'action', 'keys', 'shown', 'defaults', 'buttons', 'marks', 'resolve', 'is_scam', 'file_risk', 'lists', 'picker', 'visited_sites', 'visit', 'retitle', 'save', 'bar', 'base', 'lock_get', 'words']);
let room = 0;
/** Nummeret til inkognito, det samme som i src/store.rs. */
const SECRET = 2 ** 32 - 1;
/** E-posten til et arbeidsområde har sin egen økt, med nummeret til området pluss dette. */
const MAIL = 2 ** 31;
const isMail = (id) => id >= MAIL && id !== SECRET;
/** Gjelder arbeidsområdet brukeren er i, hvis ikke `args.room` sier noe annet. */
function op(name, args) {
  if (!PURE.has(name)) cached = null;
  return core.op(name, { room, ...args });
}

/** Leser dataene. Første gang kopieres de fra en eldre Nattugle på samme PC, som blir stående urørt. */
function open(where, older) {
  dir = where;
  fs.mkdirSync(dir, { recursive: true });
  const from = !fs.existsSync(path.join(dir, 'settings.json')) && older.find((d) => FILES.some((f) => fs.existsSync(path.join(d, f))));
  if (from) for (const f of [...FILES, 'background.jpg']) { try { fs.copyFileSync(path.join(from, f), path.join(dir, f)); } catch {} }
  const settings = readSafe('settings.json', 'Innstillingene', false), bookmarks = readSafe('bookmarks.json', 'Bokmerkene', true);
  const history = read('history.json'), session = read('session.json');
  const s = op('open', { settings, bookmarks, history, session, mac: process.platform === 'darwin', system: lang.system(), seed: crypto.randomInt(2 ** 32) });
  lang.set(op('words'));
  trouble.push(...later.splice(0).map((f) => f()));
  if (from) op('window', { value: null }); // målt på en annen måte før
  return s;
}

function save(session) {
  const files = op('save');
  if (files) for (const [name, v] of Object.entries(files)) write(name, JSON.stringify(v));
  write('session.json', JSON.stringify(session));
}

module.exports = {
  op, open, save, core, trouble, SECRET, isMail,
  mailOf: (id) => id + MAIL,
  /** Arbeidsområdet noe hører til, også når det kommer fra e-posten der. */
  owner: (id) => (isMail(id) ? id - MAIL : id),
  /** Tar en ny kopi av innstillingene, så et arbeidsområde ikke mister låsen hvis filen blir skadet. */
  backup() { try { fs.copyFileSync(path.join(dir, 'settings.json'), path.join(dir, 'settings.json.bak')); } catch (e) { console.error(e); } },
  file: (name) => path.join(dir, name),
  get room() { return room; },
  set room(id) { room = id; },
  get settings() { return (cached ??= core.op('settings')); },
};
