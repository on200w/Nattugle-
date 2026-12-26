'use strict';
// Filtermotoren: lastes fra en ferdig bygget fil, bygges på nytt når lister eller egne regler endres.
const fs = require('node:fs');
const path = require('node:path');
const { app, session, utilityProcess } = require('electron');
const store = require('./store');
const { bundled, looksValid } = require('./builder');

const DAY = 24 * 3600e3;
const file = (kind) => store.file(`${kind}-${app.getVersion()}.dat`);
const listDir = () => store.file('lists');
let running = null, again = false;

function read() {
  try { return store.core.loadFilters(fs.readFileSync(file('filters')), fs.readFileSync(file('scam'))); } catch { return false; }
}

const runBuilder = () => new Promise((done) => {
  const p = utilityProcess.fork(path.join(__dirname, 'builder.js'), [], { serviceName: 'Filterbygger' });
  p.once('message', done);
  p.once('exit', () => done(false));
  p.postMessage({ lists: store.op('lists'), listDir: listDir(), mine: store.settings.my_filters, engineFile: file('filters'), scamFile: file('scam') });
});

/** Bygger og tar i bruk. Endres noe underveis, bygges det én gang til. */
function rebuild() {
  if (running) { again = true; return running; }
  return (running = (async () => {
    let ok;
    do { again = false; ok = (await runBuilder()) && read(); } while (again);
    return ok;
  })().finally(() => { running = null; }));
}

async function start() {
  // Rydd bort filtre fra andre versjoner.
  for (const f of fs.readdirSync(store.file('.'))) if (/^(filters|scam)-.*\.dat$/.test(f) && ![file('filters'), file('scam')].includes(store.file(f))) fs.rmSync(store.file(f), { force: true });
  return read() || rebuild();
}

/** Henter ferske lister. Gir antallet som ble oppdatert, eller null hvis det ikke er på tide. */
async function update(force) {
  const stamp = path.join(listDir(), 'hentet');
  try { if (!force && Date.now() - fs.statSync(stamp).mtimeMs < 2 * DAY) return null; } catch {}
  fs.mkdirSync(listDir(), { recursive: true });
  const ses = session.fromPartition('intern'); // uten informasjonskapsler og bare i minnet
  let n = 0;
  const lists = store.op('lists');
  for (const l of lists) {
    try {
      const r = await ses.fetch(l.url, { credentials: 'omit', signal: AbortSignal.timeout(60e3) });
      const text = r.ok ? await r.text() : '';
      if (!looksValid(text, bundled(l.file).length)) continue;
      const f = path.join(listDir(), l.file);
      fs.writeFileSync(f + '.tmp', text);
      fs.renameSync(f + '.tmp', f);
      n++;
    } catch {}
  }
  if (n) { fs.writeFileSync(stamp, ''); await rebuild(); }
  return { n, of: lists.length };
}

module.exports = { start, rebuild, update };
