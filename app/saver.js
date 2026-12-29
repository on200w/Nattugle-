'use strict';
// Holder minnebruken nede på svake maskiner, og når PC-en er i ferd med å gå tom for minne.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const MB = 1024 * 1024;
/** Maskiner med 8 GB eller mindre. Windows oppgir litt under det som står på esken, og noen maskiner litt over. */
const WEAK = 8.5 * 1024;

/** Ledig og samlet minne på maskinen, i MB. Mac regner filer den kan slippe når som helst, som brukt. */
function machine() {
  const m = process.getSystemMemoryInfo();
  return { total: Math.round(os.totalmem() / MB), free: Math.round((m.available ?? m.free + (m.fileBacked || 0) + (m.purgeable || 0)) / 1024) };
}

const on = (saver, total) => saver === 'on' || (saver !== 'off' && total <= WEAK);

/** Valget slik det sto på disken. Motoren må vite det før innstillingene ellers er lest. */
function saved(dir) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8').replace(/^\uFEFF/, '')).saver; } catch { return 'auto'; }
}

/**
 * Hvor lenge en fane får ligge ubrukt (minutter), hvor mye Nattugle får bruke (MB), og om maskinen nå har lite ledig.
 * Sparingen gjør aldri grensene slappere enn det brukeren har valgt, og «Aldri» gjelder fortsatt.
 */
function limits({ saver, sleep_minutes: minutes, memory_limit: limit }, { total, free }) {
  const save = on(saver, total);
  const most = Math.min(1200, Math.max(500, Math.round(total * 0.15)));
  return {
    save,
    minutes: save && minutes ? Math.min(minutes, 3) : minutes,
    limit: save ? Math.min(limit || most, most) : limit,
    tight: saver !== 'off' && free < Math.min(1024, Math.max(400, total * 0.1)),
  };
}

module.exports = { machine, on, saved, limits };
