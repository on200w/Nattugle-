// Starter Nattugle og kjører kode i den, uten Playwright: det svarer selv på meldinger fra nettsider,
// og stopper av og til nye sider og utvidelser for å koble seg til, uten å slippe dem igjen (sett på Mac uten skjermkort).
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);

export function launch(args, env) {
  const child = spawn(require('electron'), ['-r', path.join(import.meta.dirname, 'fjernstyr.cjs'), ...args, path.resolve(import.meta.dirname, '../app')], {
    env: { ...process.env, NODE_OPTIONS: '', NATTUGLE_TEST: '1', ...env }, stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });
  process.once('exit', () => child.kill('SIGKILL')); // en prøve som stopper, skal ikke la Nattugle bli stående
  const waiting = new Map();
  let calls = 0;
  const done = (n, e, v) => { const w = waiting.get(n); if (!w) return; waiting.delete(n); clearTimeout(w.timer); if (e) w.no(new Error(`${w.what}: ${e}`)); else w.ok(v); };
  child.on('message', ({ n, v, e }) => done(n, e, v));
  child.on('error', () => {}); // en melding til en Nattugle som nettopp ble borte
  child.stderr.on('data', (d) => { if (/Error:|at .*app\//.test(d)) console.log(String(d).slice(0, 1500)); });
  const gone = new Promise((r) => child.once('exit', () => { for (const n of [...waiting.keys()]) done(n, 'Nattugle er avsluttet'); r(true); }));
  return {
    gone,
    /** Kjører `f(nattugle, arg, electron)` i hovedprosessen. */
    main: (f, arg) => new Promise((ok, no) => {
      const n = ++calls, src = f.toString();
      waiting.set(n, { ok, no, what: src.slice(0, 200), timer: setTimeout(() => done(n, 'fikk ikke svar på ett minutt'), 60000) });
      if (child.connected) child.send({ n, src, arg }); else done(n, 'Nattugle er avsluttet');
    }),
    kill: () => child.kill('SIGKILL'),
  };
}
