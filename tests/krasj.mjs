// Krasjer Nattugle med vilje, og ser at neste start tåler det og sier fra. Kjør: node tests/krasj.mjs
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url), { _electron } = createRequire(process.env.PW || import.meta.url)('playwright');
const dir = mkdtempSync(path.join(tmpdir(), 'nattugle-')), data = path.join(dir, 'data'), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, ms = 10000) { const end = Date.now() + ms; for (;;) { let v; try { v = await f(); } catch {} if (v || Date.now() > end) return v; await sleep(100); } }
let bad = 0;
const check = (name, ok, more = '') => { console.log(ok ? 'ok  ' : 'FEIL', name, ok ? '' : more); if (!ok) bad++; };
mkdirSync(data, { recursive: true });
writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ welcomed: true }));
writeFileSync(path.join(data, 'session.json'), JSON.stringify({ tabs: [{ url: 'nattugle://app/history', title: '' }], active: 0 }));

writeFileSync(path.join(data, 'start.json'), JSON.stringify({ running: false, version: JSON.parse(readFileSync(path.resolve(import.meta.dirname, '../app/package.json'))).version }));

let app;
const launch = async () => { app = await _electron.launch({ timeout: 45000, executablePath: require('electron'), args: [path.resolve(import.meta.dirname, '../app')], env: { ...process.env, NODE_OPTIONS: '', NATTUGLE_DATA: data, LOCALAPPDATA: dir, APPDATA: dir, NATTUGLE_TEST: '1' } }); await until(() => main((x) => x.state().tabs.length)); };
// På Mac uten skjermkort hender det at Playwright aldri blir ferdig med å koble seg til, enda Nattugle går som det skal.
// Da prøves det én gang til, med filene slik de var, så det avbrutte forsøket ikke teller som et krasj.
const files = ['start.json', 'session.json', 'feil.log'].map((f) => path.join(data, f));
const start = async () => {
  const was = files.map((f) => (existsSync(f) ? readFileSync(f) : null));
  try { await launch(); } catch (e) {
    if (process.platform !== 'darwin' || e.name !== 'TimeoutError') throw e;
    console.log('Playwright koblet seg ikke til, prøver én gang til');
    files.forEach((f, i) => (was[i] ? writeFileSync(f, was[i]) : rmSync(f, { force: true })));
    await launch();
  }
};
const main = (f, arg) => app.evaluate((e, [src, x]) => new Promise((ok, no) => { setTimeout(async () => { try { ok(await (0, eval)(`(${src})`)(globalThis.nattugle, x, e)); } catch (err) { no(err); } }); }), [f.toString(), arg]);
const ui = (code) => main((x, c) => x.state().ui.webContents.executeJavaScript(c), code);
const note = () => ui('document.querySelector("#note").hidden ? "" : document.querySelector("#note span").textContent');
const log = () => { try { return readFileSync(path.join(data, 'feil.log'), 'utf8'); } catch { return ''; } };
const left = (d) => (existsSync(d) ? readdirSync(d, { recursive: true }).filter((f) => String(f).endsWith('.dmp')) : []);
const url = () => main((x) => { const s = x.state(); return s.tabs.find((t) => t.id === s.active).url; });
const software = () => main((x) => x.crash.gpuOff);
const close = async () => { const gone = new Promise((r) => app.process().once('exit', r)); await main((x) => { setTimeout(() => x.state().win.close(), 50); }); await Promise.race([gone, sleep(8000)]); };

await start();
check('vanlig start sier ingenting', !(await note()) && (await url()) === 'nattugle://app/history' && !(await software()), [await note(), await url(), await software()]);

await main((x) => { x.state().ui.webContents.forcefullyCrashRenderer(); });
check('knappene kommer tilbake når grensesnittet krasjer', await until(async () => (await ui('document.querySelectorAll(".tab").length')) >= 1));

await sleep(5500); // så dumpen ikke forveksles med den over
const gone = new Promise((r) => app.process().once('exit', r));
main(() => { process.crash(); }).catch(() => {});
await Promise.race([gone, sleep(10000)]);
await sleep(1500);
await start();
check('sier fra etter et krasj', await until(async () => (await note()).startsWith('Nattugle krasjet sist')), await note());
check('starter uten skjermkortet når krasjet kom rett etter start', await software());
check('åpner startsiden, ikke siden fra sist', (await url()) === 'nattugle://app/start' && (await main((x) => x.state().tabs.length)) === 2, await url());
check('hvor det krasjet, står i feil.log', (process.platform === 'win32' ? /Krasj i hele Nattugle .*: 0xc0000005 i \S+\.(exe|dll) 0x[0-9a-f]+/i : /Krasj i hele Nattugle .*: 0x[0-9a-f]+/).test(log()), log());
check('dumpen er slettet', !left(data).length, left(data));
await ui('document.querySelector("#note .go").click()');
check('meldingen er ferdig utfylt og uten noe om brukeren', await until(async () => { const u = new URL(await main((x) => x.state().tabs.at(-1).url)), m = new URLSearchParams(u.hash.split('?')[1]); return u.host === 'on200w.github.io' && u.hash.startsWith('#problemer?') && m.get('krasj').startsWith('0x') && m.get('om').startsWith('Nattugle ') && !decodeURIComponent(u).includes(dir); }), await main((x) => x.state().tabs.at(-1).url));
await close();

await start();
check('skjermkortet er fortsatt av, uten ny beskjed', (await software()) && !(await note()), await note());
await close();

// Skjermkortdelen døde flere ganger, men Nattugle ble lukket som vanlig
writeFileSync(path.join(data, 'start.json'), JSON.stringify({ running: false, at: Date.now(), gpuDied: 2 }));
await start();
check('et ustabilt skjermkort slås av ved neste start', (await software()) && (await until(async () => (await note()).startsWith('Skjermkortet sviktet sist'))), await note());
await main((x) => x.crash.useGpu());
await close();
await start();
check('og kan slås på igjen', !(await software()) && !(await note()), await note());
await close();
console.log(bad ? `${bad} feil` : 'Alt bestått');
process.exit(bad ? 1 : 0);
