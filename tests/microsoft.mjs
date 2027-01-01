// Måling: åpner Microsofts personvernside i Nattugle og skriver hva som skjer med fanen.
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
const require = createRequire(import.meta.url), { _electron } = require('playwright');
const dir = mkdtempSync(path.join(tmpdir(), 'nattugle-')), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(path.join(dir, 'data'), { recursive: true });
writeFileSync(path.join(dir, 'data', 'settings.json'), JSON.stringify({ welcomed: true }));
const app = await _electron.launch({ executablePath: require('electron'), args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), path.resolve(import.meta.dirname, '../app')], env: { ...process.env, NODE_OPTIONS: '', NATTUGLE_DATA: path.join(dir, 'data'), LOCALAPPDATA: dir, APPDATA: dir, NATTUGLE_TEST: '1' } });
const main = (f, arg) => app.evaluate((e, [src, x]) => new Promise((ok, no) => { setTimeout(async () => { try { ok(await (0, eval)(`(${src})`)(globalThis.nattugle, x, e)); } catch (err) { no(err); } }); }), [f.toString(), arg]);
await sleep(4000);
await main((n, _, e) => {
  globalThis.logg = []; const t0 = Date.now(), l = (...a) => globalThis.logg.push(`${Date.now() - t0} ${a.join(' ')}`.slice(0, 400));
  const hook = (wc) => { const id = wc.id; l('ny', id, wc.getType());
    for (const k of ['close', 'destroyed', 'did-finish-load']) wc.on(k, () => l(id, k));
    wc.on('did-navigate', (_, u, c) => l(id, 'did-navigate', c, u)); wc.on('did-redirect-navigation', (d) => d.isMainFrame && l(id, 'redirect', d.url)); wc.on('did-start-navigation', (d) => l(id, 'start', d.isMainFrame ? 'hoved' : 'ramme', d.url));
    wc.on('did-fail-load', (_, c, n, u, m) => l(id, 'feil', c, n, m, u)); wc.on('render-process-gone', (_, d) => l(id, 'borte', JSON.stringify(d)));
    wc.on('console-message', (d) => /clos/i.test(d.message) && l(id, 'konsoll', d.message)); };
  e.webContents.getAllWebContents().forEach(hook); e.app.on('web-contents-created', (_, wc) => hook(wc));
});
for (const u of ['https://account.microsoft.com/privacy?lang=nb-NO#main-content-landing-react', 'https://account.microsoft.com/account/privacy?lang=nb-NO', 'https://outlook.live.com/mail/0/']) {
  const id = await main((n, x) => { globalThis.logg.push('ÅPNER ' + x); n.open(x); return n.state().active; }, u);
  await sleep(14000);
  const r = await main((n, x) => { const s = n.state(); return { finnes: s.tabs.some((t) => t.id === x), faner: s.tabs.map((t) => t.url.slice(0, 200)), logg: globalThis.logg.splice(0) }; }, id);
  console.log(u, r.finnes ? 'FANEN STÅR' : 'FANEN ER BORTE', '\n ', r.faner.join('\n  '), '\n', r.logg.join('\n '));
}
app.process().kill(); process.exit(0);
