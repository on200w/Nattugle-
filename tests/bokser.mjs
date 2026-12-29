// Boksene Nattugle viser: spørsmål, meldinger fra nettsider og «Vil du forlate siden?». Kjør: node tests/bokser.mjs
import { createServer } from 'node:https';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { screenshot } from './skjermbilde.mjs';
const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..'), dir = mkdtempSync(path.join(tmpdir(), 'nattugle-')), shots = process.env.SHOTS && path.resolve(process.env.SHOTS);
let bad = 0;
const check = (name, ok, extra = '') => { console.log(ok ? 'ok  ' : 'FEIL', name, ok ? '' : JSON.stringify(extra)); if (!ok) bad++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, ms = 6000) { const end = Date.now() + ms; for (;;) { let v; try { v = await f(); } catch {} if (v || Date.now() > end) return v; await sleep(50); } }

const doc = (body) => `<!doctype html><meta charset=utf-8><title>Prøve</title><body style="font:18px sans-serif;margin:40px"><h1>Nettside</h1>${body}`;
const FORM = '<script>onbeforeunload=(e)=>{e.preventDefault()}</script><input id=i autofocus><p><a id=a href="https://andre.test/lenke">lenke</a><form method=post action="https://andre.test/sendt"><button id=s name=valg value=ja>send</button></form>';
const seen = [];
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${dir}/k.pem`, '-out', `${dir}/c.pem`, '-days', '2', '-subj', '/CN=nattugle-test'], { stdio: 'ignore' });
const pin = createHash('sha256').update(execFileSync('openssl', ['pkey', '-pubout', '-outform', 'DER', '-in', `${dir}/k.pem`])).digest('base64');
const web = createServer({ key: readFileSync(`${dir}/k.pem`), cert: readFileSync(`${dir}/c.pem`) }, (q, r) => {
  const u = new URL(q.url, 'https://' + q.headers.host);
  let sent = '';
  q.on('data', (d) => { sent += d; }).on('end', () => {
    seen.push(`${q.method} ${u.host}${u.pathname} ${sent}`.trim());
    if (u.pathname === '/fil') return r.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="oppsett.exe"' }).end('innhold');
    r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(doc(u.host === 'skjema.test' ? FORM : u.host));
  });
}).listen(0, '127.0.0.1');
await sleep(100);

const data = path.join(dir, 'data'), downloads = path.join(dir, 'ned');
for (const d of [data, downloads]) mkdirSync(d);
writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ welcomed: true, news: false }));
const app = spawn(require('electron'), ['-r', path.join(import.meta.dirname, 'fjernstyr.cjs'), '--no-proxy-server', `--host-resolver-rules=MAP *:443 127.0.0.1:${web.address().port}`, `--ignore-certificate-errors-spki-list=${pin}`, path.join(root, 'app')], {
  env: { ...process.env, NODE_OPTIONS: '', NATTUGLE_DATA: data, LOCALAPPDATA: dir, APPDATA: dir, NATTUGLE_TEST: '1' }, stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
});
app.stderr.on('data', (d) => { if (/Error:|at .*app\//.test(d)) console.log(String(d)); });
const waiting = new Map();
app.on('message', ({ n, v, e }) => { const [ok, no, what] = waiting.get(n); waiting.delete(n); if (e) no(new Error(`${what}: ${e}`)); else ok(v); });
let calls = 0;
const main = (f, arg) => new Promise((ok, no) => { waiting.set(++calls, [ok, no, String(arg).slice(0, 200) || f.toString()]); app.send({ n: calls, src: f.toString(), arg }); });
const ui = (code) => main((n, c) => n.state().ui.webContents.executeJavaScript(c), code);
/** Med `false` ventes det ikke på siden, som kan stå stille mens en boks er åpen. */
const page = (code, wait = true) => main((n, [c, w]) => { const s = n.state(), r = s.tabs.find((t) => t.id === s.active).wc.executeJavaScript(c, true); return w ? r : void r.catch(() => {}); }, [code, wait]);
const url = () => main((n) => { const s = n.state(); return s.tabs.find((t) => t.id === s.active)?.url; });
const visit = async (u) => { await main((n, x) => n.go(x), u); await until(async () => (await url()) === u && (await page('document.readyState')) === 'complete'); await sleep(150); };
const box = () => ui(`(() => { const q = (s) => { const e = document.querySelector(s); return e.offsetParent || e.tagName === 'P' && !e.hidden ? e.textContent : ''; }; const b = document.querySelector('#box'); return b.hidden ? null : { title: q('#boxtitle'), what: q('#boxwhat'), text: q('#boxtext'), yes: q('#boxyes'), no: q('#boxno'), mute: !document.querySelector('#boxmute').hidden, warn: b.classList.contains('warn'), whole: b.classList.contains('whole'), focus: document.activeElement.id }; })()`);
const open = async () => { const b = await until(box); await sleep(450); return b; }; // et ja regnes ikke det første øyeblikket
const gone = () => until(async () => !(await box()));
const press = (key, to = 'ui') => main((n, [k, to]) => { const s = n.state(), wc = to === 'ui' ? s.ui.webContents : s.tabs.find((t) => t.id === s.active).wc; for (const type of ['keyDown', ...(k.length === 1 ? ['char'] : k === 'Enter' ? ['char'] : []), 'keyUp']) wc.sendInputEvent({ type, keyCode: k === 'Enter' && type === 'char' ? '\r' : k }); }, [key, to]);
const click = async (sel) => { const at = await ui(`(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2].map(Math.round); })()`); await main((n, [x, y]) => { for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) n.state().ui.webContents.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 }); }, at); };
const over = () => main((n) => { const s = n.state(); return s.win.contentView.children.at(-1) === s.ui; });
const shot = async (name) => { if (shots) { await sleep(250); screenshot(path.join(shots, `boks-${name}.png`)); } };
const files = () => readdirSync(downloads);
const fetchFile = async () => { await main((n) => { const s = n.state(); s.tabs.find((t) => t.id === s.active).touched = Date.now(); }); await page("void(location.href='/fil')"); }; // som når brukeren klikker

await until(() => main((n) => !!n.state().tabs.length));
await main((n, d, e) => { e.app.setPath('downloads', d); globalThis.native = 0; for (const k of ['showMessageBox', 'showMessageBoxSync']) e.dialog[k] = () => { globalThis.native++; return k === 'showMessageBox' ? Promise.resolve({ response: 0 }) : 0; }; }, downloads);

// Nedlasting
await visit('https://en.test/');
await fetchFile();
let b = await open();
check('filen ligger ikke under navnet sitt før svaret', !files().includes('oppsett.exe'), files());
check('nedlasting spør i Nattugles egen boks', b?.title === 'Vil du laste ned filen?' && b.what === 'oppsett.exe' && b.text.startsWith('Fra en.test') && b.warn && b.whole, b);
check('den ligger over siden, med tastaturet på det trygge valget', (await over()) && b.focus === 'boxno', b);
await shot('nedlasting');
await main((n) => n.act('newtab'));
check('ingenting annet kan brukes før den er besvart', (await main((n) => n.state().tabs.length)) === 1);
await press('Tab'); await press('Tab');
check('Tab holder seg i boksen', (await box()).focus === 'boxno', await box());
await press('Enter');
check('Enter velger det trygge', (await gone()) && await until(() => !files().length) && !(await over()), files());
await fetchFile(); await open(); await click('#boxtext'); await press('Escape');
check('Escape er nei, også etter et klikk i teksten', (await gone()) && await until(() => !files().length), files());
await fetchFile(); await until(box); await click('#boxyes');
check('et klikk idet boksen dukker opp, teller ikke', !!(await box()) && !files().includes('oppsett.exe'));
await sleep(500); await click('#boxyes');
check('Last ned likevel laster ned', (await gone()) && await until(() => files().join() === 'oppsett.exe') && readFileSync(path.join(downloads, 'oppsett.exe'), 'utf8') === 'innhold', files());

// Tillatelse, og flere bokser etter hverandre
await page('navigator.geolocation.getCurrentPosition(()=>{},(e)=>{window.nei=e.code})', false);
await until(box);
await fetchFile();
b = await open();
check('tillatelse', /^Tillate .*posisjon/.test(b?.title) && b.text.startsWith('en.test vil bruke') && !b.warn, b);
await shot('tillatelse');
await press('Escape');
check('siden får nei, og neste boks står for tur', await until(async () => (await page('window.nei')) === 1 && (await box())?.title === 'Vil du laste ned filen?'), await box());
await press('Escape'); await gone();

await ui("(() => { const n = document.querySelector('#note'); n.querySelector('.x').click(); })()"); await until(() => ui("document.querySelector('#note').hidden"));
await fetchFile(); await open(); await press('Escape'); await gone(); await sleep(300);
check('ingen beskjed om nedlasting etter et nei', await ui("document.querySelector('#note').hidden"));

// Meldinger fra siden
await page("window.svar='venter';alert('Hei fra siden');window.svar='ferdig'", false);
b = await open();
check('alert sier hvem den er fra', b?.title === 'en.test sier' && b.text === 'Hei fra siden' && !b.no && !b.whole && !b.mute, b);
await main((n) => n.act('newtab'));
check('andre faner kan brukes imens', await until(async () => !(await box()) && (await url()) === 'nattugle://app/start'), await box());
await main((n) => n.activate(n.state().tabs[0].id));
check('boksen er der når fanen åpnes igjen', (await until(box))?.text === 'Hei fra siden'); await sleep(450);
await press('Enter');
check('siden fortsetter etter svaret', (await gone()) && await until(async () => (await page('window.svar')) === 'ferdig'));
await page("window.svar=confirm('Slette alt?')", false); b = await open();
check('confirm har to knapper, og kan slås av når siden maser', b?.yes === 'OK' && b.no === 'Avbryt' && b.mute, b);
await shot('confirm');
await click('#boxno'); await gone();
check('Avbryt gir nei', (await page('window.svar')) === false);
await page("window.svar=confirm('Slette alt?')", false); await open(); await press('Enter'); await gone();
check('OK gir ja', (await page('window.svar')) === true);
await page("alert('mas');window.svar=confirm('mer');", false); await open(); await click('#boxmute input'); await click('#boxyes');
check('«Ikke vis flere» stopper dem', await until(async () => (await page('window.svar')) === false) && await gone());
await visit('https://to.test/');
await page("alert('x'.repeat(9000))", false); await open();
check('en lang melding får plass i vinduet', await ui("(() => { const r = document.querySelector('#box form').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()"));
await main((n) => n.state().tabs.length > 1 && n.close(n.state().active));
check('boksen forsvinner når fanen lukkes', await gone());

// Forlate siden
const write = async () => { await visit('https://skjema.test/'); await main((n) => { const s = n.state(); s.tabs.find((t) => t.id === s.active).wc.focus(); }); await page("document.querySelector('#i').focus()"); await press('a', 'page'); await sleep(100); };
await write();
await page("document.querySelector('#a').click()");
b = await open();
check('siden spør før den forlates', b?.title === 'Vil du forlate siden?' && b.no === 'Bli' && b.focus === 'boxno', b);
await shot('forlate');
await click('#boxno');
check('Bli blir, med det som er skrevet', (await gone()) && (await url()) === 'https://skjema.test/' && (await page("document.querySelector('#i').value")) === 'a');
await page("document.querySelector('#a').click()"); await open(); await click('#boxyes');
check('Forlat siden går dit lenken førte', await until(async () => (await url()) === 'https://andre.test/lenke'), await url());
await write(); await page("document.querySelector('#s').click()"); await open(); await click('#boxyes');
check('et skjema blir sendt, med innholdet', await until(async () => (await url()) === 'https://andre.test/sendt') && seen.includes('POST andre.test/sendt valg=ja'), [await url(), await box(), seen.slice(-3)]);
await write(); await main((n) => n.go('https://tre.test/')); await open(); await click('#boxyes');
check('en adresse brukeren skrev', await until(async () => (await url()) === 'https://tre.test/'), await url());
await write(); await main((n) => n.act('back')); await open(); await click('#boxyes');
check('tilbakeknappen', await until(async () => (await url()) === 'https://tre.test/'), await url());
await write(); const before = seen.length; await main((n) => n.act('reload')); await open(); await click('#boxyes');
check('last på nytt', await until(() => seen.slice(before).includes('GET skjema.test/')) && await gone(), seen.slice(before));
await until(async () => (await page("document.querySelector('#i').value")) === '');

// Fullskjerm, lyst og mørkt
await visit('https://en.test/');
await main((n) => n.act('fullscreen')); await sleep(400);
await fetchFile(); await open();
check('boksen vises også i fullskjerm', (await over()) && await ui("document.querySelector('#box').offsetWidth === innerWidth && !document.querySelector('#bar').offsetWidth"));
await shot('fullskjerm');
await press('Escape'); await gone(); await main((n) => n.act('fullscreen')); await sleep(400);
for (const mode of ['dark', 'light']) { await main((n, m, e) => { n.settings().mode = m; e.nativeTheme.themeSource = m; n.settingsChanged(); }, mode); await fetchFile(); await open(); await shot(mode); await press('Escape'); await gone(); }

check('ingen av Windows sine egne bokser ble brukt', (await main(() => globalThis.native)) === 0);
const ended = new Promise((r) => app.once('exit', () => r(true)));
// På Mac lukkes et vindu først når overgangen fra fullskjerm er ferdig, og den stopper av og til på GitHubs maskiner. Der avsluttes programmet i stedet.
await main((n, _, e) => { setTimeout(() => (process.platform === 'darwin' ? e.app.quit() : n.state().win.close()), 50); }).catch(() => {});
check('Nattugle lukkes', await Promise.race([ended, sleep(8000)]));
web.close();
console.log(bad ? `${bad} feil` : 'Alt bestått');
process.exit(bad ? 1 : 0);
