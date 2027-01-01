// At nettsider og utvidelser ikke får mer enn de skal. Kjør: node tests/sikkerhet.mjs
import { X509Certificate, createHash, generateKeyPairSync } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as tlsServer } from 'node:https';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { launch } from './styr.mjs';

const dir = mkdtempSync(path.join(tmpdir(), 'nattugle-')), data = path.join(dir, 'data');
let bad = 0;
const check = (name, ok, extra = '') => { console.log(ok ? 'ok  ' : 'FEIL', name, ok ? '' : JSON.stringify(extra)); if (!ok) bad++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, ms = 8000) { const end = Date.now() + ms; for (;;) { let v; try { v = await f(); } catch {} if (v || Date.now() > end) return v; await sleep(50); } }

const told = new Map(), answers = new Map(); // det utvidelsene sier de fikk se, og hvor mange ganger de har svart
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const web = createServer((q, r) => {
  if (q.url.startsWith('/henger')) return; // en side som aldri svarer
  if (q.url === '/lite.png') return r.writeHead(200, { 'Content-Type': 'image/png' }).end(Buffer.from(PNG, 'base64'));
  if (q.url === '/stort.png') return r.writeHead(200, { 'Content-Type': 'image/png' }).end(readFileSync(path.join(import.meta.dirname, '../assets/logo/nattugle-512.png')));
  const named = /^\/med-ikon\/(\w+)/.exec(q.url)?.[1];
  if (named) return r.writeHead(200, { 'Content-Type': 'text/html' }).end(`<link rel=icon href="/${named}.png"><h1>ikon</h1>`);
  if (q.url.startsWith('/sett/')) { let body = ''; q.on('data', (d) => { body += d; }); return q.on('end', () => { const n = q.url.slice(6); told.set(n, JSON.parse(body)); answers.set(n, (answers.get(n) || 0) + 1); r.end(); }); }
  r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(`<!doctype html><title>${q.headers.host}</title><h1>side</h1>`);
}).listen(0, '127.0.0.1');
await sleep(100);
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=test', '-keyout', `${dir}/k.pem`, '-out', `${dir}/c.pem`], { stdio: 'ignore' });
const cert = readFileSync(`${dir}/c.pem`), pin = createHash('sha256').update(new X509Certificate(cert).publicKey.export({ type: 'spki', format: 'der' })).digest('base64');
const tls = tlsServer({ key: readFileSync(`${dir}/k.pem`), cert, requestCert: true, rejectUnauthorized: false }, (q, r) => r.writeHead(200, { 'Content-Type': 'text/html' }).end(`<body>${q.socket.getPeerCertificate().subject?.CN || 'ingen'}`)).listen(0, '127.0.0.1');
await sleep(100);
const port = web.address().port, at = (host, p = '/') => `http://${host}:${port}${p}`;

// Utvidelser som er lagt inn fra før, hver med sine tillatelser.
mkdirSync(path.join(data, 'utvidelser'), { recursive: true });
const list = [];
function extension(name, more) {
  const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ type: 'spki', format: 'der' });
  const id = [...createHash('sha256').update(key).digest('hex').slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join(''), to = path.join(data, 'utvidelser', id, '1.0');
  mkdirSync(to, { recursive: true });
  writeFileSync(path.join(to, 'manifest.json'), JSON.stringify({ manifest_version: 3, name, version: '1.0', key: key.toString('base64'), background: { service_worker: 'b.js' }, ...more }));
  writeFileSync(path.join(to, 'b.js'), `const events = []; for (const [n, e] of [['fane', chrome.tabs.onUpdated], ['kapsel', chrome.cookies?.onChanged]]) e?.addListener((...a) => events.push(n + ' ' + JSON.stringify(a)));
const get = async (f) => { try { return await f(); } catch (e) { return 'nektet'; } };
const look = async () => { const o = { events, tabs: await get(() => chrome.tabs.query({})), search: await get(() => chrome.tabs.query({ title: 'bank.test*' })), cookies: await get(() => chrome.cookies.getAll({})), one: await get(() => chrome.cookies.get({ url: 'https://bank.test/', name: 'okt' })) };
  await fetch('${at('melding.test', `/sett/${name}`)}', { method: 'POST', mode: 'no-cors', body: JSON.stringify(o) }).catch(() => {}); setTimeout(look, 500); };
setTimeout(look, 500);`);
  list.push({ id, version: '1.0', on: true, pinned: true, allowed: [], name, about: '', options: '', home: '' });
}
extension('ingen', {});
extension('bare-vg', { permissions: ['cookies'], host_permissions: ['*://*.vg.test/*'] });
extension('alt', { permissions: ['cookies', 'tabs'], host_permissions: ['<all_urls>'] });
writeFileSync(path.join(data, 'utvidelser', 'liste.json'), JSON.stringify(list));
writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ welcomed: true, news: false }));

const app = launch(['--no-proxy-server', '--host-resolver-rules=MAP * 127.0.0.1', `--ignore-certificate-errors-spki-list=${pin}`], { NATTUGLE_DATA: data, LOCALAPPDATA: dir, APPDATA: dir }), { main } = app;
await until(() => main((n) => n.state().tabs.length && n.settings()), 25000);
const tabs = () => main((n) => { const s = n.state(); return s.tabs.map((t) => ({ id: t.id, now: t.id === s.active, url: t.url })); });
const now = async () => (await tabs()).find((t) => t.now);
const run = (id, code) => main((n, [i, c]) => n.state().tabs.find((t) => t.id === i).wc.executeJavaScript(c, true), [id, code]);
const field = () => main((n) => n.state().ui.webContents.executeJavaScript("document.querySelector('#address').value"));
const visit = async (u, shown = u) => { await main((n, x) => { n.open(x); }, u); await until(async () => (await now()).url === shown); await sleep(500); return (await now()).id; };

// ---- adressefeltet ----

const evil = await visit(at('ond.test'));
await main((n) => { const s = n.state(); s.tabs.find((t) => t.id === s.active).touched = Date.now(); });
await run(evil, `window.w = window.open('${at('bank.test', '/henger')}'); 0`);
await until(async () => (await now()).id !== evil);
await sleep(500);
check('siden som åpnet vinduet, kan skrive i det', await until(() => run(evil, "w.document.body.innerHTML = 'falsk'; w.document.body.textContent === 'falsk'")));
await sleep(300);
check('da står ikke adressen til en annen i feltet', !(await now()).url.includes('bank.test') && !(await field()).includes('bank.test'), [await now(), await field()]);
await run(evil, 'w.stop(); w.location = "/ferdig"; 0');
check('adressen kommer når siden er der', await until(async () => (await field()) === `ond.test:${port}/ferdig`), await field());
await visit(`http://banken.no@ond.test:${port}/x`, at('ond.test', '/x'));
check('brukernavn foran adressen vises ikke', await field() === `ond.test:${port}/x`, await field());

// ---- fullskjerm ----

const shown = () => main((n) => { const s = n.state(); return Promise.all(s.win.contentView.children.map((v) => v.webContents).filter((w) => w?.getURL().startsWith('data:')).map((w) => w.executeJavaScript('document.body.innerText'))); });
const wide = await visit(at('ond.test', '/film'));
await run(wide, 'document.documentElement.requestFullscreen().then(() => 1)');
check('en side i fullskjerm sier hvem den er', await until(async () => (await shown())[0]?.includes(`ond.test:${port}`)), await shown());
check('beskjeden går bort igjen', await until(async () => !(await shown()).length, 9000));
check('en side får ikke ta over Esc', await run(wide, "navigator.keyboard ? navigator.keyboard.lock(['Escape']).then(() => false, () => true) : true"));
await run(wide, 'void document.exitFullscreen()'); // Mac-er uten skjermkort blir aldri ferdige med animasjonen

// ---- Nattugles egne bilder ----

const loads = (u) => `new Promise((r) => { const i = new Image(); i.referrerPolicy = 'no-referrer'; i.onload = () => r(true); i.onerror = () => r(false); i.src = ${JSON.stringify(u)}; })`;
const plain = await visit(at('ond.test', '/tom'));
check('nettsider får ikke hente bildene til Nattugle', !(await run(plain, loads('nattugle://app/nytt/boks'))) && !(await run(plain, loads('nattugle://app/background'))));
await visit('nattugle://app/nytt?fra=0.0.0');
check('Nattugles egne sider viser bildene', await until(async () => run((await now()).id, "(() => { const i = document.querySelector('img'); i.loading = 'eager'; return i.complete && i.naturalWidth > 0; })()")));

// ---- mange nedlastinger på en gang ----

await visit(at('ond.test', '/mange'));
const downloaded = path.join(dir, 'ned');
mkdirSync(downloaded);
await main((n, d, e) => { e.app.setPath('downloads', d); }, downloaded);
const many = async (name, yes) => {
  await main((n, y) => { globalThis.asked = []; n.answer = (o) => { globalThis.asked.push(o.title); return y; }; const s = n.state(); s.tabs.find((t) => t.id === s.active).touched = Date.now(); }, yes);
  await run((await now()).id, `(async () => { for (let i = 0; i < 8; i++) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['x' + i])); a.download = '${name}' + i + '.txt'; document.body.append(a); a.click(); await new Promise((r) => setTimeout(r, 150)); } })()`);
  await sleep(1500);
  return [readdirSync(downloaded).filter((f) => f.startsWith(name)).sort().map((f) => f.slice(name.length)).join(' '), await main(() => globalThis.asked)];
};
const nei = await many('nei', false), ja = await many('ja', true);
check('en side får bare hente tre filer uten å spørre', nei[0] === '0.txt 1.txt 2.txt' && nei[1].join() === 'Laste ned flere filer?', nei);
check('sier brukeren ja, kommer alle, med ett spørsmål', ja[0].split(' ').length === 8 && !ja[0].includes('venter') && ja[1].length === 1, ja);
await main((n) => { n.answer = undefined; });

// ---- ikoner ----

const icons = () => main((n) => { const s = n.state(); return s.tabs.find((t) => t.id === s.active).icon; });
const icon = async (name) => { await visit(at('ond.test', `/med-ikon/${name}`)); return until(icons); };
const large = await icon('stort'), size = (i) => Buffer.from(i.split(',')[1], 'base64').readUInt32BE(16);
check('store ikoner krympes', large.startsWith('data:image/png') && size(large) === 64 && large.length < 20000, large.slice(0, 60));
check('små ikoner beholdes', (await icon('lite')).endsWith(PNG));

// ---- passord på utklippstavlen ----

const FORMATS = { win32: ['ExcludeClipboardContentFromMonitorProcessing', 'CanIncludeInClipboardHistory', 'CanUploadToCloudClipboard'], darwin: ['org.nspasteboard.ConcealedType'] }[process.platform] || [];
const clip = () => main((n, _, e) => e.clipboard.readText());
await main((n) => n.secret.copy('hemmelig-kopi', 1500));
check('et kopiert passord kan limes inn', await clip() === 'hemmelig-kopi', await clip());
check('og er merket så det ikke lagres', await main(async (n, list, e) => (await Promise.all(list.map((f) => e.clipboard.has(`electron application/osclipboard;format="${f}"`)))).every(Boolean), FORMATS), FORMATS);
if (process.platform === 'win32') {
  await main((n) => n.secret.copy('hemmelig-kopi', 60e3)); // PowerShell kan bruke flere sekunder på å starte
  const seen = execFileSync('powershell', ['-NoProfile', '-STA', '-Command', "Add-Type -AssemblyName System.Windows.Forms; $d = [Windows.Forms.Clipboard]::GetDataObject(); $d.GetFormats() -join ' '; $s = $d.GetData('CanIncludeInClipboardHistory'); if ($s) { $s.ToArray() -join ',' }"]).toString();
  check('Windows ser merkene', FORMATS.every((f) => seen.includes(f)) && /0,0,0,0/.test(seen), seen);
  await main((n) => n.secret.copy('hemmelig-kopi', 1500));
}
check('det fjernes av seg selv', await until(async () => await clip() === '', 5000), await clip());
await main((n) => n.secret.copy('hemmelig-kopi', 500));
await main((n, _, e) => e.clipboard.writeText('noe annet'));
await sleep(1000);
check('det brukeren har kopiert etterpå, blir liggende', await clip() === 'noe annet', await clip());

// ---- ukryptert, sertifikater og andre programmer ----

const lands = async (u) => { await main((n, x) => { n.open(x); }, u); await until(async () => main((n) => { const s = n.state(), t = s.tabs.find((x) => x.id === s.active); return t.failed && !t.loading; })); await sleep(300); return (await now()).url; };
check('svarer ikke banken over https, prøves den ikke ukryptert', await lands('http://www.dnb.no/') === 'https://www.dnb.no/', await now());
check('andre adresser prøves ukryptert', await lands('http://eksempel.com/') === 'http://eksempel.com/', await now());

const asks = (yes) => main((n, y) => { globalThis.asked = []; n.answer = (o) => { globalThis.asked.push(o.title); return y; }; }, yes), asked = () => main(() => globalThis.asked);
await visit(at('ond.test', '/lenker'));
await asks(false);
const link = (u) => main((n, x) => { const s = n.state(), t = s.tabs.find((y) => y.id === s.active); t.touched = Date.now(); return t.wc.executeJavaScript(`location.href = ${JSON.stringify(x)}; 0`, true); }, u);
for (const u of ['smb://ond.test/x', 'applescript://x', 'x-man-page://ls', 'ssh://ond.test', 'search-ms:x']) { await link(u); await sleep(250); }
check('farlige lenker til andre programmer stoppes', (await asked()).length === 0, await asked());
await link('zoommtg://ond.test/x');
check('vanlige spør fortsatt', await until(async () => (await asked()).join() === 'Åpne et annet program?'), await asked());

const given = (host, yes) => main((n, [h, y], e) => new Promise((ok) => {
  globalThis.asked = []; n.answer = (o) => { globalThis.asked.push(o.what); return y; };
  const s = n.state(), list = [{ fingerprint: 'a', subjectName: 'Kari', issuerName: 'Jobben' }];
  let first = false;
  e.app.emit('select-client-certificate', { preventDefault() { first = true; } }, s.tabs.find((x) => x.id === s.active).wc, `https://${h}/`, list, (c) => ok([first, c?.subjectName || '', globalThis.asked.length]));
}), [host, yes]);
check('et sertifikat sendes ikke uten ja', (await given('a.test', false)).join() === 'true,,1');
check('og det huskes til Nattugle lukkes', (await given('a.test', true)).join() === 'true,,0');
check('med ja sendes det', (await given('b.test', true)).join() === 'true,Kari,1');
if (process.platform === 'win32') {
  // Et ekte sertifikat i Windows, og en tjener som ber om det.
  const ps = (c) => execFileSync('powershell', ['-NoProfile', '-Command', c]).toString().trim();
  const print = ps("(New-SelfSignedCertificate -Subject 'CN=Nattugle prove' -CertStoreLocation Cert:\\CurrentUser\\My -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.2')).Thumbprint");
  try {
    const open = (host) => visit(`https://${host}:${tls.address().port}/`).then((id) => run(id, 'document.body.innerText'));
    await asks(false);
    check('Windows: nettstedet får ikke sertifikatet uten ja', await open('en.test') === 'ingen' && (await asked()).length > 0, await asked());
    await main((n) => { n.answer = (o) => o.what.includes('Nattugle prove'); });
    check('Windows: og får det med ja', await open('to.test') === 'Nattugle prove');
  } finally { ps(`Remove-Item Cert:\\CurrentUser\\My\\${print}`); }
}
await main((n) => { n.answer = undefined; });

// ---- utvidelser ----

await main((n, _, e) => e.session.defaultSession.cookies.set({ url: 'https://bank.test/', name: 'okt', value: 'hemmelig', httpOnly: true, secure: true }));
await main((n, _, e) => e.session.defaultSession.cookies.set({ url: 'https://www.vg.test/', name: 'vg', value: 'avis', secure: true }));
await visit(at('bank.test', '/konto'));
// Svar som var på vei før siden var åpnet, beviser ingenting. Det andre svaret etterpå er spurt om etterpå.
const before = new Map(answers);
const complete = (a) => a.search?.length === 1 && a.cookies?.length === 2 && a.events.some((e) => e.startsWith('kapsel')) && a.events.some((e) => e.startsWith('fane') && e.includes('bank.test'));
await until(() => ['ingen', 'bare-vg', 'alt'].every((n) => answers.get(n) >= (before.get(n) || 0) + 2) && complete(told.get('alt')), 30000);
const none = told.get('ingen'), some = told.get('bare-vg'), all = told.get('alt');
check('alle utvidelsene er i gang', !!none && !!some && !!all, [...told.keys()]);
check('en uten tillatelser får ikke kapsler', none?.cookies === 'nektet' && none.one === 'nektet' && !JSON.stringify(none).includes('hemmelig'), none);
check('og ikke hvilke sider som er åpne', none?.tabs.length > 0 && none.search.length === 0 && !JSON.stringify(none).includes('bank.test') && !JSON.stringify(none).includes('ond.test'), none);
check('en for ett nettsted får bare kapslene derfra', some?.cookies.length === 1 && some.cookies[0].name === 'vg' && !some.one && !JSON.stringify(some).includes('hemmelig'), some);
check('en med tilgang til alt virker som før', all?.cookies.length === 2 && all.one?.value === 'hemmelig' && all.search.length === 1 && all.events.some((e) => e.startsWith('fane') && e.includes('bank.test')), all);

app.kill();

// ---- fjernstyring ----

const remote = async (env, port) => {
  const a = launch([`--remote-debugging-port=${port}`, '--no-proxy-server'], { LOCALAPPDATA: mkdtempSync(path.join(tmpdir(), 'nattugle-')), NATTUGLE_DATA: '', ...env });
  await until(() => a.main((n) => n.state().tabs.length), 25000);
  const open = await until(() => fetch(`http://127.0.0.1:${port}/json/version`).then((r) => r.ok), env.NATTUGLE_DATA ? 8000 : 2500);
  a.kill();
  return !!open;
};
const [mine, other] = await Promise.all([remote({}, 9471), remote({ NATTUGLE_DATA: mkdtempSync(path.join(tmpdir(), 'nattugle-')) }, 9472)]);
check('andre programmer får ikke fjernstyre Nattugle med brukerens data', !mine);
check('med en egen mappe går det, som i prøvene', other);
console.log(bad ? `${bad} feil` : 'Alt i orden');
process.exit(bad ? 1 : 0);
