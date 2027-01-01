'use strict';
const { tr } = require('./lang');
// Merker om Nattugle krasjet sist, skriver hvor i feil.log, og starter uten skjermkortet når det kan være årsaken.
// Ingenting sendes noe sted. Dumpen kan inneholde passord og sider, så bare feilkoden og navnet på delen som sviktet, blir igjen.
const fs = require('node:fs');
const path = require('node:path');
const { app, crashReporter } = require('electron');

const DRIVERS = /^(nv|ati|amd|ig|intel|dxgi|d3d|dcomp|vk|vulkan|opengl|libgles|libegl)/i;

/** Feilkoden, filen det skjedde i, og hvor i den, fra en minidump. */
function readDump(b) {
  if (b.toString('latin1', 0, 4) !== 'MDMP') return null;
  let error = null, modules = [];
  for (let i = 0, at = b.readUInt32LE(12); i < b.readUInt32LE(8); i++, at += 12) {
    const kind = b.readUInt32LE(at), from = b.readUInt32LE(at + 8);
    if (kind === 6) error = { code: b.readUInt32LE(from + 8), at: b.readBigUInt64LE(from + 24) };
    if (kind === 4) modules = Array.from({ length: b.readUInt32LE(from) }, (_, n) => {
      const m = from + 4 + n * 108, name = b.readUInt32LE(m + 20);
      return { base: b.readBigUInt64LE(m), size: BigInt(b.readUInt32LE(m + 8)), name: b.toString('utf16le', name + 4, name + 4 + b.readUInt32LE(name)).split(/[\\/]/).pop() };
    });
  }
  if (!error) return null;
  const m = modules.find((x) => error.at >= x.base && error.at < x.base + x.size);
  return { code: `0x${error.code.toString(16)}`, module: m?.name || 'ukjent', offset: m ? `0x${(error.at - m.base).toString(16)}` : '' };
}

function dumps(dir) {
  const all = [];
  const look = (d, deep) => {
    let list = [];
    try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const f of list) {
      const p = path.join(d, f.name);
      if (f.isDirectory()) { if (deep) look(p, deep - 1); } else if (f.name.endsWith('.dmp')) try { all.push({ file: p, time: fs.statSync(p).mtimeMs }); } catch {}
    }
  };
  look(dir, 2);
  return all.sort((a, b) => a.time - b.time);
}

/** Må kalles før motoren er klar. */
module.exports = (dir, log) => {
  const file = path.join(dir, 'start.json'), where = app.getPath('crashDumps');
  const save = () => { try { fs.writeFileSync(file, JSON.stringify(now)); } catch {} };
  let was = {};
  try { was = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch {}
  const now = { running: true, at: Date.now(), version: app.getVersion(), told: was.told ?? was.version ?? (fs.existsSync(path.join(dir, 'session.json')) ? '0.0.0' : app.getVersion()), // 0.8.7 og eldre skrev ikke ned versjonen
    gpuOff: was.gpuOff === true, gpuDied: 0, childDied: 0 };

  // Et strømbrudd etterlater ingen dump. En fane eller en annen del som krasjer, gjør det, men da er tiden skrevet ned.
  let found = null, crashed = false;
  for (const d of dumps(where)) {
    let info = null;
    try { info = readDump(fs.readFileSync(d.file)); } catch {}
    const whole = !!was.running && d.time > was.at && Math.abs(d.time - (was.childDied || 0)) > 5000;
    if (info) log(tr('Krasj i {0} {1}: {2} i {3} {4}, {5}', whole ? tr('hele Nattugle') : tr('en del av Nattugle'), was.version || '', info.code, info.module, info.offset, new Date(d.time).toISOString()));
    if (whole) { crashed = true; found = { ...info, after: d.time - was.at }; }
    try { fs.unlinkSync(d.file); } catch {}
  }
  if (was.running && was.gpuDied >= 3) crashed = true; // motoren gir opp når skjermkortdelen dør om og om igjen
  const soon = crashed && (!found || found.after < 120e3);
  // Vinduet blinker eller forsvinner når skjermkortdelen dør og starter igjen, også om Nattugle ellers holder ut.
  const weak = was.gpuDied >= 2 && !was.gpuOff;
  if (weak || (crashed && (soon || was.gpuDied || DRIVERS.test(found?.module || '')))) now.gpuOff = true;
  if (now.gpuOff) app.disableHardwareAcceleration();
  save();
  crashReporter.start({ uploadToServer: false });

  const died = (what, d) => {
    if (['clean-exit', 'killed'].includes(d.reason)) return;
    now.childDied = Date.now();
    if (what === 'GPU') now.gpuDied++;
    save();
    log(`${what} stoppet: ${d.reason}, kode ${d.exitCode}`);
  };
  app.on('child-process-gone', (_, d) => died(d.type, d));
  app.on('render-process-gone', (_, wc, d) => died(tr('Side'), d));

  return {
    crashed, soon, weak, get gpuOff() { return now.gpuOff; },
    /** Kort nok til å stå i en melding, og uten noe om brukeren. */
    text: found?.code ? `${found.code} i ${found.module} ${found.offset}` : crashed || weak ? tr('skjermkortdelen stoppet flere ganger') : '',
    /** Versjonen brukeren sist fikk vite om. Den samme som nå, når det ikke er noe nytt å fortelle. */
    get told() { return now.told; },
    tell: () => { now.told = app.getVersion(); save(); },
    done: () => { now.running = false; save(); },
    useGpu: () => { now.gpuOff = false; save(); },
  };
};
module.exports.readDump = readDump;
