'use strict';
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
  const take = (r) => {
    const p = Number(BigInt.asUintN(64, r) >> 32n), n = Number(r & 0xffffffffn);
    const out = Buffer.from(new Uint8Array(x.memory.buffer, p, n)); // kopi, siden minnet frigis nå
    x.release(p, n);
    return out;
  };
  /** En feil i kjernen skal alltid synes, også der den som spør, tåler den. */
  const run = (what, f) => {
    try { return f(); } catch (e) {
      const err = new Error(`Kjernen stoppet i «${what}»: ${take(x.fault()) || e.message}`);
      console.error(err);
      throw err;
    }
  };
  return {
    op: (name, args = {}) => run(name, () => JSON.parse(take(x.call(...give(Buffer.from(JSON.stringify([name, args]))))).toString())),
    loadFilters: (engine, scam) => run('filtre', () => !!x.load_filters(...give(engine), ...give(scam))),
    buildFinish: (mine) => {
      const all = take(x.build_finish(...give(Buffer.from(mine))));
      const n = all.readUInt32LE(0);
      return [all.subarray(4, 4 + n), all.subarray(4 + n)];
    },
    memory: () => x.memory.buffer.byteLength,
  };
}
module.exports = { load };
