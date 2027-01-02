// Passord og utvidelser, i hele Nattugle mot en nettserver på denne maskinen. Kjør: node tests/passord-og-utvidelser.mjs
import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync, createSign } from 'node:crypto';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { crc32, deflateRawSync, deflateSync } from 'node:zlib';
import { screenshot } from './skjermbilde.mjs';
import { launch } from './styr.mjs';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..'), dir = mkdtempSync(path.join(tmpdir(), 'nattugle-')), data = path.join(dir, 'data');
const shots = process.env.SHOTS && path.resolve(process.env.SHOTS);
let bad = 0;
const check = (name, ok, extra = '') => { console.log(ok ? 'ok  ' : 'FEIL', name, ok ? '' : JSON.stringify(extra)); if (!ok) bad++; };
/** Prøver som trenger at utvidelsen svarer. Den kan slutte å svare på Mac-ene hos GitHub, og med UTVIDELSER_KAN_SVIKTE teller det ikke som feil. */
const answers = (name, ok, extra) => (ok || !process.env.UTVIDELSER_KAN_SVIKTE ? check(name, ok, extra) : console.log('SVAK', name, JSON.stringify(extra ?? '')));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, ms = 6000) { const end = Date.now() + ms; for (;;) { let v; try { v = await f(); } catch {} if (v || Date.now() > end) return v; await sleep(60); } }

// ---- en utvidelse, pakket og signert som i Chrome Nettmarked ----

const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(d.length); c.writeUInt32BE(crc32(b)); return Buffer.concat([n, b, c]); };
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', Buffer.from([0, 0, 0, 16, 0, 0, 0, 16, 8, 2, 0, 0, 0])), chunk('IDAT', deflateSync(Buffer.concat(Array(16).fill(Buffer.from([0, ...Array(16).fill([200, 60, 90]).flat()]))))), chunk('IEND', Buffer.alloc(0))]);
const ext = (version, more = {}, extra = {}) => ({
  'manifest.json': JSON.stringify({
    manifest_version: 3, name: '__MSG_navn__', description: 'Bare en prøve', version, default_locale: 'en', icons: { 16: 'i.png' }, permissions: ['storage', 'tabs', 'contextMenus', 'scripting', 'webRequest', 'webRequestBlocking', 'declarativeNetRequest', ...(more.permissions || [])], host_permissions: ['<all_urls>'],
    action: { default_popup: 'popup.html', default_icon: { 16: 'i.png' }, default_title: 'Prøveknapp' }, options_page: 'valg.html', background: { service_worker: 'sw.js', type: 'module' }, content_scripts: [{ matches: ['<all_urls>'], js: ['inne.js'], all_frames: true }],
  }),
  '_locales/en/messages.json': JSON.stringify({ navn: { message: 'Test' } }), '_locales/nb/messages.json': JSON.stringify({ navn: { message: 'Prøven' } }),
  'i.png': png, 'valg.html': '<!doctype html><title>Valgene</title>valg', 'popup.html': '<!doctype html><meta charset=utf-8><body style="width:220px;height:120px"><p id=p>…</p><a id=a href="https://ny.test/" target=_blank>lenke</a><script src=popup.js></script>',
  'popup.js': "chrome.tabs.query({active:true,currentWindow:true}).then(async([t])=>{p.textContent=t.url;await chrome.storage.local.set({sett:t.url})})",
  'inne.js': "document.documentElement.dataset.utvidelse='" + version + "';chrome.runtime.sendMessage({hei:1}).then(r=>{document.documentElement.dataset.svar=JSON.stringify(r)})",
  'sw.js': "chrome.contextMenus.create({id:'m',title:'Prøvevalg',contexts:['page']});chrome.contextMenus.create({id:'far',title:'Forelder',contexts:['editable']},()=>chrome.contextMenus.create({id:'barn',parentId:'far',title:'Barn',contexts:['editable']}));chrome.contextMenus.onClicked.addListener((i,t)=>chrome.storage.local.set({klikk:i.menuItemId+' '+t.url,meny:[i.parentMenuItemId,i.menuItemId,i.frameId,i.editable].join()}));const sendt=(d)=>chrome.storage.local.set({trafikk:[d.method,d.type,d.statusCode,d.tabId>0,d.frameId].join()});chrome.webRequest.onCompleted.addListener(sendt,{urls:['https://ny.test/inne*'],types:['main_frame']});chrome.webRequest.onCompleted.addListener(()=>chrome.storage.local.set({feil:1}),{urls:['https://ny.test/bare-her'],types:['main_frame']});chrome.contentScripts={};browser.eget={};chrome.action.enable();chrome.webRequest.onBeforeRequest.addListener(()=>{},{urls:['<all_urls>']});let hendelser='';const f=()=>{};chrome.tabs.onUpdated.addListener(f);hendelser+=chrome.tabs.onUpdated.hasListener(f);chrome.tabs.onUpdated.removeListener(f);hendelser+=chrome.tabs.onUpdated.hasListener(f)+' '+(browser.commands.onCommand===chrome.commands.onCommand);\nconst c=new OffscreenCanvas(16,16),g=c.getContext('2d');g.fillStyle='#0a0';g.fillRect(0,0,16,16);chrome.action.setIcon({imageData:{16:g.getImageData(0,0,16,16)}});\nchrome.runtime.onMessage.addListener((m,s,svar)=>{(async()=>{chrome.action.setBadgeText({text:'7',tabId:s.tab?.id});const u=await chrome.storage.local.get();svar({fane:s.tab?.url,hendelser,lagret:u})})();return true});" + (extra.sw || ''),
});
function zip(files) {
  const parts = [], dirs = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name), raw = Buffer.from(text), packed = deflateRawSync(raw), h = Buffer.alloc(30), d = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50); h.writeUInt16LE(8, 8); h.writeUInt32LE(crc32(raw), 14); h.writeUInt32LE(packed.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
    d.writeUInt32LE(0x02014b50); d.writeUInt16LE(8, 10); d.writeUInt32LE(crc32(raw), 16); d.writeUInt32LE(packed.length, 20); d.writeUInt32LE(raw.length, 24); d.writeUInt16LE(n.length, 28); d.writeUInt32LE(at, 42);
    parts.push(h, n, packed); dirs.push(d, n); at += 30 + n.length + packed.length;
  }
  const c = Buffer.concat(dirs), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50); e.writeUInt16LE(dirs.length / 2, 8); e.writeUInt16LE(dirs.length / 2, 10); e.writeUInt32LE(c.length, 12); e.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, c, e]);
}
const keys = generateKeyPairSync('rsa', { modulusLength: 2048 }), der = keys.publicKey.export({ type: 'spki', format: 'der' }), hash = createHash('sha256').update(der).digest().subarray(0, 16);
const id = [...hash.toString('hex')].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
const varint = (n) => { const o = []; do { o.push((n % 128) | (n > 127 ? 128 : 0)); n = Math.floor(n / 128); } while (n); return Buffer.from(o); };
const part = (n, b) => Buffer.concat([varint(n * 8 + 2), varint(b.length), b]);
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
function pack(files) {
  const body = zip(files), signed = part(1, hash), sig = createSign('sha256').update('CRX3 SignedData\0').update(u32(signed.length)).update(signed).update(body).sign(keys.privateKey);
  const head = Buffer.concat([part(2, Buffer.concat([part(1, der), part(2, sig)])), part(10000, signed)]);
  return Buffer.concat([Buffer.from('Cr24'), u32(3), u32(head.length), head, body]);
}

// ---- nettserveren ----

const doc = (t, b) => `<!doctype html><meta charset=utf-8><title>${t}</title>${b}`;
const form = (to) => `<form method=post action="${to}"><p><input id=u name=user autocomplete=username></p><p><input id=p name=pass type=password autocomplete=current-password></p><button id=b>Logg inn</button></form><input id=annet><script>window.lest=[];setInterval(()=>{if(document.querySelector('#p')?.value)lest.push(1)},20)</script>`;
const PAGES = {
  '/logginn': doc('Inn', form('/inne')), '/feil': doc('Inn', form('/feil')), '/inne': doc('Inne', 'Velkommen'),
  '/enside': doc('En side', '<div id=boks><input id=u type=email><input id=p type=password><button id=b type=button onclick="setTimeout(()=>boks.remove(),200)">Logg inn</button></div>'),
  '/steg1': doc('Steg 1', '<form action=/steg2 method=post><input id=u type=email name=identifier><button id=b>Neste</button></form>'), '/steg2': doc('Steg 2', '<form action=/inne method=post><input id=p type=password><button id=b>Neste</button></form>'),
  '/ny': doc('Ny konto', '<form action=/inne method=post><input id=u autocomplete=username><input id=p type=password autocomplete=new-password><input id=p2 type=password autocomplete=new-password><button id=b>Lag konto</button></form>'),
  '/ramme': doc('Ramme', '<iframe id=f src="https://konto.test/logginn" width=600 height=300></iframe>'), '/': doc('Forside', '<h1>Forside</h1>'),
};
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${dir}/k.pem`, '-out', `${dir}/c.pem`, '-days', '2', '-subj', '/CN=nattugle-test'], { stdio: 'ignore' });
const pin = createHash('sha256').update(execFileSync('openssl', ['pkey', '-pubout', '-outform', 'DER', '-in', `${dir}/k.pem`])).digest('base64');
let offered = ext('1.1');
const tls = createServer({ key: readFileSync(`${dir}/k.pem`), cert: readFileSync(`${dir}/c.pem`) }, (q, r) => {
  const u = new URL(q.url, 'https://' + q.headers.host);
  if (u.hostname === 'clients2.google.com') return r.writeHead(200).end(pack(offered));
  if (u.hostname === 'update.googleapis.com') return r.writeHead(200, { 'Content-Type': 'application/json' }).end(`)]}'\n${JSON.stringify({ response: { app: [{ appid: id, updatecheck: { status: 'ok', urls: { url: [{ codebase: 'https://clients2.google.com/' }] }, manifest: { version: '1.2', packages: { package: [{ name: 'x.crx' }] } } } }] } })}`);
  if (u.hostname === 'chromewebstore.google.com') return r.writeHead(200, { 'Content-Type': 'text/html' }).end(doc('Nettmarked', '<h1>Prøven</h1>'));
  r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(PAGES[u.pathname] || PAGES['/']);
}).listen(0, '127.0.0.1');
await sleep(100);

// ---- nettleseren ----

mkdirSync(data, { recursive: true });
writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ welcomed: true, restore: true, forget_sites: false }));
let app;
async function start() {
  app = launch([...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), '--password-store=basic', '--no-proxy-server', `--host-resolver-rules=MAP *:443 127.0.0.1:${tls.address().port}`, `--ignore-certificate-errors-spki-list=${pin}`],
    { NATTUGLE_DATA: data, LOCALAPPDATA: path.join(dir, 'tom'), APPDATA: path.join(dir, 'tom') });
  await until(() => main((n) => n.state().tabs.length), 30000);
  await main((n) => { globalThis.asked = []; globalThis.answer = 0; n.answer = (o) => { globalThis.asked.push(o); return globalThis.answer === 0; }; });
}
const main = (f, arg) => app.main(f, arg);
const page = (code) => main((n, c) => n.state().tabs.find((t) => t.id === n.state().active).wc.executeJavaScript(c), code);
const ui = (code) => main((n, c) => n.state().ui.webContents.executeJavaScript(c), code);
const url = () => main((n) => n.state().tabs.find((t) => t.id === n.state().active)?.url);
const shot = async (name) => { if (shots) { await sleep(400); screenshot(path.join(shots, name + '.png')); } };
async function visit(u) { await main((n, x) => n.go(x), u); const ok = await until(async () => (await url()) === u && (await page('document.readyState')) === 'complete'); await sleep(250); return ok; }
async function click(sel, frame = 'document') {
  const at = await page(`(()=>{const f=document.querySelector('#f'),o=${frame === 'document' ? '{left:0,top:0}' : 'f.getBoundingClientRect()'},r=${frame === 'document' ? '' : 'f.contentDocument.'}${frame === 'document' ? 'document.' : ''}querySelector('${sel}').getBoundingClientRect();return{x:Math.round(o.left+r.left+Math.min(r.width/2,20)),y:Math.round(o.top+r.top+r.height/2)}})()`);
  await main((n, p) => { const wc = n.state().tabs.find((t) => t.id === n.state().active).wc; wc.focus(); for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, ...p, button: 'left', clickCount: 1 }); }, at);
  await sleep(150);
}
const type = async (text) => { await main((n, t) => n.state().tabs.find((x) => x.id === n.state().active).wc.insertText(t), text); await sleep(60); };
const press = (keyCode) => main((n, k) => { const wc = n.state().tabs.find((x) => x.id === n.state().active).wc; for (const t of ['keyDown', 'keyUp']) wc.sendInputEvent({ type: t, keyCode: k }); }, keyCode);
const menu = () => ui('[...document.querySelectorAll(".menu .item span")].map((e)=>e.textContent)');
const pick = (n) => ui(`[...document.querySelectorAll('.menu .item')].findLast((e)=>e.querySelector('span').textContent===${JSON.stringify(n)}).click()`);
const note = () => ui('document.querySelector("#note").hidden?"":document.querySelector("#note span").textContent');
const saved = (room = 0) => main((n, r) => n.passwords.all(r).list.map((x) => `${x.origin} ${x.user} ${n.passwords.get(r, x.id).password}`), room);
async function login(u, user, pass) { await visit(u); if (user) { await click('#u'); await type(user); } if (pass) { await click('#p'); await press('Escape'); await type(pass); } }
await start();

// ---- passord ----

check('kryptering er klar', (await main((n) => n.passwords.state())) === 'ok');
await login('https://konto.test/logginn', 'ola', 'hemmelig-1');
check('ingen meny uten lagrede kontoer', !(await menu()).length, await menu());
await click('#b');
check('spør om å lagre etter innlogging', await until(async () => /lagre passordet for ola på konto\.test/.test(await note())), [await url(), await note()]);
await shot('passord-lagre');
check('ingenting lagres før brukeren sier ja', !(await saved()).length);
await ui('document.querySelector("#note .go").click()');
check('passordet lagres', await until(async () => (await saved())[0] === 'https://konto.test ola hemmelig-1'), await saved());
await main((n) => n.passwords.done());
const file = path.join(data, 'passord.dat');
check('filen er kryptert', existsSync(file) && !/hemmelig|konto\.test|ola/.test(readFileSync(file, 'latin1')));

await visit('https://konto.test/logginn');
await sleep(400);
check('siden får ikke passordet av seg selv', !(await page('lest.length')) && (await page('p.value')) === '');
check('nøkkel i adressefeltet', await ui('!document.querySelector(".keyed").hidden'));
await click('#u');
check('kontoen foreslås i feltet', await until(async () => (await menu())[0] === 'ola'), await menu());
await shot('passord-forslag');
await pick('ola');
check('valget fyller ut begge feltene', await until(async () => (await page('u.value+" "+p.value')) === 'ola hemmelig-1'), await page('u.value+" "+p.value'));
await click('#b');
await until(async () => (await url()).endsWith('/inne'));
await sleep(1200);
check('spør ikke om det som er lagret', !(await note()), await note());

await login('https://konto.test/logginn', 'ola', 'hemmelig-2');
await click('#b');
check('spør om å bytte et endret passord', await until(async () => /bytte det lagrede passordet for ola/.test(await note())), await note());
await ui('document.querySelector("#note .go").click()');
check('passordet byttes', await until(async () => (await saved()).join() === 'https://konto.test ola hemmelig-2'), await saved());

await login('https://konto.test/feil', 'per', 'gal');
await click('#b');
await sleep(1500);
check('spør ikke når innloggingen feiler', !(await note()), await note());

await visit('https://konto.test/logginn');
await click('#u');
await until(async () => (await menu()).length);
await click('#u'); await press('a');
await until(async () => !(await menu()).length);
await type('bc');
check('skriving går til siden mens forslaget vises', !(await menu()).length && /bc$/.test(await page('u.value')), [await menu(), await page('u.value')]);
await page('u.value="";u.blur()');
await click('#u');
await until(async () => (await menu()).length);
const at = await page('(()=>{const r=annet.getBoundingClientRect();return[r.left+10,r.top+8]})()');
await ui(`(()=>{const r=document.querySelector('#page').getBoundingClientRect();document.querySelector('#menus').dispatchEvent(new PointerEvent('pointerdown',{clientX:r.left+${at[0]},clientY:r.top+${at[1]},button:0,bubbles:true}))})()`);
check('et klikk utenfor forslaget når siden', await until(() => page('document.activeElement.id==="annet"')), await page('document.activeElement.id'));

await visit('https://annen.test/logginn');
await click('#u');
check('ingen forslag på et annet nettsted', !(await menu()).length && (await ui('document.querySelector(".keyed").hidden')));
await visit('https://annen.test/ramme');
await main((n) => { const f = n.state().tabs.find((t) => t.id === n.state().active).wc.mainFrame.frames[0]; f.executeJavaScript('u.focus();p.focus()', true); });
await click('#f');
check('en ramme fra et annet nettsted får ingen forslag', !(await menu()).length, await menu());
await visit('https://konto.test/ramme');
await click('#u', 'frame');
check('forslag i en ramme fra samme nettsted', await until(async () => (await menu())[0] === 'ola'), await menu());
await pick('ola');
check('rammen fylles ut', await until(() => page('f.contentWindow.p.value==="hemmelig-2"')));

await login('https://enside.test/enside', 'kari@enside.test', 'side-1');
await click('#b');
check('innlogging uten sidebytte', await until(async () => /kari@enside\.test på enside\.test/.test(await note())), await note());
await ui('document.querySelector("#note .other").click()');
await login('https://enside.test/enside', 'kari@enside.test', 'side-1');
await click('#b');
await sleep(1200);
check('«Aldri her» huskes', !(await note()) && !(await saved()).some((x) => x.includes('enside')), await note());

await login('https://www.dnb.no/logginn', 'ola', 'bank-1');
await click('#b');
await sleep(1500);
check('tilbyr ikke å lagre passordet til banken', !(await note()), await note());
await visit('https://www.dnb.no/ny'); await click('#p');
check('og foreslår ikke et nytt der', !(await menu()).length, await menu());
await main((n) => n.set('skip_banks', false));
await login('https://www.dnb.no/logginn', 'ola', 'bank-1');
await click('#b');
check('men gjør det når brukeren har slått det på', await until(async () => /ola på www\.dnb\.no/.test(await note())), await note());
await ui('document.querySelector("#note .other").click()');
await main((n) => n.set('skip_banks', true));

await login('https://steg.test/steg1', 'eva@steg.test');
await click('#b');
await until(async () => (await url()).endsWith('/steg2')); await sleep(300);
await click('#p'); await type('steg-1'); await click('#b');
check('brukernavnet huskes fra steget før', await until(async () => /eva@steg\.test på steg\.test/.test(await note())), [await url(), await note()]);
await ui('document.querySelector("#note .go").click()');

await visit('https://ny.test/ny');
await click('#p');
check('tilbyr et sterkt passord', await until(async () => (await menu()).includes('Lag et sterkt passord')), await menu());
await pick('Lag et sterkt passord');
check('det fylles i begge feltene', await until(() => page('p.value.length>=16&&p.value===p2.value')), await page('p.value'));

const jobb = await main((n) => n.addRoom('Jobb'));
await main((n, r) => n.goRoom(r), jobb);
await visit('https://konto.test/logginn');
await click('#u');
check('et annet arbeidsområde ser ikke passordene', !(await menu()).length && !(await saved(jobb)).length);
await main((n) => n.goRoom(0));

await main((n) => n.act('passwords'));
await until(async () => (await url()) === 'nattugle://app/passwords' && (await page('document.querySelectorAll(".login").length')) === 2);
check('passordsiden viser kontoene uten passord', await page('document.querySelectorAll(".login").length===2&&!document.body.innerHTML.includes("hemmelig")'), await page('list.innerText'));
await shot('passord-side');
await page('[...document.querySelectorAll(".login button")].find((b)=>b.getAttribute("aria-label").startsWith("Vis passordet: ola")).click()');
check('passordet vises når brukeren ber om det', await until(() => page('list.innerText.includes("hemmelig-2")')));
await page(`(()=>{const d=new DataTransfer();d.items.add(new File([${JSON.stringify('name,url,username,password,note\r\nx,https://konto.test/logg/inn,ola,skal-ikke-byttes,\r\ny,https://fil.test/a?b,"o, la","a""b,c",\r\nz,android://x,u,p,\r\n')}],'p.csv'));file.files=d.files;file.dispatchEvent(new Event('change'))})()`);
check('passord hentes fra en fil', await until(async () => (await saved()).includes('https://fil.test o, la a"b,c')) && (await saved()).length === 3 && (await saved()).some((x) => x.includes('hemmelig-2')), await saved());
await page('document.getElementById("new").click();url.value="https://hjemme.test/x";user.value="jeg";pass.value="mitt";document.getElementById("edit").requestSubmit()');
check('et passord kan legges inn for hånd', await until(async () => (await saved()).includes('https://hjemme.test jeg mitt')), await saved());
await page('[...document.querySelectorAll(".login button")].filter((b)=>b.getAttribute("aria-label").startsWith("Slett: jeg")).forEach((b)=>{b.click();b.click()})');
check('et passord kan slettes', await until(async () => !(await saved()).some((x) => x.includes('hjemme'))));
check('filen til en annen nettleser kan leses igjen', (await main((n) => n.passwords.csv(0))).includes('"fil.test","https://fil.test","o, la","a""b,c"'));

// ---- utvidelser ----

const { matches } = require('../app/extension-requests');
check('mønstre for trafikk', matches('<all_urls>', 'https://a.no/x') && matches('*://*.google.com/*', 'https://accounts.google.com/a?b') && matches('https://a.no/inne*', 'https://a.no/inne?x=1') && !matches('https://a.no/inne*', 'https://a.no/ute') && !matches('*://*.google.com/*', 'https://google.com.ond.no/') && !matches('https://a.no/*', 'http://a.no/'));

const install = (packed, room = 0) => main((n, [i, r, b]) => n.ext.install(i, r, b && Buffer.from(b, 'base64')), [id, room, packed?.toString('base64')]);
const asked = () => main(() => globalThis.asked.splice(0));
const answer = (n) => main((_, x) => { globalThis.answer = x; }, n);
const good = pack(ext('1.0')), broken = Buffer.from(good), other = pack({ ...ext('1.0'), '../ut.js': 'x' });
broken[broken.length - 200] ^= 1;
await asked();
check('en endret pakke avvises', (await install(broken)) === 'feil' && !(await asked()).length);
check('en pakke som vil skrive utenfor mappen, avvises', (await install(other)) === 'feil' && !(await asked()).length);
await answer(1);
check('nei til installasjon', (await install(good)) === 'nei' && !(await main((n, i) => n.ext.has(i), id)));
const q = (await asked())[0];
check('spør med tillatelsene på norsk', q.title === 'Installere Prøven?' && /alle nettsteder/.test(q.text) && /hvilke sider du har åpne/.test(q.text), q);
await answer(0);

await visit('https://chromewebstore.google.com/detail/proven/' + id);
check('nettmarkedet kan spørre Nattugle', (await page('typeof chrome.webstorePrivate?.beginInstallWithManifest3')) === 'function' && (await page(`chrome.webstorePrivate.getExtensionStatus('${id}')`)) === 'installable');
check('knapp i adressefeltet i nettmarkedet', await until(() => ui('!document.querySelector(".get").hidden')));
await shot('nettmarked');
offered = ext('1.0');
check('nettmarkedet installerer', (await page(`new Promise((ok)=>chrome.webstorePrivate.beginInstallWithManifest3({id:'${id}',manifest:'{}'},(r)=>ok('svar:'+r)))`)) === 'svar:', await asked());
check('status etterpå', (await page(`chrome.webstorePrivate.getExtensionStatus('${id}')`)) === 'enabled');
check('andre sider får ikke spørre', (await visit('https://ny.test/')) && (await page('typeof globalThis.chrome?.webstorePrivate')) === 'undefined');
const marks = async () => { const d = await page('({...document.documentElement.dataset})'); return JSON.stringify({ ...d, ...(d.svar && { svar: JSON.parse(d.svar) }) }); };
answers('utvidelsen kjører på nettsider', await until(async () => /"utvidelse":"1.0"/.test(await marks()) && /svar/.test(await marks())), await marks());
answers('bakgrunnen ser fanen', /ny\.test/.test(await marks()), await marks());
answers('hendelser og «browser» virker i bakgrunnen', /"hendelser":"truefalse true"/.test(await marks()), await marks());
check('Nattugles egen blokkering virker fortsatt', (await page("fetch('https://securepubads.g.doubleclick.net/x').then((r)=>r.url,String)")).startsWith('nattugle-erstatning:'));
answers('ikonet utvidelsen har tegnet selv', await until(() => ui('(async()=>{const i=document.querySelector("#exts .ext img"),c=new OffscreenCanvas(1,1).getContext("2d");await i.decode();c.drawImage(i,0,0,1,1);const p=c.getImageData(0,0,1,1).data;return p[1]>150&&p[0]<30})()')));
answers('knappen vises med merke', await until(() => ui('document.querySelector("#exts .ext img")?.src.startsWith("data:image/png")&&document.querySelector("#exts .badge")?.textContent==="7"')), await ui('document.querySelector("#exts").outerHTML'));
await ui('document.querySelector("#exts .ext").click()');
const popup = (code) => main(async (n, c, e) => { const w = e.BrowserWindow.getAllWindows()[0]; return w && { at: w.getBounds(), win: n.state().win.getBounds(), v: await w.webContents.executeJavaScript(c) }; }, code);
answers('vinduet til utvidelsen ser siden', await until(async () => (await popup('p.textContent'))?.v === 'https://ny.test/'), await popup('p.textContent').catch(String));
await until(async () => (await popup('innerWidth')).v > 200);
const p = await popup('innerWidth');
answers('vinduet ligger ved knappen', p && p.at.x > p.win.x + p.win.width / 2 && p.at.y > p.win.y && p.at.y < p.win.y + 90, p);
await shot('utvidelse-vindu');
await popup('a.click()').catch(() => {});
answers('lenker i vinduet åpnes i en fane', await until(async () => (await main((n) => n.state().tabs.filter((t) => t.url === 'https://ny.test/').length)) === 2));
await until(async () => !(await main((n, _, e) => e.BrowserWindow.getAllWindows().length)));
answers('lagringen virker', await until(async () => { await visit('https://ny.test/enside'); return /lagret":\{"sett":"https:\/\/ny\.test\/"/.test(await marks()); }), await marks());
await main((n) => { const t = n.state().tabs.find((x) => x.id === n.state().active); t.wc.emit('context-menu', {}, { x: 20, y: 200, linkURL: '', srcURL: '', mediaType: 'none', misspelledWord: '', selectionText: '', isEditable: false, editFlags: {}, pageURL: t.url, frameURL: '', dictionarySuggestions: [] }); });
answers('utvidelsens valg i høyreklikkmenyen', await until(async () => (await menu()).includes('Prøvevalg')), await menu());
await pick('Prøvevalg');
answers('valget når utvidelsen', await until(async () => { await visit('https://ny.test/logginn'); return /klikk":"m https:\/\/ny\.test\/enside/.test(await marks()); }), await marks());
await main((n) => { const t = n.state().tabs.find((x) => x.id === n.state().active); t.wc.emit('context-menu', {}, { x: 20, y: 200, linkURL: '', srcURL: '', mediaType: 'none', misspelledWord: '', selectionText: '', isEditable: true, editFlags: {}, pageURL: t.url, frameURL: '', dictionarySuggestions: [] }); });
await until(async () => (await menu()).includes('Test')); // to valg samles under navnet til utvidelsen
await pick('Test');
await until(async () => (await menu()).includes('Forelder'));
await pick('Forelder');
await until(async () => (await menu()).includes('Barn'));
await pick('Barn');
answers('utvidelsen får vite hvilken meny valget lå i', await until(async () => { await visit('https://ny.test/logginn'); return /"meny":"far,barn,0,true"/.test(await marks()); }), await marks());
await main((n, i) => n.ext.keepers.add(i), id);
await login('https://ny.test/logginn', 'per', 'per-1');
await click('#b');
answers('utvidelsen får vite at en innlogging er sendt, og bare det den lytter på', await until(async () => { const m = await marks(); if (/"trafikk":"POST,main_frame,200,true,0"/.test(m) && !/"feil"/.test(m)) return true; await main((n) => n.act('reload')); await sleep(700); }), await marks());
check('Nattugle spør ikke om passordet når en passordutvidelse er på', !/passordet/.test(await note()), await note());
await main((n, i) => n.ext.keepers.delete(i), id);
await login('https://ny.test/logginn', 'per', 'per-1');
await click('#b');
check('men spør igjen uten', await until(async () => /for per på ny\.test/.test(await note())), await note());
await ui('document.querySelector("#note .x").click()');
await main((n) => n.act('passwords'));
await until(() => page('document.querySelectorAll(".login").length>0'));
check('utvidelser når ikke Nattugles egne sider', (await marks()) === '{}', await marks());
const worker = (code) => main(async (n, c, e) => { const s = e.session.defaultSession, i = s.extensions.getAllExtensions()[0]; const w = new e.BrowserWindow({ show: false, webPreferences: { session: s } }); await w.loadURL(i.url + 'valg.html'); try { return await w.webContents.executeJavaScript(c); } finally { w.destroy(); } }, code);
const here = await main((n) => n.state().tabs.find((t) => t.id === n.state().active).wc.id);
check('heller ikke med egne skript', /feil/.test(await worker(`chrome.scripting.executeScript({target:{tabId:${here}},func:()=>document.body.innerText}).then((r)=>JSON.stringify(r),(e)=>'feil '+e)`)), await worker(`chrome.scripting.executeScript({target:{tabId:${here}},func:()=>document.body.innerText}).then((r)=>JSON.stringify(r),(e)=>'feil '+e)`));
await worker("chrome.tabs.update({url:'nattugle://app/history'}).catch(()=>{})");
await sleep(300);
check('eller ved å åpne dem', (await url()) === 'nattugle://app/passwords' && (await worker("fetch('nattugle://app/history').then((r)=>r.text(),()=>'stengt')")) === 'stengt');

await main((n) => n.act('extensions'));
await until(() => page('document.querySelectorAll("#list .card").length===1'));
check('siden for utvidelser', await page('list.innerText.includes("Prøven")&&list.innerText.includes("Versjon 1.0")&&!!list.querySelector("img").naturalWidth'), await page('list.innerText'));
await shot('utvidelser-side');
offered = ext('1.2', { permissions: ['cookies'] });
await asked();
await answer(1);
await main((n) => n.ext.update());
check('en ny versjon med flere tillatelser spør først', /informasjonskapsler/.test((await asked())[0]?.text) && (await main((n) => n.ext.shown()[0].version)) === '1.0');
await answer(0);
check('utvidelsen oppdateres', (await main((n) => n.ext.update())) === 1 && (await visit('https://ny.test/')) && (await until(async () => /"utvidelse":"1.2"/.test(await marks()))), await marks());
await main((n, r) => n.goRoom(r), jobb);
await visit('https://ny.test/');
answers('utvidelsen virker i alle områder, med egne data', await until(async () => /"utvidelse":"1.2"/.test(await marks()) && /lagret":\{\}/.test(await marks())), await marks());
await main((n) => n.goRoom(0));

await main((x) => { setTimeout(() => x.state().win.close(), 50); });
if (!(await Promise.race([app.gone, sleep(6000)]))) { console.log('  | lukket ikke på 6 s'); app.kill(); await app.gone; }
await start();
check('passordene er der etter omstart', (await saved()).includes('https://konto.test ola hemmelig-2'), await saved());
await visit('https://ny.test/');
answers('utvidelsen er der etter omstart, med det den lagret', await until(async () => /"utvidelse":"1.2"/.test(await marks()) && /"sett"/.test(await marks())), await marks());
await main((n) => n.state().net.room(0).clearAll());
await visit('https://ny.test/logginn');
answers('«Slett nettleserdata» rører ikke utvidelsen', await until(async () => /"sett"/.test(await marks())), await marks());
await main((n, i) => n.ext.toggle(i, false), id);
await visit('https://ny.test/');
check('utvidelsen kan slås av', (await marks()) === '{}' && (await ui('!document.querySelector("#exts .ext")')), await marks());
await main((n, i) => n.ext.toggle(i, true), id);
await visit('https://ny.test/inne');
check('og på igjen', await until(async () => /"utvidelse":"1.2"/.test(await marks())), await marks());
await main((n, i) => n.ext.askRemove(i), id);
await visit('https://ny.test/');
check('utvidelsen kan fjernes helt', (await marks()) === '{}' && !existsSync(path.join(data, 'utvidelser', id)), await marks());
await main((n, r) => { n.passwords.add(r, [{ url: 'https://jobb.test', user: 'j', password: 'j' }]); return n.removeRoom(r); }, jobb);
check('et slettet område tar passordene med seg', !(await saved(jobb)).length);
app.kill();
tls.close();
console.log(bad ? `${bad} feil` : 'Alt bestått');
process.exit(bad ? 1 : 0);
