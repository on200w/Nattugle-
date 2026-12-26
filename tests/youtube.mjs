// Prøver utvidelsen SponsorBlock på ekte YouTube, installert fra velkomstsiden. Trenger nett.
// Resultatet avhenger av andres tjenester, så feil her stopper ikke byggingen. Kjør: node tests/youtube.mjs
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url), { _electron } = createRequire(process.env.PW || import.meta.url)('playwright');
const dir = mkdtempSync(path.join(tmpdir(), 'nattugle-')), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, ms = 15000) { const end = Date.now() + ms; for (;;) { let v; try { v = await f(); } catch {} if (v || Date.now() > end) return v; await sleep(300); } }
mkdirSync(path.join(dir, 'data'), { recursive: true });
writeFileSync(path.join(dir, 'data', 'settings.json'), JSON.stringify({ welcomed: true, forget_sites: false }));
const app = await _electron.launch({ executablePath: require('electron'), args: [path.resolve(import.meta.dirname, '../app')], env: { ...process.env, NODE_OPTIONS: '', NATTUGLE_DATA: path.join(dir, 'data'), LOCALAPPDATA: dir, APPDATA: dir, NATTUGLE_TEST: '1' } });
const main = (f, arg) => app.evaluate((e, [src, x]) => new Promise((ok, no) => { setTimeout(async () => { try { ok(await (0, eval)(`(${src})`)(globalThis.nattugle, x, e)); } catch (err) { no(err); } }); }), [f.toString(), arg]);
const page = (code) => main((n, c) => n.state().tabs.find((t) => t.id === n.state().active).wc.executeJavaScript(c, true), code);
await until(() => main((n) => !!n.state().tabs.length));
let good = false;
// Utvidelsen fra nettmarkedet. YouTube spiller sjelden av på byggemaskiner, så bare knappene i spilleren prøves.
await main((n, _, e) => { e.dialog.showMessageBox = async () => ({ response: 0 }); n.act('welcome'); });
await until(() => page("!!document.querySelector('#exts button')"));
await page("document.querySelector('#exts button').click()");
const have = await until(() => page("document.querySelector('#exts button').textContent==='Installert'"), 40000);
console.log(have ? 'ok   SponsorBlock installeres fra velkomstsiden' : 'FEIL SponsorBlock ble ikke installert', await page('location.href'));
await sleep(3000);
console.log('siden er fortsatt velkomsten:', await page('location.href'));
await main((n) => { n.open('https://www.youtube.com/watch?v=Jhg45kqunuE'); });
const buttons = await until(() => page("document.querySelectorAll('#movie_player .playerButton').length"), 20000);
console.log('med utvidelsen:', buttons, 'knapper i spilleren');
good = !!have && buttons > 0;
console.log(good ? 'Alt bestått' : 'FEIL ikke bekreftet på YouTube');
await Promise.race([app.close().catch(() => {}), sleep(8000)]);
process.exit(good ? 0 : 1);
