'use strict';
const { tr } = require('./lang');
// Laster Rust-kjernen (src/) som WebAssembly. `op` sender og mottar JSON.
const fs = require('node:fs');
const path = require('node:path');

function load(file = path.join(__dirname, 'core.wasm')) {
  const { exports: x } = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(file)), {});
  x.init();
  const give = (bytes) => {
    const p = x.alloc(bytes.length) >>> 0;
    new Uint8Array(x.memory.buffer, p, bytes.length).set(bytes);
    return [p, bytes.length];
  };
  /** Leser en fil rett inn i kjernens minne, uten en kopi på utsiden. */
  const giveFile = (file) => {
    const f = fs.openSync(file, 'r');
    try {
      const n = fs.fstatSync(f).size, p = x.alloc(n) >>> 0, to = new Uint8Array(x.memory.buffer, p, n);
      for (let at = 0; at < n;) {
        const got = fs.readSync(f, to, at, n - at, null);
        if (!got) throw new Error(tr('{0} er kortere enn ventet', file));
        at += got;
      }
      return [p, n];
    } finally { fs.closeSync(f); }
  };
  const take = (r) => {
    const p = Number(BigInt.asUintN(64, r) >> 32n), n = Number(r & 0xffffffffn);
    const out = Buffer.from(new Uint8Array(x.memory.buffer, p, n)); // kopi, siden minnet frigis nå
    x.release(p, n);
    return out;
  };
  /** En feil i kjernen skal alltid synes, også der den som spør, tåler den. */
  const run = (what, f) => {
    try { return f(); } catch (e) {
      const err = new Error(tr('Kjernen stoppet i «{0}»: {1}', what, take(x.fault()) || e.message));
      console.error(err);
      throw err;
    }
  };
  return {
    op: (name, args = {}) => run(name, () => JSON.parse(take(x.call(...give(Buffer.from(JSON.stringify([name, args]))))).toString())),
    /** `scam` leses først: feiler det, er den store filen ikke lest ennå. */
    loadFilters: (engine, scam) => { const s = giveFile(scam), e = giveFile(engine); return run('filtre', () => !!x.load_filters(...e, ...s)); },
    buildFinish: (mine) => {
      const all = take(x.build_finish(...give(Buffer.from(mine))));
      const n = all.readUInt32LE(0);
      return [all.subarray(4, 4 + n), all.subarray(4 + n)];
    },
    memory: () => x.memory.buffer.byteLength,
  };
}
module.exports = { load };
