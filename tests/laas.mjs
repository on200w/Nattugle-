// Lås på arbeidsområder: at den kan settes, holder, og ikke viser noe fra området. Kjør: node tests/laas.mjs
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { launch } from './styr.mjs';
import { screenshot } from './skjermbilde.mjs';

const dir = mkdtempSync(path.join(tmpdir(), 'nattugle-')), shots = process.env.SHOTS && path.resolve(process.env.SHOTS), data = path.join(dir, 'data');
let bad = 0;
const check = (name, ok, extra = '') => { console.log(ok ? 'ok  ' : 'FEIL', name, ok ? '' : JSON.stringify(extra)); if (!ok) bad++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, ms = 8000) { const end = Date.now() + ms; for (;;) { let v; try { v = await f(); } catch {} if (v || Date.now() > end) return v; await sleep(50); } }

const seen = [];
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${dir}/k.pem`, '-out', `${dir}/c.pem`, '-days', '2', '-subj', '/CN=nattugle-test'], { stdio: 'ignore' });
const pin = createHash('sha256').update(execFileSync('openssl', ['pkey', '-pubout', '-outform', 'DER', '-in', `${dir}/k.pem`])).digest('base64');
const web = createServer({ key: readFileSync(`${dir}/k.pem`), cert: readFileSync(`${dir}/c.pem`) }, (q, r) => {
  seen.push(q.headers.host + q.url);
  if (q.url === '/fil') return r.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="hemmelig.dat"' }).end('x');
  r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(`<!doctype html><title>${q.headers.host}</title><h1>${q.headers.host}</h1><input id=i>`);
}).listen(0, '127.0.0.1');
await sleep(100);

mkdirSync(data); mkdirSync(path.join(dir, 'ned'));
writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ welcomed: true, news: false, marks_bar: 'always' }));
let app, main;
async function start(...args) {
  app = launch(['--no-proxy-server', `--host-resolver-rules=MAP *:443 127.0.0.1:${web.address().port}`, `--ignore-certificate-errors-spki-list=${pin}`, ...args], { NATTUGLE_DATA: data, LOCALAPPDATA: dir, APPDATA: dir });
  ({ main } = app);
  await until(() => main((n) => n.state().tabs.length && n.settings()), 25000);
  await main((_, d, e) => e.app.setPath('downloads', d), path.join(dir, 'ned'));
  await sleep(500);
}
const ui = (code) => main((n, c) => n.state().ui.webContents.executeJavaScript(c), code);
const page = (code) => main((n, c) => { const s = n.state(); return s.tabs.find((t) => t.id === s.active).wc.executeJavaScript(c, true); }, code);
const url = () => main((n) => { const s = n.state(); return s.tabs.find((t) => t.id === s.active)?.url; });
const visit = async (u) => { await main((n, x) => n.go(x), u); await until(async () => (await url()) === u && (await page('document.readyState')) === 'complete'); await sleep(200); };
const room = () => main((n) => n.room());
const isShut = (id) => main((n, id) => n.settings().rooms.find((r) => r.id === id)?.shut, id);
const lock = () => ui(`document.querySelector('#lock').hidden ? null : { name: document.querySelector('#lockname').textContent, error: document.querySelector('#lockerror').textContent, off: document.querySelector('#lockcode').disabled, value: document.querySelector('#lockcode').value }`);
const type = async (code) => { await ui(`document.querySelector('#lockcode').value = ${JSON.stringify(code)}; document.querySelector('#lock form').requestSubmit()`); await until(async () => { const l = await lock(); return !l || (l.error && !l.value); }); };
const answer = async (yes) => { await until(() => ui('!document.querySelector("#box").hidden')); await sleep(450); await ui(`document.querySelector('${yes ? '#boxyes' : '#boxno'}').click()`); await sleep(200); };
/** Alt grensesnittet viser og har fått vite. */
const shown = () => ui('document.body.innerText + JSON.stringify([...document.querySelectorAll("*")].flatMap((e) => [e.title, e.value, e.getAttribute("aria-label"), e.getAttribute("src")])) + JSON.stringify(S)');
const shot = async (name) => { if (shots) { await sleep(400); screenshot(path.join(shots, `laas-${name}.png`)); } };
const set = (key, value) => main((n, [key, value]) => { n.op('set', { key, value }); n.settingsChanged(); }, [key, value]);

await start();
const jobb = await main((n) => n.addRoom('Jobb', '#5b8def'));
await visit('https://apen.test/');
await main((n, id) => n.goRoom(id), jobb);
await visit('https://hemmelig.test/');
await main((n) => n.act('bookmark'));
await main((n) => { n.passwords.put(n.room(), 'https://hemmelig.test', 'hemmelig-bruker', 'hemmelig-passord'); });
await until(async () => (await shown()).includes('hemmelig'));
check('før låsen er området synlig', (await shown()).includes('hemmelig.test'));

// Sette låsen på siden Arbeidsområder
await main((n) => n.act('rooms'));
await until(() => page('document.querySelectorAll(".room").length === 2'));
const row = `[...document.querySelectorAll('.room')].find((e) => e.querySelector('input').value === 'Jobb')`;
const button = (text) => `[...document.querySelectorAll('button')].filter((b) => b.textContent === '${text}').at(-1)`;
const fill = (f, v) => page(`document.querySelector('[data-f=${f}]').value = ${JSON.stringify(v)}`);
const error = () => page('document.querySelector(".lock .error").textContent');
await page(`${row}.querySelector('[data-f^=l]').click()`);
await fill('lcode', '12'); await fill('lagain', '12'); await page(`${button('Sett lås')}.click()`);
check('for kort kode avvises', (await error()).includes('minst fire'));
await fill('lcode', '4826'); await fill('lagain', '4827'); await page('document.querySelector(".lock").requestSubmit()');
check('to ulike koder avvises', (await error()).includes('ikke like'));
await shot('sett');
// Et virusprogram kan holde filen et øyeblikk på Windows. Låsen skal være lagret likevel.
await main(() => {
  const fs = process.getBuiltinModule('node:fs'), real = fs.renameSync;
  let n = 0;
  globalThis.held = () => n;
  fs.renameSync = (a, b) => { if (String(b).endsWith('settings.json') && n < 3) { n++; throw Object.assign(new Error('holdt'), { code: 'EPERM' }); } return real(a, b); };
});
await fill('lagain', '4826'); await page('document.querySelector(".lock").requestSubmit()');
check('låsen settes', await until(() => main((n, id) => n.settings().rooms.find((r) => r.id === id).lock === 'pin', jobb)));
check('området er åpent til brukeren går fra det', !(await isShut(jobb)) && await until(() => page('!document.querySelector(".lock")')));
await shot('siden');
check('siden viser når områder låses', await until(() => page('!document.querySelector("#autolock").hidden && document.querySelectorAll("#autolock .seg button").length === 4')));
await page('document.querySelector("[data-f=m5]").click()');
check('tiden kan velges der', await until(() => main((n) => n.settings().lock_minutes === 5)));
await set('lock_minutes', 15);
const saved = () => readFileSync(path.join(data, 'settings.json'), 'utf8');
check('PIN-en lagres ikke, bare en kontrollverdi', !saved().includes('4826') && /"lock":"pin scrypt 32768 8 1 \S+ \S+"/.test(saved()), { lås: /"lock":"[^"]{0,24}/g[Symbol.match](saved()), kode: saved().includes('4826') });
check('låsen lagres selv om filen er opptatt et øyeblikk', (await main(() => globalThis.held())) === 3);
check('sidene får ikke kontrollverdien', !(await page('JSON.stringify(DATA) + document.documentElement.outerHTML')).includes('scrypt') && !JSON.stringify(await main((n) => n.settings())).includes('scrypt') && !(await shown()).includes('scrypt'));
await main((n) => n.close(n.state().active));

// Gå fra området
await until(async () => (await url()) === 'https://hemmelig.test/');
await main((n) => n.passwordNote());
await until(async () => (await shown()).includes('hemmelig-ny'));
await main((n) => n.goRoom(0));
check('området låses når brukeren går til et annet', await isShut(jobb));
await main((n) => n.act('nextroom'));
check('å gå tilbake viser låsen, ikke fanene', await until(async () => (await lock())?.name === 'Jobb er låst') && (await room()) === jobb && (await url()) === undefined);
await sleep(300);
check('spørsmålet om å lagre passordet følger ikke med ut', !(await shown()).includes('hemmelig-ny'));
check('ingenting fra området vises', !(await shown()).includes('hemmelig'), (await shown()).match(/.{60}hemmelig.{30}/)?.[0]);
check('ingen side er synlig', await main((n) => n.state().tabs.every((t) => !t.view?.getVisible())));
check('feltet har fokus', await until(() => ui('document.activeElement.id === "lockcode"')));
await shot('last');

// Forsøk på å komme forbi
const tabsNow = () => main((n) => n.state().tabs.length);
const count = await tabsNow();
for (const a of ['newtab', 'reopen', 'history', 'bookmarks', 'passwords', 'downloads', 'settings', 'rooms', 'next', 'prev', 'back', 'reload', 'fullscreen', 'devtools', 'print', 'find', 'home', 'bookmark', 'pin', 'extensions', 'lock']) await main((n, a) => n.act(a), a);
await ui(`for (const [t, m] of [['go', { text: 'apen.test' }], ['menu-marks', {}], ['mark', { i: 0 }], ['menu-tab', { id: ${await main((n, id) => n.state().tabs.find((t) => t.room === id).id, jobb)} }], ['newroom', {}], ['keyed', {}], ['menu-extensions', {}], ['find', { text: 'hemmelig' }]]) window.app.send(t, m)`);
await ui(`window.app.send('tab', { id: ${await main((n, id) => n.state().tabs.find((t) => t.room === id).id, jobb)} })`);
await sleep(400);
check('hurtigtaster og knapper åpner ingenting', (await lock()) && (await url()) === undefined && (await tabsNow()) === count && !(await main((n) => n.state().win.isFullScreen())) && !(await shown()).includes('hemmelig'));
check('adressefeltet foreslår ikke noe derfra', !JSON.stringify(await ui('suggest("hemmelig", true)')).includes('hemmelig.test'));
for (const m of ['menu-main', 'menu-rooms']) {
  await ui(`window.app.send('${m}', { x: 5, y: 5 })`); await until(() => ui('!!document.querySelector(".menu")'));
  check(`${m} viser ikke noe fra området`, !(await ui('document.querySelector("#menus").textContent')).includes('hemmelig') && !(await ui('document.querySelector("#menus").textContent')).includes('Historikk'));
  await ui('Menus.close(true)'); await sleep(150);
}
await main((n) => n.act('secret'));
await until(async () => (await room()) === 2 ** 32 - 1);
await until(() => page('document.readyState === "complete"')); await sleep(300);
check('inkognito viser ikke bokmerkene til et låst område', !(await shown()).includes('hemmelig') && !JSON.stringify(await ui('suggest("hemm", true)')).includes('hemmelig'));
await main((n) => n.endSecret());
check('når inkognito lukkes, er låsen der igjen', await until(async () => !!(await lock())));

// Sider som lever videre bak låsen
const before = seen.length;
await main((n, id) => { const t = n.state().tabs.find((t) => t.room === id && t.wc); t.wc.mainFrame.executeJavaScript('Notification.requestPermission().then((r) => { window.varsel = r }); window.vindu = window.open("https://hemmelig.test/popup"); location.href = "/fil"', true).catch(() => {}); }, jobb);
await sleep(1200);
check('en side bak låsen får ikke hente filer eller vise seg', (await lock()) && !(await ui('!document.querySelector("#box").hidden')) && (await main((n, id) => n.state().net.downloads.list(id).length, jobb)) === 0 && !(await shown()).includes('hemmelig'), seen.slice(before));
check('siden er uten lyd', await main((n, id) => n.state().tabs.filter((t) => t.room === id && t.wc).every((t) => t.wc.isAudioMuted()), jobb));
await main((_, __, e) => e.app.emit('second-instance', {}, ['nattugle', 'https://utenfra.test/'], '/'));
await sleep(600);
check('en lenke utenfra venter bak låsen', (await lock()) && !seen.some((x) => x.startsWith('utenfra.test')) && (await main((n) => n.state().tabs.some((t) => t.url === 'https://utenfra.test/'))));

// Åpne
await type('0000');
check('feil PIN åpner ikke', (await lock())?.error === 'Feil PIN. Prøv igjen.' && await isShut(jobb), await lock());
await type('4826');
check('riktig PIN åpner, og lenken utenfra vises', await until(async () => !(await lock()) && (await url()) === 'https://utenfra.test/') && !(await isShut(jobb)), await url());
check('fanene er tilbake', await until(async () => (await shown()).includes('hemmelig.test')));
check('lyden er på igjen', await main((n, id) => n.state().tabs.filter((t) => t.room === id && t.wc).every((t) => !t.wc.isAudioMuted()), jobb));

// Lås med en gang, og når det ikke er brukt
await main((n) => { n.machine.idle = 0; n.state().win.focus(); });
await main((n) => n.act('fullscreen')); await sleep(500);
await main((n) => n.act('lock'));
check('hurtigtasten låser med en gang, også i fullskjerm', await until(async () => !!(await lock())) && await until(() => ui('!document.body.classList.contains("full")')));
await type('4826'); await until(async () => !(await lock()));
await set('lock_leave', false);
await main((n) => n.goRoom(0));
check('kan slå av at det låses når man går', !(await isShut(jobb)));
await main((n, id) => { n.used.set(id, Date.now() - 14 * 60e3); n.lockUnused(); }, jobb);
check('ikke låst før tiden er ute', !(await isShut(jobb)));
await main((n, id) => { n.used.set(id, Date.now() - 16 * 60e3); n.lockUnused(); }, jobb);
check('låses når det ikke er brukt på en stund', await isShut(jobb));
await main((n, id) => n.goRoom(id), jobb); await type('4826'); await until(async () => !(await lock()));
page('confirm("hemmelig?")').catch(() => {});
await until(() => ui('!document.querySelector("#box").hidden'));
await main((_, __, e) => e.powerMonitor.emit('lock-screen'));
check('låses når PC-en låses, også med en boks åpen', await until(async () => !!(await lock())) && await until(async () => !(await shown()).includes('hemmelig')), (await shown()).match(/.{60}hemmelig.{30}/)?.[0]);
await set('lock_leave', true);

// Mange feil
for (let i = 0; i < 5; i++) await type('111' + i);
check('etter fem feil må man vente', /Prøv igjen om (30|29|28) sekunder/.test((await lock()).error) && (await lock()).off, await lock());
await ui(`window.app.send('unlock', { code: '4826' })`); await sleep(500);
check('riktig PIN hjelper ikke i ventetiden', await isShut(jobb));

// Omstart
const quit = async () => { await main((n) => { setTimeout(() => n.state().win.close(), 50); }).catch(() => {}); await Promise.race([app.gone, sleep(8000)]); app.kill(); };
await quit(); seen.length = 0;
await start();
check('låst etter omstart, og ventetiden gjelder fortsatt', await until(async () => (await lock())?.off) && !(await shown()).includes('hemmelig'), await lock());
check('ingen side fra området er lastet', !seen.some((x) => x.startsWith('hemmelig')), seen);
await main((n, id) => n.op('lock_tried', { id, tries: 5, time: Date.now() - 31e3 }), jobb);
await main((n) => n.settingsChanged());
await until(async () => !(await lock()).off);
await type('4826');
check('åpner igjen etter ventetiden, med fanen fra sist', await until(async () => !(await lock()) && (await url())?.includes('.test/')), await url());

// Endre og fjerne
await main((n) => n.act('rooms')); await until(() => page('document.querySelectorAll(".room").length === 2'));
await page(`${row}.querySelector('[data-f^=l]').click()`);
await fill('lnow', '9999'); await fill('lcode', 'kattepus æøå'); await fill('lagain', 'kattepus æøå'); await page('document.querySelector(".lock").requestSubmit()');
check('kan ikke byttes uten den gamle koden', await until(async () => (await error()).includes('er feil')), await error());
await fill('lnow', '4826'); await page('document.querySelector(".lock").requestSubmit()');
check('kan byttes til et passord', await until(() => main((n, id) => n.settings().rooms.find((r) => r.id === id).lock === 'passord', jobb)));
await main((n) => n.act('lock')); await until(async () => !!(await lock()));
await type('4826'); check('den gamle PIN-en virker ikke lenger', await isShut(jobb));
await type('kattepus æøå'); check('passordet virker', await until(async () => !(await isShut(jobb))));
await main((n) => n.act('rooms')); await until(() => page('document.querySelectorAll(".room").length === 2')); await sleep(200);
await page(`${row}.querySelector('[data-f^=l]').click()`); await fill('lnow', 'kattepus æøå'); await page(`${button('Fjern låsen')}.click()`);
check('låsen kan fjernes', await until(() => main((n, id) => !n.settings().rooms.find((r) => r.id === id).lock, jobb)));

// Glemt koden
await page(`${row}.querySelector('[data-f^=l]').click()`); await fill('lcode', '4826'); await fill('lagain', '4826'); await page('document.querySelector(".lock").requestSubmit()');
await until(() => main((n, id) => n.settings().rooms.find((r) => r.id === id).lock === 'pin', jobb));
await main((n) => n.act('lock')); await until(async () => !!(await lock()));
await ui('document.querySelector("#lockforgot").click()'); await until(() => ui('!document.querySelector("#box").hidden')); await shot('glemt');
await answer(false);
check('Avbryt sletter ingenting', (await isShut(jobb)) && !!(await lock()));
await ui('document.querySelector("#lockforgot").click()'); await answer(true);
check('glemt kode: området slettes med alt i', await until(() => main((n, id) => n.settings().rooms.length === 1 && !n.state().tabs.some((t) => t.room === id) && !n.op('marks', { room: id }).length && !n.passwords.all(id).list.length, jobb)) && (await room()) === 0);
// Også når det er det eneste
await main((n) => n.act('rooms')); await until(() => page('document.querySelectorAll(".room").length === 1')); await sleep(200);
await page('document.querySelector("[data-f^=l]").click()'); await fill('lcode', '4826'); await fill('lagain', '4826'); await page('document.querySelector(".lock").requestSubmit()');
await until(() => main((n) => n.settings().rooms[0].lock === 'pin'));
await main((n) => n.act('lock')); await until(async () => !!(await lock()));
await ui('document.querySelector("#lockforgot").click()'); await answer(true);
check('det eneste området byttes ut med et nytt og tomt', await until(async () => !(await lock()) && (await url()) === 'nattugle://app/start') && (await main((n) => n.settings().rooms.length === 1 && n.settings().rooms[0].id !== 0 && n.state().tabs.length === 1)), await main((n) => n.settings().rooms));
check('knappene i verktøylinjen virker igjen', await ui('!document.querySelector("#address").disabled && !document.querySelector("#new").disabled'));
await quit(); web.close();
console.log(bad ? `${bad} feil` : 'Alt bestått');
process.exit(bad ? 1 : 0);
