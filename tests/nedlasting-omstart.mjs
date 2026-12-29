// Nedlastinger som fortsetter etter at Nattugle er lukket, har krasjet eller lenken er utløpt. Kjør: node tests/nedlasting-omstart.mjs
import { createServer } from 'node:https';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { launch } from './styr.mjs';

const dir = mkdtempSync(path.join(tmpdir(), 'nattugle-'));
let bad = 0;
const check = (name, ok, extra = '') => { console.log(ok ? 'ok  ' : 'FEIL', name, ok ? '' : JSON.stringify(extra)); if (!ok) bad++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, ms = 8000) { const end = Date.now() + ms; for (;;) { let v; try { v = await f(); } catch {} if (v || Date.now() > end) return v; await sleep(50); } }

// Hver tilkobling får 1 MB i sekundet. Lenken til utlopt.test virker bare med den siste nøkkelen siden ga.
const FILE = randomBytes(40e6), OTHER = randomBytes(40e6), RATE = 1e6;
const sum = (b) => createHash('sha256').update(b).digest('hex'), right = sum(FILE);
const hosts = {}, of = (h) => (hosts[h] ??= { open: 0, sent: 0, starts: [], key: 1, cookies: [] });
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${dir}/k.pem`, '-out', `${dir}/c.pem`, '-days', '2', '-subj', '/CN=nattugle-test'], { stdio: 'ignore' });
const pin = createHash('sha256').update(execFileSync('openssl', ['pkey', '-pubout', '-outform', 'DER', '-in', `${dir}/k.pem`])).digest('base64');
const web = createServer({ key: readFileSync(`${dir}/k.pem`), cert: readFileSync(`${dir}/c.pem`) }, (q, r) => {
  const host = q.headers.host, h = of(host), u = new URL(q.url, 'https://' + host);
  if (u.pathname === '/') return r.writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'hemmelig=42; Secure; Path=/; Max-Age=9999' }).end('side');
  if (u.pathname !== '/fil') return r.writeHead(404).end();
  if (host === 'en.test' && h.open) return r.writeHead(429).end();
  if (host.startsWith('utlopt') && +u.searchParams.get('n') !== h.key) return r.writeHead(403).end();
  const file = host === 'byttet.test' && h.key > 1 ? OTHER : FILE, etag = `"${host}${file === OTHER ? 2 : 1}"`, m = (q.headers['if-range'] ?? etag) === etag && /^bytes=(\d+)-(\d*)$/.exec(q.headers.range || ''), from = m ? +m[1] : 0, to = m?.[2] ? +m[2] + 1 : file.length;
  h.open++;
  h.starts.push(from);
  h.cookies.push(q.headers.cookie);
  r.writeHead(m ? 206 : 200, { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="${host}.bin"`, 'content-length': to - from, 'accept-ranges': 'bytes', 'last-modified': 'Mon, 28 Dec 2026 10:00:00 GMT', etag, ...(m && { 'content-range': `bytes ${from}-${to - 1}/${file.length}` }) });
  let at = from;
  const began = Date.now(), tick = setInterval(() => {
    const next = Math.min(to, from + Math.floor((Date.now() - began) / 1000 * RATE * (h.speed || 1)));
    if (next > at && !r.writableNeedDrain) { r.write(file.subarray(at, next)); h.sent += next - at; at = next; }
    if (at === to) { clearInterval(tick); r.end(); }
  }, 25);
  r.on('close', () => { clearInterval(tick); h.open--; });
}).listen(0, '127.0.0.1');
await sleep(100);

const data = path.join(dir, 'data'), downloads = path.join(dir, 'ned'), memory = path.join(data, 'nedlastinger.json');
for (const d of [data, downloads]) mkdirSync(d);
// Nettstedene huskes, så kapslene er der også etter omstart.
writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ welcomed: true, news: false, forget_sites: false }));
let main, gone, kill;
const url = () => main((n) => { const s = n.state(); return s.tabs.find((t) => t.id === s.active)?.url; });
const page = (code) => main((n, c) => { const s = n.state(); return s.tabs.find((t) => t.id === s.active).wc.executeJavaScript(c, true); }, code);
async function start() {
  ({ main, gone, kill } = launch(['--no-proxy-server', `--host-resolver-rules=MAP *:443 127.0.0.1:${web.address().port}`, `--ignore-certificate-errors-spki-list=${pin}`], { NATTUGLE_DATA: data, LOCALAPPDATA: dir, APPDATA: dir }));
  await until(async () => (await url()) && (await page('document.readyState')) === 'complete', 20000);
  await main((n, d, e) => { e.app.setPath('downloads', d); globalThis.asked = []; n.answer = (o) => { globalThis.asked.push(o.title); return true; }; }, downloads);
}
const files = () => readdirSync(downloads);
const get = async (host, query = '') => {
  await main((n) => n.act('newtab'));
  const before = hosts[host]?.starts.length ?? 0;
  await main((n, x) => n.go(x), `https://${host}/`);
  await until(async () => (await url()) === `https://${host}/` && (await page('document.readyState')) === 'complete');
  await page(`location.href='/fil${query}'`);
  await until(() => hosts[host].starts.length > before);
};
const list = async () => { await main((n) => n.act('downloads')); await until(async () => (await url()) === 'nattugle://app/downloads'); await sleep(150); return page('[...document.querySelectorAll(".row")].map((r)=>({name:r.querySelector("b").textContent,text:r.querySelector("small").textContent,buttons:[...r.querySelectorAll("button")].map((b)=>b.textContent)}))'); };
const row = async (host) => (await list()).find((x) => x.name.startsWith(host));
const press = async (host, text) => { await list(); return until(() => page(`(()=>{const b=[...[...document.querySelectorAll(".row")].find((r)=>r.querySelector("b").textContent.startsWith("${host}")).querySelectorAll("button")].find((b)=>b.textContent==="${text}");b?.click();return !!b})()`)); };
const whole = (name, want = right) => files().includes(name) && sum(readFileSync(path.join(downloads, name))) === want;
const done = (host, ms = 45000) => until(() => whole(`${host}.bin`), ms);

for (const h of ['deler.test', 'pause.test', 'byttet.test', 'utlopt.test']) of(h).speed = 0.1; // ingen skal bli ferdig før Nattugle lukkes, heller ikke på en treg maskin
await start();
for (const h of ['deler.test', 'en.test', 'pause.test', 'byttet.test', 'utlopt.test']) await get(h, h === 'utlopt.test' ? '?n=1' : '');
await until(() => ['deler.test', 'pause.test', 'byttet.test', 'utlopt.test'].every((h) => hosts[h].open >= 6), 15000);
check('opptil ti deler', await until(() => hosts['deler.test'].open >= 9), hosts['deler.test'].open);
await press('pause.test', 'Pause');
await sleep(1500);
const before = Object.fromEntries(Object.entries(hosts).map(([k, h]) => [k, h.sent]));
await main((n) => { setTimeout(() => n.state().win.close(), 50); });
check('lukker uten å spørre når alt kan fortsette', await Promise.race([gone, sleep(12000)]));
const saved = existsSync(memory) ? JSON.parse(readFileSync(memory, 'utf8')) : [];
check('fem nedlastinger huskes, uten kapsler', saved.length === 5 && !readFileSync(memory, 'utf8').includes('hemmelig'), saved.map((x) => x.name));
check('bare de halve filene ligger igjen', files().length === 5 && files().every((f) => f.endsWith('.nattugle')), files());

for (const h of Object.values(hosts)) { h.starts = []; h.cookies = []; h.sent = 0; h.speed = 1; }
hosts['utlopt.test'].key = 2;
hosts['byttet.test'].speed = 0.02; // skal ikke rekke å bli ferdig
hosts['pause.test'].speed = 0.1;
await start();
check('fortsetter av seg selv, også med flere deler', (await until(() => hosts['deler.test'].open >= 6)) && !hosts['deler.test'].starts.includes(0), hosts['deler.test'].starts);
check('kapselen er med når den fortsetter', hosts['deler.test'].cookies.every((c) => c === 'hemmelig=42'), hosts['deler.test'].cookies.slice(0, 2));
check('den som sto på pause, står fortsatt på pause', /^På pause/.test((await row('pause.test')).text) && !hosts['pause.test'].starts.length, await row('pause.test'));

// Lenken er utløpt: en ny fra nettstedet tar over
check('utløpt lenke: sier fra og beholder filen', await until(async () => /^Lenken er utløpt/.test((await row('utlopt.test')).text), 15000), await row('utlopt.test'));
await get('utlopt.test', '?n=2');
check('ny lenke til samme fil fortsetter der den slapp', (await done('utlopt.test')) && (await list()).filter((x) => x.name.startsWith('utlopt')).length === 1 && hosts['utlopt.test'].sent < 40e6 - before['utlopt.test'] * 0.5, [hosts['utlopt.test'].sent, before['utlopt.test'], files()]);
check('en tilkobling om gangen: fortsetter også', (await until(() => hosts['en.test'].starts.length)) && hosts['en.test'].starts[0] > 1e6 && !hosts['en.test'].starts.includes(0), hosts['en.test'].starts);
check('hentet ferdig og riktig etter omstart', await done('deler.test'), files());
check('henter bare det som manglet', hosts['deler.test'].sent < 40e6 - before['deler.test'] * 0.7, [hosts['deler.test'].sent, before['deler.test']]);

// En annen fil med samme navn og størrelse blandes ikke inn
await press('byttet.test', 'Pause');
await until(() => !hosts['byttet.test'].open);
Object.assign(hosts['byttet.test'], { key: 2, speed: 20 });
await get('byttet.test');
check('en annen fil med samme navn og størrelse lastes ned for seg', await until(() => whole('byttet.test (1).bin', sum(OTHER)), 20000), files());

// Krasj
const kept = () => JSON.parse(readFileSync(memory, 'utf8')).find((x) => x.name === 'pause.test.bin').left, missing = (left) => left.reduce((n, [a, b]) => n + b - a, 0), first = missing(kept());
await press('pause.test', 'Fortsett');
await until(() => hosts['pause.test'].open >= 6);
check('plassene lagres underveis', await until(() => missing(kept()) < first - 1e6, 30000), [first, missing(kept())]);
check('ikke ferdig før krasjet', !files().includes('pause.test.bin'));
kill();
await gone;
Object.assign(hosts['pause.test'], { starts: [], speed: 5 });
const left = kept();
await start();
check('fortsetter etter en krasj', (await done('pause.test')) && left.slice(0, 10).every(([a]) => hosts['pause.test'].starts.includes(a)) && !hosts['pause.test'].starts.some((a) => !left.some(([b, c]) => a >= b && a < c)), [left, hosts['pause.test'].starts, files()]);

// Avbryt fjerner alt, og ingenting kommer tilbake
await press('byttet.test', 'Avbryt');
for (const h of ['en.test']) await press(h, 'Avbryt').catch(() => {});
check('avbrutt nedlasting huskes ikke', (await until(() => !files().some((f) => f.endsWith('.nattugle')))) && (await until(() => readFileSync(memory, 'utf8') === '[]')), [files(), readFileSync(memory, 'utf8').slice(0, 300)]);

kill();
console.log(bad ? `${bad} feil` : 'Alt i orden');
process.exit(bad ? 1 : 0);
