// Store filer i flere deler: farten, at filen blir riktig, og at Nattugle gir seg når tjeneren sier nei. Kjør: node tests/nedlasting.mjs
import { createSecureServer } from 'node:http2';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { launch } from './styr.mjs';
import { screenshot } from './skjermbilde.mjs';

const dir = mkdtempSync(path.join(tmpdir(), 'nattugle-')), shots = process.env.SHOTS && path.resolve(process.env.SHOTS);
let bad = 0;
const check = (name, ok, extra = '') => { console.log(ok ? 'ok  ' : 'FEIL', name, ok ? '' : JSON.stringify(extra)); if (!ok) bad++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, ms = 6000) { const end = Date.now() + ms; for (;;) { let v; try { v = await f(); } catch {} if (v || Date.now() > end) return v; await sleep(50); } }

// ---- nettserveren: hver tilkobling får 2 MB i sekundet ----

const FILE = randomBytes(24e6), RATE = 2e6;
const sum = (b) => createHash('sha256').update(b).digest('hex'), right = sum(FILE);
const hosts = {}; // vert → { open, most, asked, refused, sockets, headers }
const of = (h) => (hosts[h] ??= { open: 0, most: 0, asked: 0, refused: 0, sockets: new Set(), headers: [], links: new Set() });
const RULES = {
  'en.test': { most: 1 }, 'to.test': { most: 2 }, 'uten.test': { ranges: false }, 'endret.test': { etag: () => `"${randomBytes(4).toString('hex')}"` },
  'engang.test': { once: true }, 'liten.test': { size: 3e6 }, 'h2.test': { h2: true }, 'svak.test': { etag: () => 'W/"x"' },
};
function serve(q, r) {
  const host = q.headers.host || q.authority || q.headers[':authority'], h = of(host), rule = RULES[host] || {};
  if (q.url === '/') return r.writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'hemmelig=42; Secure; Path=/' }).end('<form method=post action=/fil.bin><button id=s>send</button></form><a id=a href=/fil.bin>fil</a>');
  if (!q.url.startsWith('/fil')) return r.writeHead(404).end();
  h.asked++;
  if (h.open >= (rule.most ?? 99) || h.down || (rule.once && h.asked > 1)) { h.refused++; return r.writeHead(rule.once ? 403 : 429).end(); }
  h.open++;
  h.most = Math.max(h.most, h.open);
  h.sockets.add(q.socket.remotePort);
  h.headers.push({ ...q.headers, method: q.method });
  h.links.add(r);
  const file = FILE.subarray(0, rule.size), range = rule.ranges !== false && /^bytes=(\d+)-(\d+)$/.exec(q.headers.range || '');
  const [from, to] = range ? [+range[1], +range[2] + 1] : [0, file.length];
  r.writeHead(range ? 206 : 200, {
    'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="${host}${path.extname(q.url)}"`, 'content-length': to - from, etag: rule.etag?.() ?? '"fast"',
    ...(rule.ranges !== false && { 'accept-ranges': 'bytes' }), ...(range && { 'content-range': `bytes ${from}-${to - 1}/${file.length}` }),
  });
  let at = from;
  const began = Date.now(), tick = setInterval(() => {
    const next = Math.min(to, from + Math.floor((Date.now() - began) / 1000 * RATE));
    if (next > at && !r.writableNeedDrain) { r.write(file.subarray(at, next)); at = next; }
    if (at === to) { clearInterval(tick); r.end(); }
  }, 25);
  r.on('close', () => { clearInterval(tick); h.open--; h.links.delete(r); });
}
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${dir}/k.pem`, '-out', `${dir}/c.pem`, '-days', '2', '-subj', '/CN=nattugle-test'], { stdio: 'ignore' });
const pin = createHash('sha256').update(execFileSync('openssl', ['pkey', '-pubout', '-outform', 'DER', '-in', `${dir}/k.pem`])).digest('base64');
const keys = { key: readFileSync(`${dir}/k.pem`), cert: readFileSync(`${dir}/c.pem`) };
const web = createSecureServer({ ...keys, allowHTTP1: true, ALPNCallback: ({ servername, protocols }) => (RULES[servername]?.h2 && protocols.includes('h2') ? 'h2' : 'http/1.1') }, serve).listen(0, '127.0.0.1');
web.on('sessionError', () => {});
await sleep(100);

// ---- nettleseren ----

const data = path.join(dir, 'data'), downloads = path.join(dir, 'ned');
for (const d of [data, downloads]) mkdirSync(d);
writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ welcomed: true, news: false }));
const { main, gone, kill } = launch(['--no-proxy-server', `--host-resolver-rules=MAP *:443 127.0.0.1:${web.address().port}`, `--ignore-certificate-errors-spki-list=${pin}`], { NATTUGLE_DATA: data, LOCALAPPDATA: dir, APPDATA: dir });
const files = () => readdirSync(downloads);
const url = () => main((n) => { const s = n.state(); return s.tabs.find((t) => t.id === s.active)?.url; });
const page = (code) => main((n, c) => { const s = n.state(); return s.tabs.find((t) => t.id === s.active).wc.executeJavaScript(c, true); }, code);
await until(async () => (await url()) === 'nattugle://app/start', 20000);
await main((n, d, e) => { e.app.setPath('downloads', d); n.answer = () => true; }, downloads);
const visit = async (u) => { await main((n, x) => n.go(x), u); await until(async () => (await url()) === u && (await page('document.readyState')) === 'complete'); };
/** Hver nedlasting får sin egen fane, så flere kan prøves samtidig. */
const get = async (host, ext = 'bin') => { const at = Date.now(); await visit(`https://${host}/`); await page(`location.href='/fil.${ext}'`); await until(() => hosts[host]?.asked); await main((n) => n.act('newtab')); return at; };
const row = (host) => list().then((l) => l.find((x) => x.name.startsWith(host)));
const list = async () => { await main((n) => n.act('downloads')); await until(async () => (await url()) === 'nattugle://app/downloads'); return page('[...document.querySelectorAll(".row")].map((r)=>({name:r.querySelector("b").textContent,text:r.querySelector("small").textContent,buttons:[...r.querySelectorAll("button")].map((b)=>b.textContent)}))'); };
const press = async (host, text) => {
  await list();
  const hit = await until(() => page(`(()=>{const b=[...([...document.querySelectorAll(".row")].find((r)=>r.querySelector("b").textContent.startsWith("${host}"))?.querySelectorAll("button")??[])].find((b)=>b.textContent==="${text}");b?.click();return !!b})()`));
  if (!hit) check(`knappen «${text}» finnes for ${host}`, false, await row(host));
};
const whole = (host, ext = 'bin') => { const f = path.join(downloads, `${host}.${ext}`); return files().includes(`${host}.${ext}`) && sum(readFileSync(f)) === sum(FILE.subarray(0, RULES[host]?.size)); };
const finished = (host, ext, ms = 30000) => until(async () => /^Ferdig/.test((await row(host))?.text) && whole(host, ext), ms);

// Farten, målt alene
let at = await get('rask.test');
await until(() => hosts['rask.test'].open >= 5);
await sleep(1300);
let during = {};
await until(async () => (during = (await row('rask.test')) ?? {}).text); // radene tegnes litt etter at siden er åpnet
if (process.platform === 'win32') check('Windows fyller ikke filen med nuller først', !/NOT set/i.test(execFileSync('fsutil', ['sparse', 'queryflag', path.join(downloads, files().find((f) => f.endsWith('.nattugle')))], { encoding: 'utf8' })));
if (shots) screenshot(path.join(shots, 'nedlasting-i-deler.png'));
check('stor fil hentes i flere deler og blir riktig', await finished('rask.test'), [hosts['rask.test'], await list()]);
const split = Date.now() - at;
check('siden viser fart, tid igjen og antall deler', /MB\/s · \d+ sek igjen · \d+ deler/.test(during.text) && during.buttons?.join() === 'Pause,Avbryt', during);
check('aldri mer enn ti samtidig', hosts['rask.test'].most <= 11 && hosts['rask.test'].most >= 5, hosts['rask.test'].most); // den første avsluttes når delene er i gang
check('delene sendes med samme kapsel og navn som siden', hosts['rask.test'].headers.length > 4 && hosts['rask.test'].headers.every((h) => h.cookie === 'hemmelig=42' && h['user-agent'] === hosts['rask.test'].headers[0]['user-agent'] && h.referer === hosts['rask.test'].headers[0].referer), hosts['rask.test'].headers.slice(0, 2));

// Alt annet samtidig
await main((n) => n.op('set', { key: 'split_downloads', value: false }));
at = await get('av.test');
await sleep(1500);
await main((n) => n.op('set', { key: 'split_downloads', value: true }));
let plain = 0;
const off = until(() => whole('av.test'), 40000).then((ok) => { plain = Date.now() - at; return ok; });
for (const h of ['en.test', 'to.test', 'uten.test', 'endret.test', 'engang.test', 'liten.test', 'h2.test', 'svak.test']) await get(h);
await get('program.test', 'exe');
await visit('https://post.test/');
await page('document.querySelector("#s").click()');
check('avslått: én tilkobling', (await off) && hosts['av.test'].asked === 1, hosts['av.test']);
console.log(`     24 MB med 2 MB/s for hver tilkobling: ${(plain / 1000).toFixed(1)} s vanlig, ${(split / 1000).toFixed(1)} s i deler`);
check('deler er minst dobbelt så raskt her', split * 2 < plain, [split, plain]);
check('bare én tilkobling tillatt: vanlig nedlasting, ett forsøk', (await finished('en.test')) && hosts['en.test'].refused === 1, hosts['en.test']);
check('to tilkoblinger tillatt: bruker to, og maser ikke', (await finished('to.test')) && hosts['to.test'].most === 2 && hosts['to.test'].refused <= 3, hosts['to.test']);
check('tjener uten støtte for deler', (await finished('uten.test')) && hosts['uten.test'].asked === 2, hosts['uten.test']);
check('filen er en annen i neste svar: blandes ikke', (await finished('endret.test')) && hosts['endret.test'].asked === 2, hosts['endret.test']);
check('lenke som bare virker én gang', await finished('engang.test'), hosts['engang.test']);
check('liten fil deles ikke', (await finished('liten.test')) && hosts['liten.test'].asked === 1, hosts['liten.test']);
check('HTTP/2: delene får hver sin tilkobling', (await finished('h2.test')) && hosts['h2.test'].headers[0][':path'] && hosts['h2.test'].sockets.size >= 4, [...hosts['h2.test'].sockets]);
check('svakt filmerke', await finished('svak.test'), hosts['svak.test']);
check('programfil deles etter et ja', (await finished('program.test', 'exe')) && hosts['program.test'].asked > 3, hosts['program.test']);
check('svar på et skjema hentes bare én gang', (await finished('post.test')) && hosts['post.test'].asked === 1, hosts['post.test']);

// Pause, brudd og avbrudd
await get('pause.test');
await get('vanlig-pause.test'); // pause før den er delt
await press('vanlig-pause.test', 'Pause');
await until(() => hosts['pause.test'].open >= 4);
await press('pause.test', 'Pause');
const quiet = await until(() => !hosts['pause.test'].open);
const p1 = await row('pause.test');
await sleep(1200);
const p2 = await row('pause.test');
check('pause stopper alle delene', quiet && /^På pause/.test(p1.text) && p1.text === p2.text && p1.buttons.join() === 'Fortsett,Avbryt', [p1, p2]);
if (shots) screenshot(path.join(shots, 'nedlasting-pause.png'));
for (let i = 0; i < 6; i++) await press('pause.test', i % 2 ? 'Pause' : 'Fortsett'); // fort frem og tilbake
await press('pause.test', 'Fortsett');
await press('vanlig-pause.test', 'Fortsett');
await get('brudd.test');
await get('avbryt.test');
await until(() => hosts['brudd.test'].open >= 3 && hosts['avbryt.test'].open >= 3);
hosts['brudd.test'].down = true;
for (const r of hosts['brudd.test'].links) r.stream ? r.stream.destroy() : r.socket.destroy();
await press('avbryt.test', 'Avbryt');
await sleep(1500);
hosts['brudd.test'].down = false;
check('fortsetter der den slapp', await finished('pause.test'), hosts['pause.test']);
check('vanlig nedlasting kan også settes på pause', await finished('vanlig-pause.test'), await row('vanlig-pause.test'));
check('mister alt og henter seg inn igjen', await finished('brudd.test'), [hosts['brudd.test'], await row('brudd.test')]);
check('avbrutt nedlasting etterlater ingenting', (await until(() => !hosts['avbryt.test'].open)) && (await until(() => !files().some((f) => f.includes('avbryt') || f.endsWith('.nattugle')))), files());

// Lukking midt i, når alt skal slettes. Ellers fortsetter den, se nedlasting-omstart.mjs.
await main((n) => n.op('set', { key: 'clear_on_exit', value: true }));
await get('lukk.test');
await until(() => files().some((f) => f.startsWith('lukk') && f.endsWith('.nattugle')));
await main((n) => { setTimeout(() => n.state().win.close(), 50); });
check('lukking sletter den halve filen', (await Promise.race([gone, sleep(15000)])) && !files().some((f) => f.includes('lukk')), files());

kill();
console.log(bad ? `${bad} feil` : 'Alt i orden');
process.exit(bad ? 1 : 0);
