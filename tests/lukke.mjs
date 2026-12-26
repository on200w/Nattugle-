// Åpner og lukker faner mange ganger mens de laster, og rydder i minnet etterpå. Motoren har krasjet av det. Kjør: node tests/lukke.mjs
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url), { _electron } = createRequire(process.env.PW || import.meta.url)('playwright');
const dir = mkdtempSync(path.join(tmpdir(), 'nattugle-')), data = path.join(dir, 'data'), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), end = Date.now() + 45e3;
const web = createServer((q, a) => { a.setHeader('Set-Cookie', 'besok=1; max-age=9999'); a.setHeader('Content-Type', 'text/html'); a.end('<p>side</p><input type=password><script>localStorage.spor=1;setInterval(()=>{document.title=Math.random()},20)</script><iframe src="/ramme"></iframe>'.replace(q.url === '/ramme' ? /<iframe.*/ : /$^/, '')); }).listen(0);
await new Promise((r) => web.once('listening', r));
mkdirSync(data, { recursive: true });
writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ welcomed: true, https_first: false }));
const app = await _electron.launch({ executablePath: require('electron'), args: [path.resolve(process.env.APPDIR || path.join(import.meta.dirname, '../app')), '--js-flags=--expose-gc', '--host-resolver-rules=MAP *.test 127.0.0.1'], env: { ...process.env, NODE_OPTIONS: '', NATTUGLE_DATA: data, LOCALAPPDATA: dir, APPDATA: dir, NATTUGLE_TEST: '1' } });
app.process().stderr.on('data', (d) => { if (/error/i.test(d)) console.log('  |', String(d).trim().slice(0, 300)); });
await sleep(4000);
let step = '', n = 0;
app.process().once('exit', (c, s) => { console.log(`AVSLUTTET ${c ?? s} etter runde ${n} (${step})`); process.exit(1); });
const main = async (name, f, arg) => {
  step = name;
  const r = await Promise.race([app.evaluate((_, [src, x]) => (0, eval)(`(${src})`)(globalThis.nattugle, x), [f.toString(), arg]).catch(async (e) => { await sleep(1000); throw e; }), sleep(20000).then(() => 'FRYST')]);
  if (r === 'FRYST') { console.log(`FEIL nettleseren svarte ikke på 20 sekunder: ${name}, runde ${n}`); process.exit(1); }
  return r;
};
for (; Date.now() < end && n < 4000; n++) {
  await main('åpne', (x, [port, k]) => { for (const s of ['a', 'b']) x.open(`http://${s}${k % 7}.test:${port}/`); }, [web.address().port, n]);
  await sleep([20, 5, 60, 30][n % 4]); // midt i lasting og etterpå
  await main('lukke', (x) => { if (!x.state().tabs.some((y) => !y.url.includes('.test'))) x.open('nattugle://app/start'); for (const t of [...x.state().tabs].filter((y) => y.url.includes('.test'))) x.close(t.id); });
  for (const w of [0, 10, 40]) { await sleep(w); await main('rydde', () => { gc(); }); }
  if (n % 200 === 199) await sleep(1700); // da slettes dataene
}
console.log(`ok   ${n} runder med to faner uten krasj eller frys`);
app.process().removeAllListeners('exit');
await Promise.race([app.close().catch(() => {}), sleep(5000)]);
process.exit(0);
