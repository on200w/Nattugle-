// Kjører hele Nattugle mot en liten nettserver på denne maskinen, der alle adresser fører. Kjør: npm test
import { createServer } from 'node:http';
import { createServer as createTls } from 'node:https';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { cpus, tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { screenshot } from './skjermbilde.mjs';

import { pathToFileURL } from 'node:url';
const require = createRequire(import.meta.url);
const { _electron } = createRequire(process.env.PW || import.meta.url)('playwright');
const root = path.resolve(import.meta.dirname, '..');
const dir = mkdtempSync(path.join(tmpdir(), 'nattugle-'));
const shots = process.env.SHOTS && path.resolve(process.env.SHOTS);

let bad = 0;
const check = (name, ok, extra = '') => { console.log(ok ? 'ok  ' : 'FEIL', name, ok ? '' : JSON.stringify(extra)); if (!ok) bad++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, ms = 6000) { const end = Date.now() + ms; for (;;) { let v; try { v = await f(); } catch {} if (v || Date.now() > end) return v; await sleep(60); } }

// ---- nettserveren ----

const doc = (body) => `<!doctype html><meta charset=utf-8><title>Prøve</title>${body}`;
const canvas = `<script>const c=document.createElement('canvas');c.width=60;c.height=20;const g=c.getContext('2d');g.fillStyle='#369';g.fillRect(0,0,60,20);g.fillText('hei',5,12);window.pic=c.toDataURL();window.pic2=c.toDataURL()</script>`;
const BIG = readFileSync(path.resolve(import.meta.dirname, '../assets/logo/nattugle-512.png'));
const PAGES = {
  'ikon.test/': doc('<link rel=icon href=/liten>'), 'stort.test/': doc('<link rel=icon href=https://ikon.test/stor>'),
  'www.avis.test/': doc(`${canvas}<p id=main class=content>Innhold</p><div id=ad class=above-header-advert>annonse</div><iframe id=f src="https://googleads.g.doubleclick.net/pagead/ads?x=1"></iframe>
    <script>window.seen=Object.getOwnPropertyNames(window).filter(k=>/^n\\d{10,}/.test(k)||k==='nattugle')</script>
    <script src="/app.js"></script><script src="https://www.google-analytics.com/analytics.js"></script><script src="https://www.googletagservices.com/tag/js/gpt.js" onload="window.standin=1"></script>
    <img src="https://ukjent.com/bilde"><input id=i><input id=pw type=password><a id=link href="https://andre.test/" target=_blank>lenke</a>
    <script>setTimeout(()=>{const d=document.createElement('div');d.id='late';d.className='a-dserver';d.textContent='sen annonse';document.body.append(d)},300);
    try{const s=new WebSocket('wss://securepubads.g.doubleclick.net/x');s.onerror=()=>window.ws='stoppet'}catch{window.ws='stoppet'}</script>`),
  'andre.test/': doc(`${canvas}<script>window.hadOpener=!!opener</script>andre`),
  'butikk.test/': doc(`<nav><button onclick="window.feil=1">Avvis</button></nav><div class=cookie-banner>Vi bruker informasjonskapsler <a href="/les-mer">Avvis</a><button onclick="window.ja=1">Godta alle</button><button onclick="window.nei=(window.nei||0)+1;this.closest('div').remove()">Kun nødvendige</button></div>`),
  'www.youtube.com/watch': doc(`<script>var ytInitialPlayerResponse={videoDetails:{title:'v'},adPlacements:[1],playerAds:[1],adSlots:[1]};window.parsed=JSON.parse('{"videoDetails":{"title":"v"},"adPlacements":[1],"playerAds":[1]}')</script>`),
  'sprett.test/': doc(`<button id=b onclick="window.open('https://andre.test/')">åpne</button><script>window.auto=window.open('https://andre.test/')</script>`),
  'lukker.test/': doc(`<iframe srcdoc="<script>parent.close()</script>"></iframe><script>window.close();setTimeout(()=>{window.close();window.proevd=1},200)</script><button id=b onclick="window.open('https://lukker.test/vindu')">åpne</button>`), 'lukker.test/vindu': doc('<script>setTimeout(()=>window.close(),300)</script>'),
  'slem.test/': doc(`<iframe src="nattugle://app/settings"></iframe><script>setTimeout(()=>{location.href='nattugle://app/settings'},100)</script>`),
  'bar.test/': doc('<p>svart tekst</p>'), 'mork.test/': doc('<meta name=color-scheme content="dark"><p>lys tekst</p>'),
  'accounts.google.com/v3/signin': doc('<script>window.sett={ua:navigator.userAgent,app:navigator.appVersion,kjerner:navigator.hardwareConcurrency,merker:navigator.userAgentData?.brands.map((b)=>b.brand)}</script>'),
  'consent.google.com/m': doc('<p id=main>Vi bruker informasjonskapsler</p><img src="https://securepubads.g.doubleclick.net/i.png" onerror="window.stoppet=1"><button onclick="window.nei=(window.nei||0)+1">Avvis alle</button><button>Godta alle</button>'),
  'to-steg.test/': doc('<div id=sp_message_container_1><iframe src="https://cmp.to-steg.test/1"></iframe></div><script>onmessage=(e)=>{window[e.data]=1;if(e.data==="tilpass")document.querySelector("iframe").src="https://cmp.to-steg.test/2"}</script>'),
  'cmp.to-steg.test/1': doc('<p>Vi bruker cookies</p><button class="message-button sp_choice_type_12" onclick="parent.postMessage(\'tilpass\',\'*\')">Tilpass eller avvis</button><button class="message-button sp_choice_type_11" onclick="parent.postMessage(\'ja\',\'*\')">Godta alle</button>'),
  'cmp.to-steg.test/2': doc('<p>Cookies</p><button id=s role=switch aria-checked=true onclick="this.ariaChecked=false">Annonser</button><button class="sp_choice_type_ACCEPT_ALL" onclick="parent.postMessage(\'ja\',\'*\')">Godta alle</button><button class="sp_choice_type_SAVE_AND_EXIT" onclick="parent.postMessage(document.querySelector(\'#s\').ariaChecked===\'false\'?\'lagret\':\'feil\',\'*\')">Lagre og lukk</button>'),
  'tilfeldig.test/': doc('<div style="position:fixed;bottom:0"><h3>Informasjonskapsler</h3><div><button>Lukk</button><button onclick="window.nei=1">Godkjenn nødvendige</button><button onclick="window.ja=1">Godkjenn alle</button></div></div><p><button onclick="window.feil=1">Avvis</button></p>'),
  'betalt.test/': doc('<div id=sp_message_container_1><iframe src="https://cmp.betalt.test/1"></iframe></div><script>onmessage=(e)=>{window[e.data]=1}</script>'),
  'cmp.betalt.test/1': doc('<p>Vi bruker cookies</p><button class="message-button sp_choice_type_12" onclick="parent.postMessage(\'tilpass\',\'*\')">Tilpass cookies</button><div>Betalt tjeneste<button class="message-button sp_choice_type_13" onclick="parent.postMessage(\'betalt\',\'*\')">Avvis personlig tilpassede annonser</button></div><button class="message-button sp_choice_type_11" onclick="parent.postMessage(\'ja\',\'*\')">Godta alle</button><script>parent.postMessage("klar","*")</script>'),
  'skygge.test/': doc('<div id=v></div><script>const r=v.attachShadow({mode:"open"});r.innerHTML="<div>Vi bruker cookies<button id=n>Avslå alle valgfrie cookies</button></div>";r.querySelector("#n").onclick=()=>{window.nei=1}</script>'),
  'consent.youtube.com/m': doc('<h1>Les dette før du går videre</h1><p>Vi bruker informasjonskapsler</p><form action="/save"><button name=v value=ja>Godta alle</button></form><form action="/save"><button name=v value=nei aria-label="Avvis alle"><span>Avvis alle</span></button></form><a href="/innst">Flere alternativer</a>'),
  'dokument.test/': doc('<iframe src="https://ramme.test/"></iframe>'), 'annet.test/': doc('<iframe src="https://ramme.test/"></iframe>'),
  'ramme.test/': doc('<script>document.cookie="felles=1; Secure; SameSite=None; Max-Age=999";document.cookie="del=overalt; Secure; SameSite=None; Path=/; Max-Age=999";new Image().src="/kode"</script>'),
  'strict.test/': doc(`<p>csp</p>`),
  'svindel.test/': doc('svindel'), 'vipps-betaling.com/': doc('falsk'), 'www.usikker.example/': doc('uten https'),
};
const seen = [];
let frames = 0;
const PLAIN_ONLY = 'www.usikker.example';
function serve(q, r) {
  const url = new URL(q.url, 'http://' + q.headers.host), key = url.hostname + url.pathname;
  seen.push({ key, search: url.search, headers: q.headers, method: q.method, tls: !!q.socket.encrypted });
  if (/^laas/.test(url.hostname)) return q.headers.authorization === `Basic ${Buffer.from('ugle:natt').toString('base64')}` ? r.writeHead(200, { 'Content-Type': 'text/html' }).end('inne') : r.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Lager"', 'Content-Type': 'text/html' }).end('nektet');
  if (key === 'ikon.test/liten') return r.writeHead(200, { 'Content-Type': 'image/svg+xml' }).end('<svg xmlns="http://www.w3.org/2000/svg"/>');
  if (key === 'ikon.test/stor') return r.writeHead(200, { 'Content-Type': 'image/png' }).end(BIG);
  if (url.pathname === '/app.js') return r.writeHead(200, { 'Content-Type': 'text/javascript' }).end('window.ran=(window.ran||0)+1');
  if (key === 'ukjent.com/bilde') return r.writeHead(200, { 'Set-Cookie': 'spor=1; Secure; SameSite=None', 'Content-Type': 'image/gif' }).end();
  if (key.endsWith('/fil')) return r.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${url.searchParams.get('navn')}"` }).end('innhold');
  const body = PAGES[key] ?? PAGES[url.hostname + '/'];
  if (!body) return r.writeHead(404).end();
  const h = { 'Content-Type': 'text/html; charset=utf-8' };
  if (url.hostname === 'www.avis.test') h['Set-Cookie'] = 'besok=1; Max-Age=9999; Path=/';
  if (key === 'ramme.test/') h['Set-Cookie'] = [`del=${++frames}; Path=/; Secure; HttpOnly; SameSite=None; Max-Age=999; Partitioned`, 'vanlig=1; Path=/; Secure; SameSite=None; Max-Age=999'];
  if (url.hostname === 'strict.test') h['Content-Security-Policy'] = "default-src 'none'";
  r.writeHead(200, h).end(body);
}
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${dir}/k.pem`, '-out', `${dir}/c.pem`, '-days', '2', '-subj', '/CN=nattugle-test'], { stdio: 'ignore' });
const pub = execFileSync('openssl', ['pkey', '-pubout', '-outform', 'DER', '-in', `${dir}/k.pem`]);
const pin = createHash('sha256').update(pub).digest('base64'); // bare dette ene sertifikatet godtas
const web = createServer(serve).listen(0, '127.0.0.1');
const tls = createTls({ key: readFileSync(`${dir}/k.pem`), cert: readFileSync(`${dir}/c.pem`), SNICallback: (name, done) => (name === PLAIN_ONLY ? done(new Error('ingen https her')) : done(null, null)) }, serve).listen(0, '127.0.0.1');
tls.on('tlsClientError', () => {});
await sleep(100);

// ---- nettleseren ----

const data = path.join(dir, 'data'), old = path.join(dir, 'lokal/Nattugle'), downloads = path.join(dir, 'nedlastinger');
for (const d of [old, downloads]) mkdirSync(d, { recursive: true });
writeFileSync(path.join(old, 'bookmarks.json'), JSON.stringify([{ url: 'https://www.avis.test/', title: 'Avisen' }]));
writeFileSync(path.join(old, 'settings.json'), JSON.stringify({ smartscreen: true, my_filters: 'egen.test##.boks', sponsorblock: true, side_tabs: false, welcomed: true }));
writeFileSync(path.join(old, 'session.json'), JSON.stringify({ tabs: [{ url: 'https://nattugle.localhost/start', title: '' }, { url: pathToFileURL(path.join(path.dirname(require('electron')), 'LICENSES.chromium.html')).href, title: 'Credits' }], active: 0 }));
// Andre nettlesere å hente bokmerker fra
const MAC = process.platform === 'darwin';
const chrome = path.join(dir, 'lokal', 'Google', 'Chrome', ...(MAC ? [] : ['User Data']), 'Default'), fox = MAC ? path.join(dir, 'lokal', 'Firefox', 'Profiles', 'x1.default') : path.join(dir, 'roaming', 'Mozilla', 'Firefox', 'Profiles', 'x1.default');
mkdirSync(chrome, { recursive: true });
mkdirSync(fox, { recursive: true });
const link = (name, url) => ({ type: 'url', name, url });
writeFileSync(path.join(chrome, 'Bookmarks'), JSON.stringify({ roots: { bookmark_bar: { type: 'folder', name: 'Linje', children: [link('Butikk', 'https://butikk.test/'), link('Skript', 'javascript:1'), { type: 'folder', name: 'Mat/drikke', children: [link('Kake', 'https://kake.test/')] }] }, other: { type: 'folder', name: 'Andre', children: [link('Gammel', 'https://gammel.test/')] } } }));
{
  const db = new DatabaseSync(path.join(fox, 'places.sqlite'));
  db.exec(`CREATE TABLE moz_places(id INTEGER PRIMARY KEY, url TEXT); CREATE TABLE moz_bookmarks(id INTEGER PRIMARY KEY, type INTEGER, fk INTEGER, parent INTEGER, position INTEGER, title TEXT, guid TEXT);
    INSERT INTO moz_places VALUES(1,'https://rev.test/'),(2,'https://butikk.test/');
    INSERT INTO moz_bookmarks VALUES(1,2,NULL,0,0,'','root________'),(2,2,NULL,1,0,'menu','menu________'),(3,2,NULL,1,1,'toolbar','toolbar_____'),(4,2,NULL,1,2,'tags','tags________'),(5,2,NULL,3,0,'Dyr','aaaaaaaaaaaa'),(6,1,1,5,0,'Rev','bbbbbbbbbbbb'),(7,1,2,3,1,'Butikk','cccccccccccc'),(8,2,NULL,4,0,'etikett','dddddddddddd'),(9,1,1,8,0,'','eeeeeeeeeeee');`);
  db.close();
}
const start = (at = data) => _electron.launch({
  executablePath: process.env.NATTUGLE_EXE || require('electron'),
  args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), '--no-proxy-server', `--host-resolver-rules=MAP *:443 127.0.0.1:${tls.address().port}, MAP *:80 127.0.0.1:${web.address().port}`, `--ignore-certificate-errors-spki-list=${pin}`, ...(process.env.NATTUGLE_EXE ? [] : [path.join(root, 'app')])],
  env: { ...process.env, NODE_OPTIONS: '', NATTUGLE_DATA: at, LOCALAPPDATA: path.join(dir, at === data ? 'lokal' : 'tom'), APPDATA: path.join(dir, 'roaming'), NATTUGLE_SUPPORT: path.join(dir, at === data ? 'lokal' : 'tom'), NATTUGLE_TEST: '1' },
});
let app = await start();
app.process().stderr.on('data', (d) => { if (/Error:|at .*app\//.test(d)) console.log(String(d)); });
/**
 * Kjører i hovedprosessen med Nattugles egne handlinger tilgjengelig. Feilsøkeren kan avbryte kode som er i gang,
 * også et kall i kjernen, så handlingen legges i køen i stedet.
 */
const ask = (f, arg) => app.evaluate((e, [src, x]) => new Promise((ok, no) => {
  setTimeout(async () => { try { ok(await (0, eval)(`(${src})`)(globalThis.nattugle, x, e)); } catch (err) { no(err); } });
}), [f.toString(), arg]);
/** Et kall som aldri får svar, stopper prøven her og viser hva som henger, i stedet for at alt venter til tiden er ute. */
const main = async (f, arg) => {
  let timer;
  const late = new Promise((ok) => { timer = setTimeout(ok, 60e3, 'sent'); }), answer = ask(f, arg);
  answer.catch(() => {});
  const r = await Promise.race([answer.then((v) => ({ v })), late]);
  clearTimeout(timer);
  if (r !== 'sent') return r.v;
  const short = (p) => Promise.race([p.catch((e) => String(e)), sleep(5000).then(() => 'svarer ikke')]);
  console.log('HENGER', f.toString().slice(0, 300), JSON.stringify(arg)?.slice(0, 200));
  console.log('hovedprosessen:', await short(app.evaluate(() => process.uptime())));
  console.log('fanene:', JSON.stringify(await short(ask((n) => n.state().tabs.map((t) => [t.url, t.id === n.state().active, t.wc && { url: t.wc.getURL(), loading: t.wc.isLoading(), main: t.wc.isLoadingMainFrame(), waiting: t.wc.isWaitingForResponse(), crashed: t.wc.isCrashed() }])))));
  console.log('siden:', await short(ask((n) => n.state().tabs.find((t) => t.id === n.state().active).wc.mainFrame.executeJavaScript('document.readyState'))));
  app.process().kill('SIGKILL');
  process.exit(1);
};
/** app.close() i Playwright kan avbryte et kall i kjernen, og da henger prøven. Vinduet lukkes derfor fra køen. */
const stop = async () => { const gone = new Promise((r) => app.process().once('exit', r)); await main((x) => { setTimeout(() => x.state().win.close(), 50); }).catch(() => {}); await Promise.race([gone, sleep(8000)]); };
const state = () => main((n) => { const { tabs, active } = n.state(); return { active, tabs: tabs.map((t) => ({ id: t.id, url: t.url, title: t.title, label: t.label, awake: !!t.wc, icon: t.icon, blocked: t.blocked, dirty: t.dirty })) }; });
const page = (code) => main((n, c) => n.state().tabs.find((t) => t.id === n.state().active).wc.executeJavaScript(c), code);
const ui = (code) => main((n, c) => n.state().ui.webContents.executeJavaScript(c), code);
const url = async () => { const s = await state(); return s.tabs.find((t) => t.id === s.active)?.url; };
const shot = async (name) => { if (shots) { await sleep(400); screenshot(path.join(shots, name + '.png')); } };
async function visit(u, wanted = u) { await main((n, x) => n.go(x), u); const ok = await until(async () => (await url()) === wanted && (await page('document.readyState')) === 'complete'); await sleep(500); return ok; }

check('starter og viser startsiden', await until(async () => (await url()) === 'nattugle://app/start' && (await page('!!document.querySelector("#q")')), 20000), await state());
check('lisensfilen kommer ikke tilbake fra en gammel økt', !(await state()).tabs.some((t) => t.url.includes('LICENSES')), (await state()).tabs.map((t) => t.url));
await main((n, d, e) => {
  e.app.setPath('downloads', d);
  globalThis.asked = []; globalThis.answer = 1;
  globalThis.menu = null;
  e.Menu.prototype.popup = function () { globalThis.menu = this; };
  n.answer = (o) => { globalThis.asked.push(o.title); return globalThis.answer === 0; };
}, downloads);
const asked = () => main(() => globalThis.asked.splice(0));
const answer = (v) => main((_, x) => { globalThis.answer = x; }, v ? 0 : 1);

check('bokmerker og innstillinger fra 0.2 følger med', (await page('document.body.textContent')).includes('Avisen') && (await main((n) => n.settings().my_filters)) === 'egen.test##.boks');
check('0.2 blir stående urørt', existsSync(path.join(old, 'bookmarks.json')));
await shot('start');

// Blokkering
await visit('www.avis.test', 'https://www.avis.test/');
const shown = (id) => page(`getComputedStyle(document.getElementById('${id}')).display !== 'none'`);
const hit = (k) => seen.some((x) => x.key.startsWith(k));
check('egne skript kjører', (await page('window.ran')) === 1);
check('sporing og annonser stoppet', !hit('www.google-analytics.com') && !hit('www.googletagservices.com') && !hit('googleads'));
check('ufarlig erstatning kjører', (await page('window.standin === 1 && typeof googletag')) === 'object', await page('[window.standin, typeof googletag]'));
check('annonser over WebSocket stoppet', (await page('window.ws')) === 'stoppet');
check('innhold synlig, annonser skjult', (await shown('main')) && !(await shown('ad')) && !(await shown('late')) && !(await shown('f')), [await shown('main'), await shown('ad'), await shown('late'), await shown('f')]);
check('antall blokkerte vises', Number(await ui('document.querySelector(".shield span").textContent')) >= 3);
// Listen over alt som er blokkert, med regelen og listen bak hver forespørsel. Av til den slås på under PC-geek.
await ui('document.querySelector(".shield").click()');
await sleep(400);
check('detaljlisten er av som standard', await ui('![...document.querySelectorAll(".menu .item")].some((x) => x.textContent.includes("Vis alt som er blokkert"))'));
await main((n) => { n.set('geek_requests', true); n.act('reload'); });
await sleep(2500);
await ui('document.querySelector(".shield").click()');
await sleep(400);
await ui('[...document.querySelectorAll(".menu .item")].find((x) => x.textContent.includes("Vis alt som er blokkert")).click()');
await sleep(6000);
const list = await page('[document.querySelectorAll(".hit").length, document.getElementById("list").textContent]');
check('blokkert-listen viser hver forespørsel med regel og liste', list[0] >= 3 && /google-analytics\.com[^]*\.txt: /.test(list[1]) && !list[1].includes('Leter etter'), list);
await shot('blokkert');
await main((n) => { n.act('close'); n.act('settings'); });
await sleep(1500);
await page('document.getElementById("geekshow").click()');
await sleep(800);
const geek = await page('document.getElementById("geekinfo").textContent');
check('PC-geek viser minne, filterlister og versjoner', /MB[^]*easylist\.txt[^]*Chromium/.test(geek), geek);
await page('document.getElementById("geek").scrollIntoView()');
await shot('geek');
await main((n) => n.act('close'));
check('Global Privacy Control', (await page('navigator.globalPrivacyControl')) === true && seen.find((x) => x.key === 'www.avis.test/').headers['sec-gpc'] === '1');
check('siden ser ikke forbindelsen til nettleseren', (await page('window.seen.length + (window.nattugle ? 1 : 0)')) === 0, await page('window.seen'));
check('nettleseren oppgir seg som vanlig Chromium', !/electron|nattugle/i.test(seen[0].headers['user-agent']) && /Chrome\/\d+\.0\.0\.0/.test(seen[0].headers['user-agent']), seen[0].headers['user-agent']);
check('historikk lagres', (await main((n) => n.op('suggest', { typed: 'avis' }).rows.length)) >= 2);
await shot('side');

// Informasjonskapsler
check('fremmed nettsted får ikke lagre kapsler', (await main((_, __, e) => e.session.defaultSession.cookies.get({}).then((c) => c.map((x) => x.name)))).join() === 'besok');
const pic = await page('[window.pic, window.pic2]');
await main((n) => n.act('newtab'));
await visit('andre.test', 'https://andre.test/');
check('gjenkjenning: samme svar på samme nettsted', pic[0] === pic[1]);
check('gjenkjenning: ulikt svar på to nettsteder', (await page('window.pic')) !== pic[0]);
check('gjenkjenning: maskinvare skjult', (await page('navigator.hardwareConcurrency')) === 8);
const battery = await page('navigator.getBattery().then((b) => [b.charging, b.chargingTime, b.dischargingTime === Infinity, b.level].join(), String)');
check('gjenkjenning: alle har fullt batteri, uten at siden får en feil', battery === 'true,0,true,1', battery);
await visit('butikk.test', 'https://butikk.test/');
await sleep(600);
check('kapselbanner: trykker bare på avslag', JSON.stringify(await page('[window.nei, window.ja, window.feil, location.pathname]')) === '[1,null,null,"/"]', await page('[window.nei, window.ja, window.feil, location.pathname]'));
await visit('strict.test', 'https://strict.test/');
check('vernet virker på sider med streng CSP', (await page('navigator.globalPrivacyControl')) === true);

// YouTube
await visit('www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
const yt = await page('({a:window.ytInitialPlayerResponse,b:window.parsed})');
check('YouTube: annonser fjernet, video beholdt', !yt.a?.adPlacements && !yt.b?.adPlacements && (yt.a?.videoDetails || yt.b?.videoDetails)?.title === 'v', yt);
// Rekkefølgen på skriptene er tilfeldig, så ett besøk er ikke nok.
const left = [];
for (let i = 0; i < 25; i++) {
  await main((n, k) => { n.open(`https://www.youtube.com/watch?v=${k}`); }, i);
  left.push(await until(() => page('document.readyState==="complete"&&document.scripts.length>0&&[window.ytInitialPlayerResponse,window.parsed].flatMap((o)=>["adPlacements","playerAds","adSlots"].filter((k)=>JSON.stringify(o).includes(k))).join()+"."')));
  await main((n) => n.close(n.state().active));
}
check('YouTube: ingen annonser i 25 nye faner', left.every((x) => x === '.'), left);

// Svindel og https
await main((n) => n.go('vipps-betaling.com'));
check('advarsel mot etterligning av Vipps', await until(async () => (await url()).startsWith('nattugle://app/warning')) && !hit('vipps-betaling.com'));
await until(() => page('!!document.querySelector("#p")'));
await shot('advarsel');
await page('document.querySelector("#p").click()');
check('advarselen kan overstyres', await until(async () => (await url()) === 'https://vipps-betaling.com/'));
await main((n) => n.go('http://www.usikker.example/'));
check('http brukes når https ikke finnes', await until(async () => (await url()) === 'http://www.usikker.example/' && (await page('document.body.textContent')).includes('uten https')), await url());
await visit('http://www.avis.test/?utm_source=x&a=1', 'https://www.avis.test/?a=1'.replace('https', 'http'));
check('sporingskoder fjernes fra lenker', (await url()).endsWith('/?a=1'), await url());

// Egne sider er stengt for nettsteder
await visit('slem.test', 'https://slem.test/');
check('nettsteder kan ikke åpne innstillingene', (await url()) === 'https://slem.test/' && (await main((n) => n.state().tabs.at(-1).wc.mainFrame.frames.every((f) => !f.url.startsWith('nattugle:') || f.url === '')) || (await page('document.querySelector("iframe").contentDocument === null'))));

// Vinduer som åpnes
let n = (await state()).tabs.length;
await visit('sprett.test', 'https://sprett.test/');
check('vindu som åpner seg selv, stoppes', (await state()).tabs.length === n && (await page('window.auto')) === null);
const click = async (sel) => { const r = await page(`(()=>{const r=document.querySelector('${sel}').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`); await main((x, [a, b]) => { const wc = x.state().tabs.find((t) => t.id === x.state().active).wc; for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x: Math.round(a), y: Math.round(b), button: 'left', clickCount: 1 }); }, r); };
await click('#b');
check('vindu brukeren åpner, får egen fane med forbindelse', await until(async () => (await state()).tabs.length === n + 1 && (await url()) === 'https://andre.test/' && (await page('window.hadOpener'))), await state());
await main((x) => x.act('close'));
check('lukket fane går tilbake til forrige', await until(async () => (await url()) === 'https://sprett.test/'));

// Sider som lukker seg selv
n = (await state()).tabs.length;
await visit('lukker.test', 'https://lukker.test/');
check('en side kan ikke lukke en fane brukeren har åpnet', (await until(() => page('window.proevd'))) === 1 && await sleep(400).then(async () => (await state()).tabs.length === n && (await url()) === 'https://lukker.test/'), await state());
let opened = 0;
await click('#b');
check('et vindu siden har åpnet, kan lukke seg selv', await until(async () => { opened ||= +((await url()) === 'https://lukker.test/vindu'); return opened && (await state()).tabs.length === n && (await url()) === 'https://lukker.test/'; }), { opened, ...(await state()) });

// Tillatelser
check('varsler avslås uten å spørre', (await page('Notification.requestPermission()')) === 'denied' && !(await asked()).length);
check('posisjon spør først', (await page('new Promise(r=>navigator.geolocation.getCurrentPosition(()=>r("ja"),e=>r(e.code)))')) === 1 && (await asked()).join().includes('posisjonen'));

// Nedlastinger
const files = () => readdirSync(downloads);
const get = (name) => page(`void(location.href='/fil?navn=${encodeURIComponent(name)}')`);
await get('notat.txt');
check('vanlig fil lastes ned uten spørsmål', await until(() => files().includes('notat.txt')) && !(await asked()).length);
await get('faktura.pdf.exe');
await until(() => main(() => globalThis.asked.length));
await sleep(400);
check('programfil: spør, og nei avbryter', (await asked()).length === 1 && !files().some((f) => f.includes('faktura')), files());
await answer(true);
await get('oppsett.exe');
check('programfil: ja laster ned', await until(() => files().includes('oppsett.exe')), files());
await answer(false);
await asked();

// Hvile og gjenåpning
await visit('andre.test', 'https://andre.test/');
const id = (await state()).active;
await main((x) => { const t = x.state().tabs.find((y) => y.id === x.state().active); x.act('newtab'); t.sleep(); });
check('hvilende fane gir fra seg prosessen', !(await state()).tabs.find((t) => t.id === id).awake);
await main((x, i) => x.activate(i), id);
check('fanen åpnes igjen med historikk', await until(async () => (await page('document.body.textContent')).includes('andre')) && (await main((x) => x.state().tabs.find((t) => t.id === x.state().active).wc.navigationHistory.canGoBack())));

// Glemme nettsteder
await answer(false);
const cookies = () => main((_, __, e) => e.session.defaultSession.cookies.get({}).then((c) => c.map((x) => x.domain + ' ' + x.name)));
await main((x) => Promise.all(x.state().tabs.filter((t) => t.wc && t.url.includes('www.avis')).map((t) => t.wc.executeJavaScript('localStorage.setItem("spor", "1")'))));
check('kapselen finnes før fanen lukkes', (await cookies()).join().includes('besok'));
await main((x) => { for (const t of x.state().tabs.filter((y) => [...y.origins].some((o) => o.includes('avis')))) x.close(t.id); });
check('kapslene slettes når siste fane lukkes', await until(async () => !(await cookies()).length), await cookies());
await visit('www.avis.test', 'https://www.avis.test/');
check('annen lagring slettes også', !!(await until(() => page('localStorage.getItem("spor") === null'))));
await page('document.querySelector("#pw").focus()');
await main((x) => x.state().tabs.find((t) => t.id === x.state().active).wc.sendInputEvent({ type: 'char', keyCode: 'a' }));
check('passordfelt oppdages', await until(() => main((x) => x.settings().logins.includes('avis.test'))));
await answer(true);
await main((x) => { x.act('newtab'); for (const t of x.state().tabs.filter((y) => y.url.includes('avis'))) x.close(t.id); });
check('spør om innloggingen skal huskes', await until(() => main((x) => x.settings().keep.includes('avis.test'))) && (await cookies()).join().includes('besok'));
await answer(false);

// Rammer som trenger egne kapsler under siden de står på, som dokumentene i Claude
const inFrame = (key) => seen.filter((x) => x.key === key).map((x) => x.headers.cookie);
await visit('dokument.test', 'https://dokument.test/');
check('en ramme får tilbake kapselen som bare gjelder på siden', await until(() => inFrame('ramme.test/kode').length === 1) && inFrame('ramme.test/kode')[0] === 'del=1', inFrame('ramme.test/kode'));
await main((x) => x.act('newtab'));
await visit('annet.test', 'https://annet.test/');
check('  men et annet nettsted ser den ikke', await until(() => inFrame('ramme.test/kode').length === 2) && inFrame('ramme.test/')[1] === undefined && inFrame('ramme.test/kode')[1] === 'del=2', [inFrame('ramme.test/'), inFrame('ramme.test/kode')]);
await main((x) => x.close(x.state().active));
await sleep(2500);
await main((x) => x.activate(x.state().tabs.find((t) => t.url.includes('dokument')).id));
await page('document.querySelector("iframe").src="https://ramme.test/kode"');
check('  og den blir når en annen fane lukkes', await until(() => inFrame('ramme.test/kode').length >= 3) && inFrame('ramme.test/kode').slice(2).every((x) => x === 'del=1'), inFrame('ramme.test/kode'));
await main((x) => { const t = x.state().tabs.find((y) => y.url.includes('dokument')); x.act('newtab'); x.close(t.id); });
check('  og slettes når siden lukkes', await until(async () => !/ramme/.test((await cookies()).join())), await cookies());
await visit('dokument.test', 'https://dokument.test/');
check('  så rammen begynner på nytt', await until(() => inFrame('ramme.test/').length === 3) && inFrame('ramme.test/')[2] === undefined, inFrame('ramme.test/'));

// Stavekontroll med ordbøkene som følger med
await visit('andre.test', 'https://andre.test/');
await page('document.body.insertAdjacentHTML("afterbegin", "<textarea id=ord lang=nb style=\'position:fixed;left:0;top:0;width:200px;height:60px;z-index:9\'></textarea>")');
await main((x) => { const { wc } = x.state().tabs.find((t) => t.id === x.state().active); wc.focus(); globalThis.feil = []; wc.on('context-menu', (_, p) => globalThis.feil.push([p.misspelledWord, p.dictionarySuggestions])); });
let spelled = false;
// Ordboken leses i bakgrunnen, og ord skrevet før den er klar, blir ikke sett på igjen. Da skrives ordet på nytt.
for (let n = 0; n < 3 && !spelled; n++) {
  await ui('Menus.close(true)'); // en åpen meny tar imot tastene
  await page('(() => { const o = document.querySelector("#ord"); o.value = ""; o.focus(); })()');
  for (const c of 'netleser ') {
    await main((x, k) => { const { wc } = x.state().tabs.find((y) => y.id === x.state().active); for (const type of ['keyDown', 'char', 'keyUp']) wc.sendInputEvent({ type, keyCode: k === ' ' ? 'Space' : k }); }, c);
    await sleep(30);
  }
  await sleep(1000);
  spelled = await until(async () => {
    await ui('Menus.close(true)');
    await main((x) => { const { wc } = x.state().tabs.find((t) => t.id === x.state().active); for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x: 15, y: 12, button: 'right', clickCount: 1 }); });
    await sleep(400);
    // Mac bruker ordboken i systemet, og på testmaskinen er den engelsk. Der holder det at ordet blir sett.
    return main((x, mac) => x && globalThis.feil.some(([w, s]) => w === 'netleser' && (mac || s.includes('nettleser'))), MAC);
  }, 4000);
}
check('stavekontroll på norsk uten nettet', spelled, await main(() => globalThis.feil.slice(-1)));

// Innstillinger og grensesnitt
await main((x) => { x.open('nattugle://app/start', {}); });
await until(() => page('!!document.querySelector("#clock .time")'));
check('klokka viser tiden', /^\d\d:\d\d$/.test(await page('document.querySelector("#clock").textContent')) && (await page('document.querySelector("#clock").dataset.style')) === 'thin', await page('document.querySelector("#clock").outerHTML'));
const startTab = (await state()).active;
await page('document.querySelector("#clock").click()');
check('klokka åpner valgene for klokka', await until(() => page('!document.querySelector("#panel").hidden&&!document.querySelector("#panel-klokke").hidden')));
const styles = await page('[...document.querySelectorAll(".clocks button")].map((b)=>b.value)');
check('mange klokker å velge i', styles.length === 28 && new Set(styles).size === 28, styles);
const broken = [];
for (const s of styles) { await page(`document.querySelector('.clocks button[value=${s}]').click()`); if (!(await page(`(()=>{const c=document.querySelector("#clock"),r=c.firstChild.getBoundingClientRect();return c.dataset.style==="${s}"&&r.width>20&&r.height>20&&r.width<=document.querySelector("#page").clientWidth+1})()`))) broken.push(s); }
check('alle klokkene tegnes og får plass', !broken.length, broken);
check('tiden med ord', (await page('[[0,0],[9,58],[10,15],[10,20],[12,30],[23,45],[11,32],[11,33]].map((x)=>spoken(...x)).join()')) === 'tolv,ti,kvart over ti,ti på halv elleve,halv ett,kvart på tolv,halv tolv,fem over halv tolv', await page('[[0,0],[9,58],[10,15],[10,20],[12,30],[23,45],[11,32],[11,33]].map((x)=>spoken(...x)).join()'));
await main((x) => { x.open('nattugle://app/settings', {}); });
await until(() => page('!!document.querySelector("a[href$=tilpass]")'));
await page('document.querySelector("a[href$=tilpass]").click()');
check('innstillingene åpner panelet på startsiden', await until(async () => (await url()) === 'nattugle://app/start' && (await page('!document.querySelector("#panel").hidden'))), await url());
await page('document.querySelector(".clocks button[value=hands]").click()');
await page(`(()=>{const f=document.querySelector('#addlink'),[u,n]=f.querySelectorAll('input');u.value='javascript:alert(1)';f.requestSubmit();u.value='www.avis.test/side';u.dispatchEvent(new Event('input'));n.value='Min avis';f.requestSubmit()})()`);
await page(`document.querySelector('#panel-innhold [data-f=note]').click();document.querySelector('#panel-innhold [data-f="search-1"]').click()`);
await page(`(()=>{const n=document.querySelector('#note');n.value='kjøp melk';n.dispatchEvent(new Event('input'));n.dispatchEvent(new Event('blur'))})()`);
await page(`document.querySelector('.backs button[value=aurora]').click()`);
const chosen = await until(() => main((x) => { const s = x.settings(); return s.start_back === 'aurora' && s; }));
check('valgene på startsiden lagres', chosen?.clock_style === 'hands' && chosen.start_text === 'kjøp melk' && chosen.start_note && chosen.start_link_list.length === 1 && chosen.start_link_list[0].url === 'https://www.avis.test/side' && chosen.start_link_list[0].title === 'Min avis' && chosen.start_order.indexOf('search') === 2, chosen);
await page(`nattugle.post({t:'set',key:'scam_guard',value:false})`); await sleep(150);
check('startsiden kan bare endre seg selv', await main((x) => x.settings().scam_guard));
await main((x, id) => { x.close(x.state().active); x.activate(id); }, startTab);
check('den åpne startsiden får valgene', await until(() => page('!!document.querySelector("#clock svg .hour")&&document.querySelector("#note").value==="kjøp melk"&&document.querySelector("#links a").href==="https://www.avis.test/side"&&document.documentElement.dataset.back==="aurora"')), await page('document.body.innerHTML.slice(0,900)'));
await page('openPanel()');
await page('(()=>{const b=document.querySelector("#panel footer button");b.click();b.click()})()');
const back = await until(() => main((x) => { const s = x.settings(); return s.clock_style === 'thin' && !s.start_note && !s.start_back && s; }));
check('standard igjen, men snarveier og notat er beholdt', back?.start_link_list.length === 1 && back.start_text === 'kjøp melk', back);
await main((x) => { for (const [key, value] of [['start_link_list', []], ['start_text', '']]) x.op('set', { key, value }); x.close(x.state().active); });
await main((x) => x.act('settings'));
await until(() => page('document.querySelectorAll("[data-bool]").length > 5'));
const pick = (k, v) => page(`document.querySelector('[data-seg=${k}] button[value="${v}"]').click()`);
const presets = await page('document.querySelectorAll(".preset").length');
for (const [name, base] of [['Nordlys', '#0d2030'], ['Lavendel', '#dcd4f4']]) {
  await page(`document.querySelector('.preset[data-base="${base}"]').click()`);
  check('fargesett ' + name, await until(async () => (await ui('document.documentElement.style.cssText')).includes(base) && await page(`document.querySelector('.preset[data-base="${base}"]').getAttribute('aria-pressed') === 'true'`)));
  await sleep(400);
  await shot('tema-' + name.toLowerCase());
}
check('tjue fargesett', presets === 20, presets);
await page('document.querySelector(".preset[data-base=\\"#12172b\\"]").click()');
check('farger endres med en gang', await until(async () => (await ui('document.documentElement.style.cssText')).includes('#12172b')));
const pixel = () => main(async (x) => [...(await x.state().tabs.find((t) => t.id === x.state().active).view.webContents.capturePage({ x: 300, y: 300, width: 4, height: 4 })).toBitmap().subarray(0, 4)]);
const settingsTab = (await state()).active;
await main((x) => x.act('newtab'));
await visit('bar.test', 'https://bar.test/');
check('side uten egen bakgrunn er hvit i mørkt tema', await until(async () => (await pixel()).join() === '255,255,255,255'), await pixel());
await shot('hvit-side');
await visit('mork.test', 'https://mork.test/');
check('side som ber om mørkt, er mørk', (await pixel())[0] < 60, await pixel());
await main((x) => { x.go('https://consent.youtube.com/m'); });
check('YouTubes egen samtykkeside: avslår', await until(async () => (await url()) === 'https://consent.youtube.com/save?v=nei'), await url());
// Googles innlogging avviser nettlesere som skjuler hva de er
await visit('https://accounts.google.com/v3/signin');
{
  const x = await page('window.sett'), sent = seen.find((r) => r.key === 'accounts.google.com/v3/signin').headers['user-agent'];
  check('Googles innlogging får vite hva nettleseren er', /Electron\/\d/.test(sent) && x.ua === sent && 'Mozilla/' + x.app === sent, [sent, x]);
  check('og de ekte tallene om PC-en', x.kjerner === cpus().length, x.kjerner);
}
await visit('https://www.avis.test/');
check('andre nettsteder får fortsatt det vanlige navnet', !/electron|nattugle/i.test(await page('navigator.userAgent')) && !/electron|nattugle/i.test(seen.findLast((r) => r.key === 'www.avis.test/').headers['user-agent']));
await visit('https://consent.google.com/m');
const asksOn = async (url, source) => main((n, [u, top]) => n.op('check', { url: u, top, source: top, kind: 'image', method: 'GET' }), [url, source]);
check('Googles samtykkeside: ingenting blokkeres der, men ellers', (await asksOn('https://securepubads.g.doubleclick.net/i.png', 'https://consent.google.com/m')) === null && (await asksOn('https://securepubads.g.doubleclick.net/i.png', 'https://www.avis.test/')) !== null);
await until(() => page('window.nei'));
await sleep(1500);
check('Googles samtykkeside: avslår én gang om gangen', (await page('window.nei')) === 1, await page('window.nei'));
await visit('https://skygge.test/');
check('banner i en egen del av siden: avslår', await until(() => page('window.nei===1')));
await visit('https://tilfeldig.test/');
check('rute med tilfeldige navn: godkjenner bare nødvendige', await until(() => page('window.nei===1&&!window.ja&&!window.feil')));
await visit('https://to-steg.test/');
check('avslag i to steg: velger bort og lagrer', await until(() => page('window.lagret===1')), await page('JSON.stringify([window.tilpass,window.lagret,window.feil])'));
check('avslag i to steg: trykker aldri «Godta»', await page('!window.ja'));
await visit('https://betalt.test/');
await until(() => page('window.klar'));
await sleep(2500);
check('koster avslaget penger, trykkes ingenting', await page('!!window.klar&&!window.tilpass&&!window.betalt&&!window.ja'));
await main((x) => x.close(x.state().active));
await main((x, i) => x.activate(i), settingsTab);
await pick('side_tabs', 'true');
check('faner på siden', await until(async () => (await ui('document.body.classList.contains("side")')) && (await main((x) => x.state().tabs.find((t) => t.id === x.state().active).view.getBounds().x)) === 220));
check('adressefeltet følger fanen', (await ui('document.querySelector("#address").value')) === '', await ui('document.querySelector("#address").value'));
await shot('side-faner');
await pick('side_tabs', 'false');
await main((x) => { x.state().ui.webContents.focus(); x.act('address'); });
await sleep(200);
await main((x) => { for (const c of 'av') x.state().ui.webContents.sendInputEvent({ type: 'char', keyCode: c }); });
check('adressefeltet fullfører', await until(async () => (await ui('document.querySelector("#address").value')) === 'avis.test' && !(await ui('document.querySelector("#rows").hidden'))), await ui('document.querySelector("#address").value'));
await shot('forslag');
await main((x) => x.state().ui.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' }));
check('Enter åpner det som er fullført', await until(async () => /^https:\/\/(www\.)?avis\.test\/$/.test(await url())), await url());
await main((x) => x.go('finnesikke.invalid.example'));
await main((x) => x.act('downloads'));
await until(() => page('document.querySelectorAll(".row").length >= 3'));
check('nedlastingssiden viser filene', (await page('document.body.textContent')).includes('oppsett.exe') && (await page('document.body.textContent')).includes('Avbrutt'));
await shot('nedlastinger');

// Arbeidsområder
await visit('www.avis.test', 'https://www.avis.test/');
await page('localStorage.setItem("hemmelig", "1")');
const fp = await page('window.pic'), homeTabs = (await state()).tabs.length;
const jobb = await main((x) => x.addRoom('Jobb', '#5b8def'));
await main((x, id) => x.goRoom(id), jobb);
check('nytt område starter tomt', await until(async () => (await url()) === 'nattugle://app/start' && !(await page('document.body.textContent')).includes('Avisen')), await url());
check('området har egne faner og egen farge', (await ui('document.querySelectorAll(".tab").length')) === 1 && (await ui('document.querySelector(".room[aria-current] span").textContent')) === 'Jobb' && (await ui('document.documentElement.style.cssText')).toLowerCase().includes('#5b8def'), await ui('document.documentElement.style.cssText'));
const before2 = seen.length;
await visit('www.avis.test', 'https://www.avis.test/');
check('områdene deler ikke kapsler eller lagring', !seen.slice(before2).find((x) => x.key === 'www.avis.test/').headers.cookie && (await page('localStorage.getItem("hemmelig")')) === null);
check('nettsteder ser ikke at det er samme PC', (await page('window.pic')) !== fp);
check('vernet virker også i nye områder', (await page('window.standin === 1 && window.ws')) === 'stoppet' && !(await shown('ad')) && !hit('www.google-analytics.com'));
await click('#link');
check('nytt vindu blir i samme område', await until(async () => { const r = await main((x) => { const s = x.state(), t = s.tabs.find((y) => y.id === s.active); return [t.room, t.url, t.wc.session === t.session]; }); return r[0] === jobb && r[1] === 'https://andre.test/' && r[2]; }));
await shot('omrade');
await main((x) => x.act('bookmark'));
await main((x) => x.goRoom(0));
check('historikk og bokmerker er adskilt', !(await main((x) => x.op('site', { url: 'https://andre.test/' }).marked)) && (await main((x, id) => x.op('site', { url: 'https://andre.test/', room: id }).marked, jobb)));
check('fanene står urørt i det første området', (await url()) === 'https://www.avis.test/' && (await ui('document.querySelectorAll(".tab").length')) === homeTabs, [await url(), await ui('document.querySelectorAll(".tab").length'), homeTabs]);
await main((x, id) => { const s = x.state(); x.open('https://butikk.test/'); x.sendToRoom(s.tabs.find((t) => t.url === 'https://butikk.test/' || t.id === x.state().active), id); }, jobb);
check('fane kan flyttes til et annet område', await until(() => main((x, id) => x.state().tabs.filter((t) => t.room === id).length === 3, jobb)), (await state()).tabs);
await main((x) => x.op('set', { key: 'side_tabs', value: true }) && x.settingsChanged());
check('en prikk for hvert område', (await until(async () => (await ui('document.querySelectorAll("#dots .dotbtn:not(.add)").length')) === 2)) && (await ui('new Set([...document.querySelectorAll("#dots i")].map((i) => i.style.background)).size')) === 2);
await ui('document.querySelectorAll("#dots .dotbtn")[1].click()');
check('prikken bytter område', await until(async () => (await main((x) => x.room())) === jobb && (await ui('document.querySelectorAll("#dots .dotbtn")[1].getAttribute("aria-current")')) === 'true'));
check('siden ligger som et kort', await until(() => main((x) => { const s = x.state(), b = s.tabs.find((t) => t.id === s.active).view.getBounds(), [w, h] = s.win.getContentSize(); return b.x + b.width === w - 8 && b.y + b.height === h - 8; })));
// Favoritter i Jobb
await ui('document.querySelector("#addfav").click()');
check('siden blir favoritt', await until(async () => (await ui('document.querySelectorAll("#favs .tab[aria-selected=true]").length')) === 1));
const favHome = await url();
await visit('kake.test', 'https://kake.test/');
await main((x) => x.act('close'));
const fav = () => main((x) => { const t = x.state().tabs.filter((y) => y.pinned); return t.map((y) => [y.url, !!y.wc, y.room]); });
check('lukket favoritt blir stående og begynner på nytt', await until(async () => { const f = await fav(); return f.length === 1 && !f[0][1] && f[0][0] === favHome; }), await fav());
check('favoritten hører til området', (await fav())[0][2] === jobb);
await shot('favoritt-hviler');
await ui('(() => { const e = document.querySelector("#favs .tab"), o = { bubbles: true, pointerId: 1, button: 0 }; e.setPointerCapture = () => {}; e.dispatchEvent(new PointerEvent("pointerdown", o)); e.dispatchEvent(new PointerEvent("pointerup", o)); })()');
check('favoritten åpnes igjen', await until(async () => (await fav())[0][1] && (await main((x) => { const s = x.state(); return s.tabs.find((t) => t.id === s.active).pinned; }))));
await shot('prikk-byttet');
const drag = (from, to) => ui(`(() => { const e = document.querySelector('${from}'), a = e.getBoundingClientRect(), b = document.querySelector('${to}').getBoundingClientRect(); e.setPointerCapture = () => {};
  const at = (type, r, dy = 0) => e.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 + dy }));
  at('pointerdown', a); at('pointermove', b); at('pointerup', b); })()`);
await drag('#tabs .tab', '#favs');
check('fane kan dras til favorittene', await until(async () => (await fav()).length === 2), await fav());
await drag('#favs .tab:nth-child(2)', '#new');
check('og dras ut igjen', await until(async () => (await fav()).length === 1), await fav());
await ui('document.querySelectorAll("#dots .dotbtn")[0].click()');
await until(async () => (await main((x) => x.room())) === 0);
await shot('omrader-side');
const edges = () => ui('[document.querySelector("#field").getBoundingClientRect().left, document.querySelector("#page").getBoundingClientRect().left].join()');
check('adressefeltet følger kanten til fanene', (await edges()) === '220,220', await edges());
{
  const put = (o) => main((x, o) => { for (const [key, value] of Object.entries(o)) x.op('set', { key, value }); x.settingsChanged(); }, o), wrong = [];
  for (const density of [0, 1, 2]) for (const frame of [true, false]) for (const w of [220, 400]) {
    await put({ density, frame, side_width: w });
    if (!(await until(async () => (await edges()) === `${w},${w}`, 1500))) wrong.push([density, frame, w, await edges()]);
  }
  check('også med andre bredder og størrelser', !wrong.length, wrong);
  await put({ density: 1, frame: true, side_width: 56 }); await sleep(300);
  check('smalt sidefelt: adressefeltet ligger rett etter knappene', await ui('document.querySelector("#field").getBoundingClientRect().left >= document.querySelector("#lead").lastChild.getBoundingClientRect().right'));
  await put({ side_width: 220 });
}
await main((x) => x.act('newtab'));
await shot('prikker-start');
await main((x) => x.op('set', { key: 'frame', value: false }) && x.settingsChanged());
await shot('uten-luft');
// Skjulte sidefaner
{
  const left = () => main((x) => { const s = x.state(); return s.tabs.find((t) => t.id === s.active).view.getBounds().x; });
  const over = () => main((x) => { const s = x.state(); return s.win.contentView.children.at(-1) === s.ui; });
  const move = (x, y = 300) => main((n, [x, y]) => n.state().ui.webContents.sendInputEvent({ type: 'mouseMove', x, y }), [x, y]);
  const out = () => ui('document.body.classList.contains("peek")');
  await move(200, 62); await sleep(100);
  await ui('document.querySelector(".tuckbtn").click()');
  check('knappen skjuler fanene, og nettsiden får plassen', await until(async () => (await left()) === 8 && !(await out()) && !(await over())), [await left(), await out(), await over()]);
  await shot('skjulte-faner');
  await move(3); await sleep(20); await move(4);
  check('fanene kommer over nettsiden når musen er ved kanten', await until(async () => (await out()) && (await over()) && (await left()) === 8), [await left(), await out(), await over()]);
  await shot('skjulte-faner-frem');
  // Den ekte musen på maskinen står et annet sted, og Windows melder om den når rekkefølgen i vinduet endres. Da skjules
  // fanene med rette, så hele bevegelsen gjøres om igjen. Med en ekte mus prøves det i vindu.mjs.
  const again = async (f) => { for (let i = 0; i < 4; i++) { await move(3); await sleep(20); await move(4); await until(out, 1500); if (await f()) return true; await ui('Menus.close(true)'); await move(600); await sleep(300); } return false; };
  check('og blir der mens musen er over dem', await again(async () => { for (let i = 0; i < 6; i++) { await move(120 + (i % 2)); await sleep(100); } return out(); }));
  check('og mens en meny er åpen', await again(async () => {
    await move(120);
    await ui('document.querySelector("#tabs .tab").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 90, clientY: 200 }))');
    await until(() => ui('!document.querySelector("#menus").hidden')); await move(600); await sleep(500);
    return out();
  }));
  await ui('Menus.close(true)'); await main((x) => x.act('sidehide')); await main((x) => x.act('sidehide'));
  await move(120); await move(600); await sleep(20); await move(601);
  check('og skjules når musen flyttes bort', await until(async () => !(await out()) && !(await over())), [await out(), await over()]);
  await main((x) => x.act('sidehide'));
  check('og vises fast igjen', await until(async () => (await left()) === 220), await left());
}
await main((x) => { x.op('set', { key: 'frame', value: true }); x.act('close'); });
await main((x) => x.op('set', { key: 'side_tabs', value: false }) && x.settingsChanged());

// Minnegrensen
await main((x) => { for (const t of x.state().tabs) t.lastActive -= 120e3; x.op('set', { key: 'memory_limit', value: 1 }); });
const awake = async () => (await state()).tabs.filter((t) => t.awake).length, many = await awake();
await main((x) => x.tick());
check('over minnegrensen lukkes én fane om gangen', (await awake()) === many - 1, [many, await awake()]);
for (let i = 0; i < many + 2; i++) await main((x) => x.tick());
check('fanen i bruk og halvskrevne skjemaer røres ikke', (await main((x) => x.state().tabs.every((t) => (t.id === x.state().active || t.dirty) === !!t.wc))), await state());
await main((x) => x.op('set', { key: 'memory_limit', value: 0 }));

// Velkomst og import
await main((x) => { x.act('newtab'); x.act('welcome'); });
check('velkomstsiden finner nettleserne', await until(async () => (await page('[...document.querySelectorAll("#sources b")].map((b) => b.textContent).join()')) === 'Chrome,Firefox'), await page('document.querySelector("#sources").textContent'));
await shot('velkommen');
await page('document.querySelector(".next").click()');
await page('document.querySelectorAll("#sources button").forEach((b) => b.click())');
check('bokmerker hentes', await until(async () => (await page('[...document.querySelectorAll("#sources small")].map((b) => b.textContent).join()')) === '3 bokmerker hentet.,1 bokmerke hentet.'), await page('document.querySelector("#sources").textContent'));
await shot('velkommen-import');
const got = await main((x) => x.op('marks').map((m) => `${m.folder || ''}:${m.title}`).join());
check('mappene følger med', got === ':Avisen,:Butikk,Mat-drikke:Kake,Andre bokmerker:Gammel,Dyr:Rev', got);
for (const [i, name] of ['vern', 'trygg', 'utvidelser', 'utseende', 'epost', 'omrader', 'standard', 'ferdig'].entries()) { await page(`document.querySelector(".foot .next").click()`); await shot(`velkommen-${name}`); if (name === 'vern') {
  await page('document.querySelector("[data-bool=check_downloads]").click(); document.querySelector("#search").value = 1; document.querySelector("#search").dispatchEvent(new Event("change"))');
  check('vern og søk velges på velkomstsiden', await until(() => main((x) => x.settings().check_downloads === false && x.settings().search === 1)));
  await main((x) => { x.op('set', { key: 'check_downloads', value: true }); x.op('set', { key: 'search', value: 0 }); });
}
if (name === 'trygg') check('rådene om trygg bruk, der banker er på fra før', (await page('steps[at].dataset.step + document.querySelector("[data-step=trygg] [data-bool=skip_banks]").checked')) === 'tryggtrue');
if (name === 'utvidelser') check('utvidelsene har logo', await until(() => page('[...document.querySelectorAll("#exts img")].filter((i) => i.naturalWidth === 64).length === 6')));
if (name === 'utvidelser') check('anbefalte utvidelser på velkomstsiden', (await page('[...document.querySelectorAll("#exts b")].map((b) => b.textContent).join()')).startsWith('SponsorBlock,') && (await page('document.querySelectorAll("#exts button:not(:disabled)").length')) === 6);
if (name === 'standard') {
  await main((_, __, e) => { globalThis.opened = []; globalThis.standard = '/annen'; e.app.isDefaultProtocolClient = () => globalThis.standard === process.execPath; e.app.getApplicationInfoForProtocol = async () => ({ path: globalThis.standard }); e.shell.openExternal = async (u) => { globalThis.opened.push(u); }; e.app.setAsDefaultProtocolClient = (p) => { globalThis.opened.push(p); return true; }; });
  await page('send({ t: "standard" })');
  await until(() => page('!!document.querySelector("#standard button")'));
  await page('document.querySelector("#standard button").click()');
  check('valget av standardnettleser går til systemet', await until(async () => (await main(() => globalThis.opened.join())) === (MAC ? 'http,https' : 'ms-settings:defaultapps?registeredAppUser=Nattugle')));
  await main((x) => { globalThis.standard = process.execPath; x.state().win.emit('focus'); });
  check('siden ser at Nattugle er valgt', await until(async () => (await page('document.querySelector("#standard").textContent')).startsWith('Nattugle er standardnettleseren')));
}
if (name === 'omrader') { await page('document.querySelector("#ideas button").click()'); check('område fra velkomstsiden', await until(async () => (await main((x) => x.settings().rooms.length)) === 3)); } }
await page('document.querySelector("[data-step=ferdig] .done").click()');
check('velkomsten avsluttes på startsiden', await until(async () => (await url()) === 'nattugle://app/start' && (await main((x) => x.settings().welcomed))));
await shot('start-mapper');
await main((x) => x.act('bookmarks'));
await until(() => page('document.querySelectorAll(".line").length === 5'));
await shot('bokmerker');
await page('[...document.querySelectorAll(".folder button")].at(-1).click()');
await page('[...document.querySelectorAll(".folder button")].at(-1).click()');
check('bokmerkemappe kan slettes', await until(() => page('document.querySelectorAll(".line").length === 4')));
await main((x) => x.act('rooms'));
await until(() => page('document.querySelectorAll(".room").length === 3'));
await shot('omrader');
const skole = await main((x) => x.settings().rooms[2].id);
await main((x, id) => x.removeRoom(id), skole);
check('område kan slettes', await until(() => page('document.querySelectorAll(".room").length === 2')));
// Menyene
const menuTree = `(() => { const f = (m) => [...m.children].filter((e) => e.matches('.item')).map((e) => e.querySelector('span').textContent); return [...document.querySelectorAll('.menu')].map(f); })()`;
const openMenu = async (name, m) => { await ui(`Menus.close(true); window.app.send('${name}', ${JSON.stringify({ x: 5, y: 5, ...m })})`); await until(async () => (await ui(menuTree)).length === 1); return (await ui(menuTree))[0]; };
/** Klikker seg gjennom menyen som er åpen, og gir innholdet i den siste undermenyen. */
const pickItem = async (...names) => { for (const n of names) await ui(`(() => { const e = [...document.querySelectorAll('.menu .item')].findLast((e) => e.querySelector('span').textContent === ${JSON.stringify(n)}); e.dispatchEvent(new PointerEvent('pointermove')); if (!e.hasAttribute('aria-haspopup')) e.click(); })()`); return (await ui(menuTree)).at(-1); };
const press = (keyCode) => main((x, k) => { const u = x.state().ui.webContents; u.sendInputEvent({ type: 'keyDown', keyCode: k }); u.sendInputEvent({ type: 'keyUp', keyCode: k }); }, keyCode);
const all = await openMenu('menu-main');
await shot('meny');
const inRooms = await pickItem('Arbeidsområder');
await shot('undermeny');
const inMarks = await ui(`(() => { const e = [...document.querySelector('.menu').children].find((e) => e.textContent.startsWith('Bokmerker')); e.dispatchEvent(new PointerEvent('pointermove')); })()`).then(() => ui(menuTree)).then((x) => x[1]);
check('hovedmenyen har områder, mapper og velkomst', inRooms.join() === 'Privat,Jobb,Sett PIN eller passord …,Nytt eller endre …' && inMarks.includes('Andre bokmerker'), [all, inRooms, inMarks]);
const inside = {};
for (const n of ['Historikk', 'Denne siden', 'Om og hjelp']) inside[n] = await pickItem(n);
await shot('meny-hjelp');
check('det som brukes ofte, står rett i menyen, og resten samlet under', all.length <= 14 && ['Ny fane', 'Nedlastinger', 'Passord', 'Utvidelser', 'Innstillinger'].every((n) => all.includes(n))
  && ['Vis historikken', 'Åpne lukket fane igjen', 'Slett nettleserdata …'].every((n) => inside.Historikk.includes(n)) && ['Søk på siden', 'Skriv ut …', 'Skjul et element på siden', 'Zoom inn', 'Zoom ut', 'Vanlig størrelse'].every((n) => inside['Denne siden'].includes(n))
  && ['Nytt i Nattugle', 'Meld feil eller send forslag', 'Velkomstsiden', 'Se etter ny versjon', 'Oppdater filterlistene nå', 'Frigjør minne nå', 'Lisenser'].every((n) => inside['Om og hjelp'].includes(n)), [all, inside]);
await pickItem('Om og hjelp', 'Se etter ny versjon');
check('spørsmål om ny versjon får svar', await until(async () => (await ui('document.querySelector("#note span").textContent')).startsWith('Oppdateringer virker bare')));

// Dvale fra fanemenyen
{
  const here = async () => main((x) => { const s = x.state(); return s.tabs.filter((t) => t.room === x.room()).map((t) => ({ id: t.id, awake: !!t.wc, now: t.id === s.active, dirty: t.dirty })); });
  await visit('andre.test', 'https://andre.test/');
  const nap = (await state()).active, moon = () => ui(`(() => { const e = [...document.querySelectorAll('.tab')].find((e) => e.title.includes('I dvale')); return !!e && getComputedStyle(e.querySelector('.fav')).opacity < 1; })()`);
  check('fanen i bruk kan ikke legges i dvale', (await openMenu('menu-tab', { id: nap })).includes('Legg i dvale') && await ui(`[...document.querySelectorAll('.menu .item')].find((e) => e.textContent.startsWith('Legg i dvale')).getAttribute('aria-disabled') === 'true' || [...document.querySelectorAll('.menu .item')].find((e) => e.textContent.startsWith('Legg i dvale')).disabled === true`));
  await ui('Menus.close(true)');
  await main((x) => x.act('newtab'));
  await until(async () => (await here()).some((t) => t.now && t.id !== nap));
  await main((x, i) => { x.state().tabs.find((t) => t.id === i).wc.usesMedia = true; }, nap);
  await openMenu('menu-tab', { id: nap }); await pickItem('Legg i dvale'); await sleep(200);
  check('fane med kamera eller mikrofon får ikke sove', (await here()).find((t) => t.id === nap).awake);
  await main((x, i) => { x.state().tabs.find((t) => t.id === i).wc.usesMedia = false; }, nap);
  await openMenu('menu-tab', { id: nap }); await pickItem('Legg i dvale');
  check('fane legges i dvale fra menyen', await until(async () => !(await here()).find((t) => t.id === nap).awake));
  check('dvalen synes på fanen', await until(moon));
  await shot('dvale');
  check('menyen sier at fanen er i dvale', (await openMenu('menu-tab', { id: nap })).includes('Er i dvale'));
  await ui('Menus.close(true)');
  await main((x, i) => x.activate(i), nap);
  check('fanen våkner når den åpnes', await until(async () => (await page('document.body.textContent')).includes('andre')));
  await openMenu('menu-tab', { id: nap }); await pickItem('Legg alle andre i dvale');
  check('alle andre legges i dvale, men ikke halvskrevne skjemaer', await until(async () => (await here()).every((t) => t.awake === (t.now || t.dirty))), await here());
}
// Minnesparing
{
  const { limits, on } = require('../app/saver.js'), gb = (n) => n * 1024;
  const plain = { saver: 'auto', sleep_minutes: 15, memory_limit: 1500 };
  check('minnesparing slår seg på med 8 GB eller mindre', on('auto', gb(4)) && on('auto', gb(8)) && !on('auto', gb(12)) && on('on', gb(32)) && !on('off', gb(4)));
  const weak = limits(plain, { total: gb(4), free: gb(2) }), strong = limits(plain, { total: gb(16), free: gb(8) });
  check('sparingen setter lavere grenser', weak.minutes === 3 && weak.limit === 614 && !weak.tight && strong.minutes === 15 && strong.limit === 1500, [weak, strong]);
  const own = limits({ saver: 'on', sleep_minutes: 1, memory_limit: 500 }, { total: gb(8), free: gb(4) }), never = limits({ saver: 'on', sleep_minutes: 0, memory_limit: 0 }, { total: gb(8), free: gb(4) });
  check('men aldri slappere enn det brukeren har valgt', own.minutes === 1 && own.limit === 500 && never.minutes === 0 && never.limit === 1200, [own, never]);
  check('lite ledig minne merkes på alle maskiner', limits(plain, { total: gb(16), free: 900 }).tight && limits(plain, { total: gb(4), free: 390 }).tight && !limits({ ...plain, saver: 'off' }, { total: gb(4), free: 100 }).tight);
  const real = await main((x) => x.realMachine());
  check('minnet på maskinen leses', real.total > 1000 && real.free > 100 && real.free <= real.total, real);

  const now = (await state()).active;
  for (const u of ['https://andre.test/', 'https://bar.test/']) await visit2(u);
  async function visit2(u) { await main((n, x) => { const had = n.state().tabs.map((t) => t.id); n.open(x, { background: true }); return had; }, u).then((had) => until(() => main((n, [x, had]) => n.state().tabs.some((t) => !had.includes(t.id) && t.url === x && t.title && !t.loading), [u, had]))); }
  await main((x) => { for (const t of x.state().tabs) t.lastActive -= 45e3; x.op('set', { key: 'sleep_minutes', value: 0 }); });
  const before = await awake();
  await main((x) => x.tick());
  check('faner blir stående når maskinen har nok minne', (await awake()) === before, [before, await awake()]);
  await main((x) => { x.machine.free = 300; x.tick(); });
  check('er maskinen nesten tom for minne, hviler fanen som er minst brukt', (await awake()) === before - 1, [before, await awake()]);
  await main((x) => { x.op('set', { key: 'saver', value: 'off' }); x.tick(); });
  check('men ikke når sparingen er av', (await awake()) === before - 1);
  await main((x) => { x.machine.free = 8192; x.op('set', { key: 'saver', value: 'tull' }); });
  check('en ukjent verdi blir automatisk', (await main((x) => x.settings().saver)) === 'auto');
  await visit2('https://andre.test/');
  await openMenu('menu-main'); await pickItem('Om og hjelp', 'Frigjør minne nå');
  check('frigjør minne fra menyen', await until(async () => (await state()).tabs.every((t) => (t.id === now || t.dirty) === t.awake)), await state());
  await main((x) => { x.op('set', { key: 'sleep_minutes', value: 15 }); for (const u of ['https://andre.test/', 'https://bar.test/']) for (const t of x.state().tabs.filter((t) => t.url === u && !t.wc)) x.close(t.id); });
}
const folder = await openMenu('menu-marks', { folder: 'Dyr' });
check('mappe på bokmerkelinjen', folder.join() === 'Rev,Alle bokmerker' || folder.join() === 'Ingen bokmerker ennå,Alle bokmerker', folder);
await openMenu('menu-mark', { i: 1 });
await pickItem('Åpne i arbeidsområde', 'Jobb');
check('bokmerke åpnes i et annet område', await until(async () => (await main((x) => x.room())) === jobb && (await url()) === 'https://butikk.test/'));
await openMenu('menu-rooms');
check('området som vises, er merket', (await ui(`document.querySelector('.item[aria-checked=true]').innerText`)).startsWith('Jobb') && !(await ui(`document.querySelector('.menu').textContent.includes('\\t')`)));
await shot('omrademeny');
await pickItem('Privat');
check('områdemenyen bytter', await until(async () => (await main((x) => x.room())) === 0));
await openMenu('menu-rooms');
await press('Escape');
check('Escape lukker menyen', await until(async () => !(await ui(menuTree)).length));
await openMenu('menu-rooms');
await press('Down'); await press('Down'); await press('Enter');
check('piltaster og Enter velger i menyen', await until(async () => (await main((x) => x.room())) === jobb));
await main((x) => x.goRoom(0));
await openMenu('menu-rooms');
await ui(`document.querySelector('#menus').dispatchEvent(new PointerEvent('pointerdown'))`);
check('klikk utenfor lukker menyen', !(await ui(menuTree)).length && (await until(() => main((x) => { const { win, tabs, active } = x.state(); return win.contentView.children.at(-1) === tabs.find((t) => t.id === active).view; }))));
// Høyreklikk på en side skal ikke ta fokus fra feltet brukeren skriver i.
await visit('https://butikk.test/');
await page(`document.body.innerHTML = '<input id=felt value=hei style="position:fixed;left:10px;top:10px;width:200px;height:30px">'; window.blurs = 0; felt.onblur = () => blurs++; felt.focus(); felt.select(); 1`);
await main((x) => { const { wc } = x.state().tabs.find((t) => t.id === x.state().active); wc.focus(); for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, button: 'right', x: 30, y: 25, clickCount: 1 }); });
check('høyreklikk på siden åpner menyen ved musen', await until(async () => (await ui(menuTree))[0]?.includes('Lim inn som ren tekst')) && (await ui(`(() => { const r = document.querySelector('.menu').getBoundingClientRect(), p = document.querySelector('#page').getBoundingClientRect(); return Math.abs(r.left - p.left - 30) < 3; })()`)));
await shot('sidemeny');
await pickItem('Klipp ut');
check('menyvalg virker i feltet på siden', await until(async () => (await page('felt.value')) === ''), await page('[felt.value, blurs]'));
await main((x) => x.act('nextroom'));
check('hurtigtasten bytter', (await main((x) => x.room())) === jobb);

// Inkognito
{
  const before = (await state()).active, room = await main((x) => x.room()), SECRET = 2 ** 32 - 1;
  await visit('https://andre.test/');
  const cookie = () => main((x) => { const s = x.state(), t = s.tabs.find((y) => y.id === s.active); return t.session.cookies.get({}).then((c) => c.map((y) => y.domain).join()); });
  await main((x) => x.act('secret'));
  check('inkognito åpnes i et eget område', (await main((x) => x.room())) === SECRET && await until(() => page('document.body.textContent.includes("Du er i inkognito")')));
  check('og vises tydelig', await until(async () => (await ui('document.querySelector("#rooms").textContent')) === 'Inkognito'));
  await shot('inkognito');
  await visit('https://www.avis.test/?hemmelig-besok');
  check('kapslene er skilt fra resten', /avis/.test(await cookie()) && await main((x) => { const s = x.state(); return s.tabs.find((y) => y.id === s.active).session.storagePath === null || !s.tabs.find((y) => y.id === s.active).session.isPersistent(); }), await cookie());
  await main((x) => { const s = x.state(), t = s.tabs.find((y) => y.id === s.active); x.passwords.put(x.room(), 'https://www.avis.test', 'a', 'hemmelig-passord'); t.wc.focus(); });
  await main((x) => x.act('history'));
  await main((x) => x.tick());
  const files = (d) => readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(path.join(d, f.name)) : f.isFile() ? [path.join(d, f.name)] : []));
  const found = () => files(data).filter((f) => { try { return readFileSync(f).includes('hemmelig-'); } catch { return false; } });
  check('ingenting derfra skrives til disken', !found().length, found());
  check('økten som lagres, nevner det ikke', !readFileSync(path.join(data, 'session.json'), 'utf8').includes(String(SECRET)));
  await main((_, __, e) => { e.app.emit('second-instance', {}, ['nattugle', '--', 'https://andre.test/?utenfra'], '/'); });
  check('lenker utenfra åpnes ikke i inkognito', await until(async () => (await main((x) => x.room())) === room));
  await main((x) => x.act('secret'));
  check('hurtigtasten går tilbake til det som er åpent', (await main((x) => x.room())) === SECRET && (await main((x) => x.state().tabs.filter((t) => t.room === x.room()).length)) >= 1);
  await main((x) => { for (const t of x.state().tabs.filter((y) => y.room === x.room())) x.close(t.id); });
  check('når siste fane lukkes, er området borte', (await main((x) => x.room())) === room && !(await main((x, s) => x.state().tabs.some((t) => t.room === s), SECRET)));
  await main((x) => x.act('secret'));
  check('neste gang er alt tomt', !(await cookie()) && !(await main((x) => x.op('visited_sites'))).length, await cookie());
  await main((x) => x.endSecret());
  await main((x, i) => x.activate(i), before);
}

// Nettsteder som ber nettleseren om passord
await main((x) => x.go('https://laas.test/'));
check('innloggingsvinduet vises', await until(() => ui('!document.querySelector("#auth").hidden')) && (await ui('document.querySelector("#authtext").textContent')).startsWith('laas.test ber'));
await shot('innlogging');
await ui('document.querySelector("#authuser").value = "ugle"; document.querySelector("#authpass").value = "feil"; document.querySelector("#auth form").requestSubmit()');
check('feil passord gir et nytt spørsmål', await until(() => ui('!document.querySelector("#auth").hidden && !document.querySelector("#authpass").value')));
await ui('document.querySelector("#authuser").value = "ugle"; document.querySelector("#authpass").value = "natt"; document.querySelector("#auth form").requestSubmit()');
check('riktig passord slipper inn', await until(async () => (await page('document.body.textContent')).includes('inne')) && (await ui('document.querySelector("#auth").hidden')));
await visit('https://andre.test/');
const quiet = page(`new Promise((r) => { const i = new Image(); i.onerror = () => r('stoppet'); i.src = 'https://laas2.test/'; })`);
check('et bilde fra et annet nettsted får ikke be om passord', (await quiet) === 'stoppet' && (await ui('document.querySelector("#auth").hidden')));
await main((x) => x.go('https://laas2.test/'));
await until(() => ui('!document.querySelector("#auth").hidden'));
await ui('document.querySelector("#authno").click()');
check('innlogging kan avbrytes', await until(() => ui('document.querySelector("#auth").hidden')));

// Filer på PC-en
const local = path.join(dir, 'en side.html');
writeFileSync(local, '<title>Lokal</title>lokal side');
await main((x, f) => x.go(f), local);
check('en HTML-fil på PC-en åpnes', await until(async () => (await url()).startsWith('file:///') && (await page('document.body.textContent')).includes('lokal side')), await url());
await main((_, f, e) => { e.app.emit('second-instance', {}, ['nattugle', '--', f, 'https://andre.test/?fra=program', '//tjener/mappe/x.html', '--ondt'], '/'); }, local);
// Lisensfilen til motoren ligger i programmappen, og skal ikke åpnes av noe utenfra.
await main((_, dir, e) => { for (const f of [dir + '/LICENSES.chromium.html', 'LICENSES.chromium.html']) e.app.emit('second-instance', {}, ['nattugle', '--', f], dir); }, path.dirname(require('electron')));
check('lenker og filer fra andre programmer åpnes', await until(async () => { const t = (await state()).tabs.map((x) => x.url); return t.filter((u) => u.startsWith('file:')).length === 2 && t.includes('https://andre.test/?fra=program') && !t.some((u) => u.includes('tjener')); }), (await state()).tabs.map((t) => t.url));

if (process.env.MEMORY) for (const m of await main((_, __, e) => e.app.getAppMetrics().map((p) => [p.type, p.name || '', Math.round(p.memory.workingSetSize / 1024)]))) console.log(...m, 'MB');

// Omstart
const before = (await state()).tabs.map((t) => t.url);
const gone = new Promise((r) => app.process().once('exit', r));
await main((x) => { setTimeout(() => x.state().win.close(), 50); });
await Promise.race([gone, sleep(6000)]);
app = await start();
check('samme område etter omstart', await until(async () => (await main((x) => x.room())) === jobb));
check('fanene er tilbake etter omstart', await until(async () => JSON.stringify((await state()).tabs.map((t) => t.url)) === JSON.stringify(before), 15000), [before, await state()]);
check('favoritten er tilbake etter omstart', (await fav()).length === 1 && (await fav())[0][2] === jobb, await fav());
check('bare den aktive fanen bruker minne', (await state()).tabs.filter((t) => t.awake).length === 1);
await main((x) => x.removeRoom(x.room()));
check('sletting av område fjerner alt', (await main((x) => x.room())) === 0 && (await until(() => main(async (x, id, e) => !(await e.session.fromPartition(`persist:rom-${id}`).cookies.get({})).length, jobb))) && (await main((x, id) => x.op('marks', { room: id }).length + x.state().tabs.filter((t) => t.room === id).length, jobb)) === 0);
await stop();

// Helt ny installasjon
app = await start(path.join(dir, 'ny'));
check('første start viser velkomsten', await until(async () => (await url()) === 'nattugle://app/welcome' && (await page('document.querySelector("h1").textContent')).startsWith('Takk'), 20000), await state());
check('faner på siden er standard', await ui('document.body.classList.contains("side")'));
await shot('forste-start');
await page('document.querySelector("#spraak button[value=en]").click()');
check('språket byttes fra velkomsten', await until(async () => (await page('document.querySelector("h1").textContent')).startsWith('Thanks') && (await main((x) => x.settings().rooms[0].name)) === 'Private'), await state());
await shot('forste-start-engelsk');
await page('document.querySelector("#spraak button[value=nb]").click()');
check('og tilbake igjen', await until(async () => (await page('document.querySelector("h1").textContent')).startsWith('Takk') && (await main((x) => x.settings().rooms[0].name)) === 'Privat'), await state());
await page('document.querySelector(".done").click()');
check('hopp over går til startsiden', await until(async () => (await url()) === 'nattugle://app/start'));
const ended = new Promise((ok) => app.process().once('exit', () => ok(true)));
await ui('setTimeout(()=>document.querySelector("#shut").click(),50),1');
check('lukkeknappen lukker nettleseren', await Promise.race([ended, sleep(6000)]));
app = await start(path.join(dir, 'ny'));
check('velkomsten vises bare én gang', await until(async () => (await url()) === 'nattugle://app/start') && (await state()).tabs.length === 1);
await stop();

// Etter en oppdatering
{
  const file = path.join(dir, 'ny', 'start.json'), before = (o) => writeFileSync(file, JSON.stringify({ running: false, version: '0.10.0', ...o }));
  const news = async () => (await state()).tabs.filter((t) => t.url.startsWith('nattugle://app/nytt'));
  const again = async () => { const gone = new Promise((r) => app.process().once('exit', r)); await main((x) => { setTimeout(() => x.state().win.close(), 50); }); await Promise.race([gone, sleep(6000)]); app = await start(path.join(dir, 'ny')); await until(async () => (await state()).tabs.length > 0); await sleep(700); };
  before(); app = await start(path.join(dir, 'ny'));
  const versions = () => page('[...document.querySelectorAll("section:not([hidden], .mailnews) h2")].map((x) => x.textContent.replace("Versjon ", "")).join()');
  const all = JSON.parse(readFileSync(path.resolve(import.meta.dirname, '../src/nytt.json'))).map((n) => n.v), since = (v) => all.slice(0, all.indexOf(v)).join();
  check('nytt vises etter en oppdatering, med alle versjonene siden sist', await until(async () => (await url()) === 'nattugle://app/nytt?fra=0.10.0' && (await versions()) === since('0.10.0')), [await url(), await versions()]);
  const html = (from) => main((x, u) => x.op('page', { url: u, dark: false }), 'nattugle://app/nytt?fra=' + from), listed = async (from) => [...(await html(from)).matchAll(/<h2>Versjon ([\d.]+)/g)].map((m) => m[1]).join();
  check('hopper noen over fem versjoner, vises alle fem', (await listed(all[5])) === all.slice(0, 5).join() && (await listed(all[1])) === all[0] && (await listed('0.0.0')) === all.join(), [await listed(all[5]), await listed(all[1])]);
  await shot('nytt');
  check('fanene fra sist er der fortsatt', (await state()).tabs.length === 2, await state());
  check('og de lastes ikke før nyhetene lukkes', (await state()).tabs.filter((t) => t.awake).length === 1, await state());
  await main((x) => x.close(x.state().active));
  check('da er siden fra sist tilbake', await until(async () => (await url()) === 'nattugle://app/start' && (await state()).tabs.length === 1), await state());
  await again();
  check('men bare én gang', !(await news()).length, await news());
  await main((x) => x.act('nytt'));
  const notes = JSON.parse(readFileSync(path.resolve(import.meta.dirname, '../src/nytt.json'))), newest = notes.slice(0, notes.findIndex((n) => !n.engine) + 1).map((n) => n.v).join();
  check('fra menyen viser siden bare den nyeste versjonen', await until(async () => (await url()) === 'nattugle://app/nytt' && (await versions()) === newest), await versions());
  await sleep(300); await shot('nytt-meny');
  await page('eldre.click()');
  check('og en knapp viser de eldre', (await versions()) === all.join() && await page('!document.getElementById("eldre")'), await versions());
  await main((x) => x.open('nattugle://app/nytt?fra=0.0.0', {}));
  check('nyheter som endrer utseendet, har bilde', await until(() => page('for(const i of document.images)i.loading="eager";document.images.length>=5&&[...document.images].every((i)=>i.complete&&i.naturalWidth>400)')), await page('[...document.images].map((i)=>i.src+" "+i.naturalWidth)'));
  await page('document.querySelector("#vis").click()');
  check('den kan slås av', await until(() => main((x) => x.settings().news === false)));
  const icons = async () => (await state()).tabs.filter((t) => /ikon|stort/.test(t.url)).map((t) => [t.awake, t.icon.slice(0, 18), t.icon.length < 40e3].join());
  await main((x) => { x.open('https://ikon.test/', { background: true }); x.open('https://stort.test/', { background: true }); });
  const had = ['data:image/svg+xml', 'data:image/png;bas'];
  check('faner får ikonet til nettstedet, og store krympes', await until(async () => (await icons()).join(' ') === had.map((i) => `true,${i},true`).join(' ')), await icons());
  await main((x) => { x.open('nattugle://app/start'); });
  await again();
  check('faner i dvale har ikonet også etter omstart', (await icons()).join(' ') === had.map((i) => `false,${i},true`).join(' '), await icons());
  await main((x) => { for (const t of x.state().tabs.filter((t) => /ikon|stort/.test(t.url))) x.close(t.id); });
  await stop(); before(); app = await start(path.join(dir, 'ny')); await until(async () => (await state()).tabs.length > 0); await sleep(700);
  check('og vises da ikke', !(await news()).length, await news());
  await stop(); rmSync(file); writeFileSync(path.join(dir, 'ny', 'settings.json'), JSON.stringify({ welcomed: true, restore: false })); app = await start(path.join(dir, 'ny'));
  check('fra en versjon som ikke skrev ned hvem den var: alt vises', await until(async () => (await url()) === 'nattugle://app/nytt?fra=0.0.0&epost' && (await versions()) === all.join()), await url());
  check('startsiden venter bak, også når faner ikke huskes', await main((x) => { const t = x.state().tabs, ok = t.length === 2 && !!t[0].label; x.close(x.state().active); return ok; }) && await until(async () => (await url()) === 'nattugle://app/start'), await state());
  await stop();
}
web.close(); tls.close();
console.log(bad ? `${bad} feil` : 'Alt bestått');
process.exit(bad ? 1 : 0);
