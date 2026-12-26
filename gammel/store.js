'use strict';
// Kjernen og filene på disk.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { load } = require('./core');

const FILES = ['settings.json', 'bookmarks.json', 'history.json', 'session.json'];
const core = load();
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
let dir = '', cached = null, last = '';

/** Skriver ved siden av og bytter navn, så en krasj aldri gir en halv fil. */
function write(name, text) {
  const f = path.join(dir, name);
  try { fs.writeFileSync(f + '.tmp', text); fs.renameSync(f + '.tmp', f); } catch (e) { console.error(e); }
}

// Disse endrer ikke innstillingene.
const PURE = new Set(['settings', 'check', 'nav', 'foreign', 'script', 'css', 'page', 'theme', 'site', 'suggest', 'action', 'keys', 'buttons', 'marks', 'resolve', 'is_scam', 'file_risk', 'lists', 'picker', 'visited_sites', 'visit', 'retitle', 'save', 'bar']);
let room = 0;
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
  const [settings, bookmarks, history, session] = FILES.map((f) => read(path.join(dir, f)));
  const s = op('open', { settings, bookmarks, history, session, seed: crypto.randomInt(2 ** 32) });
  if (from) op('window', { value: null }); // målt på en annen måte før
  return s;
}

function save(session) {
  const files = op('save');
  if (files) for (const [name, v] of Object.entries(files)) write(name, JSON.stringify(v));
  const text = JSON.stringify(session);
  if (text !== last) write('session.json', last = text);
}

module.exports = {
  op, open, save, core,
  file: (name) => path.join(dir, name),
  get room() { return room; },
  set room(id) { room = id; },
  get settings() { return (cached ??= core.op('settings')); },
};
