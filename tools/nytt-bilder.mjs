// Lager bildene på siden «Nytt i Nattugle» fra den ekte nettleseren. Trenger Linux med Xvfb, ImageMagick og ffmpeg, og ikke root.
// Et bilde til: legg det til nederst, kjør `node tools/nytt-bilder.mjs navn`, og sett navnet som tredje felt i src/nytt.json.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { launch } from '../tests/styr.mjs';

const only = process.argv.slice(2), root = path.resolve(import.meta.dirname, '..'), dir = mkdtempSync(path.join(tmpdir(), 'nytt-')), out = process.env.UT || path.join(root, 'app/nytt');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, ms = 10000) { const end = Date.now() + ms; for (;;) { let v; try { v = await f(); } catch {} if (v) return v; if (Date.now() > end) throw new Error('Kom aldri: ' + f); await sleep(60); } }
const DISPLAY = ':95', x = spawn('Xvfb', [DISPLAY, '-screen', '0', '1800x1240x24'], { stdio: 'ignore' });
process.once('exit', () => x.kill());
await sleep(800);
process.env.DISPLAY = DISPLAY;

const site = (title, text) => `<!doctype html><meta charset=utf-8><title>${title}</title><body style="margin:0;font:17px/1.6 system-ui;background:#f6f4ee;color:#23302a"><header style="height:170px;background:linear-gradient(160deg,#87b7a4,#2f6a55)"></header><main style="padding:26px 40px"><h1 style="margin:0 0 8px">${title}</h1><p>${text}`;
const inbox = `<!doctype html><meta charset=utf-8><title>Innboks</title><style>body{margin:0;font:14px/1.5 system-ui;background:#1c211f;color:#e6ebe8}p{margin:0;padding:12px 16px;border-bottom:1px solid #2e3532}b{display:block}.les{opacity:.6}</style><p><b>Biblioteket</b>Boken du venter på, er klar<p><b>Turlaget</b>Søndagens tur går til Vettakollen<p class=les><b>Kari</b>Takk for sist!<p class=les><b>Borettslaget</b>Dugnad lørdag klokken 11`;
const SITES = { 'mail.google.com': inbox, 'tur.test': site('Fjellturer', 'Ti turer for en lang helg, med kart og overnatting.'), 'mat.test': site('Oppskrifter', 'Suppe til kalde dager.'), 'nytt.test': site('Lokalavisen', 'Biblioteket holder søndagsåpent.') };
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${dir}/k.pem`, '-out', `${dir}/c.pem`, '-days', '2', '-subj', '/CN=nattugle'], { stdio: 'ignore' });
/** En stor fil som kommer sakte nok til at bildet rekkes, og kan hentes i deler. */
function film(q, r) {
  const total = 640e6, from = +(/^bytes=(\d+)/.exec(q.headers.range || '')?.[1] ?? 0), part = Buffer.alloc(4e5);
  let left = (+(/-(\d+)$/.exec(q.headers.range || '')?.[1] ?? total - 1) + 1) - from;
  r.writeHead(q.headers.range ? 206 : 200, { 'Content-Type': 'video/mp4', 'Content-Disposition': 'attachment', 'Content-Length': left, 'Accept-Ranges': 'bytes', ETag: '"film"', ...(q.headers.range && { 'Content-Range': `bytes ${from}-${from + left - 1}/${total}` }) });
  const t = setInterval(() => { r.write(part.subarray(0, Math.min(left, part.length))); left -= part.length; if (left <= 0) { clearInterval(t); r.end(); } }, 100);
  r.on('close', () => clearInterval(t));
}
const pin = createHash('sha256').update(execFileSync('openssl', ['pkey', '-pubout', '-outform', 'DER', '-in', `${dir}/k.pem`])).digest('base64');
const web = createServer({ key: readFileSync(`${dir}/k.pem`), cert: readFileSync(`${dir}/c.pem`) }, (q, r) => q.url.endsWith('.mp4') ? film(q, r) : q.url.endsWith('/feed/atom') ? r.writeHead(200, { 'Content-Type': 'application/atom+xml' }).end('<feed><fullcount>2</fullcount></feed>') : r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(SITES[q.headers.host.split(':')[0]] || '')).listen(0, '127.0.0.1');
await sleep(100);

const data = path.join(dir, 'data');
mkdirSync(data); mkdirSync(out, { recursive: true });
writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ welcomed: true, news: false }));
const app = launch(['--force-device-scale-factor=2', '--no-proxy-server', `--host-resolver-rules=MAP *:443 127.0.0.1:${web.address().port}`, `--ignore-certificate-errors-spki-list=${pin}`], { NATTUGLE_DATA: data, LOCALAPPDATA: dir, APPDATA: dir });
const { main } = app;
const ui = (code) => main((n, c) => n.state().ui.webContents.executeJavaScript(c), code);
const page = (code) => main((n, c) => { const s = n.state(); return s.tabs.find((t) => t.id === s.active).wc.executeJavaScript(c); }, code);
const url = () => main((n) => { const s = n.state(); return s.tabs.find((t) => t.id === s.active)?.url; });
const visit = async (u) => { await main((n, x) => n.go(x), u); await until(async () => (await url()) === u && (await page('document.readyState')) === 'complete'); await sleep(500); };
const open = async (u) => { await main((n) => n.act('newtab')); await sleep(300); await visit(u); };
const set = async (key, value) => { await main((n, [key, value]) => { n.op('set', { key, value }); n.settingsChanged(); }, [key, value]); await sleep(400); };
/** Utsnittet er i vanlige piksler og blir dobbelt så skarpt. */
async function save(name, [left, top, width, height]) {
  if (only.length && !only.includes(name)) return;
  await sleep(700);
  execFileSync('import', ['-window', 'root', '-crop', `${width * 2}x${height * 2}+${left * 2}+${top * 2}`, '+repage', `${dir}/${name}.png`]);
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', `${dir}/${name}.png`, '-vf', 'scale=1120:-1:flags=lanczos', '-quality', '82', path.join(out, `${name}.webp`)]);
}
const at = (sel) => ui(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()`);

await until(() => main((n) => n.state().tabs.length));
await main((n) => n.state().win.setBounds({ x: 0, y: 0, width: 900, height: 620 }));
await set('mode', 'dark');
await visit('https://tur.test/'); await open('https://mat.test/'); await open('https://nytt.test/');

await save('faner', [0, 0, 560, 280]);
await ui('document.querySelector(".tuckbtn").click()'); await sleep(500);
await save('skjulte-faner', [0, 0, 560, 280]);
await main((n) => { for (const x of [3, 4]) n.state().ui.webContents.sendInputEvent({ type: 'mouseMove', x, y: 300 }); }); await sleep(600);
await set('side_hide', false);

page("confirm('Vil du lagre endringene?')").catch(() => {});
await until(() => ui('!document.querySelector("#box").hidden'));
{ const [x, y, w, h] = await at('#boxtitle').then(() => ui('(() => { const b = document.querySelector("#boxyes"); let e = b; while (e.parentElement.id !== "box") e = e.parentElement; const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()')); await save('boks', [Math.max(0, Math.round(x + w / 2 - 280)), Math.max(0, Math.round(y + h / 2 - 125)), 560, 250]); }
await ui('document.querySelector("#boxno").click()'); await sleep(400);

await ui('window.app.send("menu-main", { x: 330, y: 44 })'); await sleep(500);
await save('meny', [180, 0, 560, 330]);
await ui(`[...document.querySelectorAll('.menu .item')].find((e) => e.textContent.startsWith('Om og hjelp')).dispatchEvent(new PointerEvent('pointermove'))`); await sleep(400);
await save('ryddig-meny', [25, 30, 640, 625]);
await ui('Menus.close(true)');

await main((n) => { const s = n.state(); n.activate(s.tabs[2].id); }); await sleep(300);
await main((n) => { const s = n.state(); globalThis.first = s.tabs[0].id; });
await ui(`window.app.send('menu-tab', { x: 5, y: 5, id: ${await main(() => globalThis.first)} })`); await sleep(300);
await ui(`(() => { const e = [...document.querySelectorAll('.menu .item')].find((e) => e.textContent.startsWith('Legg i dvale')); e.dispatchEvent(new PointerEvent('pointermove')); e.click(); })()`); await sleep(500);
await ui('Menus.close(true)');
await save('dvale', [0, 0, 560, 280]);

await main((n) => n.act('secret')); await sleep(1200);
await save('inkognito', [0, 0, 900, 420]);
await main((n) => n.goRoom(0)); await sleep(300);

const own = async (name, sel) => { await main((n, x) => n.act(x), name); await until(async () => (await url()).includes(name) && (await page('document.readyState')) === 'complete'); await sleep(700); await page(`document.querySelector('${sel}').scrollIntoView()`); await sleep(500); };
await own('extensions', '#popular');
await save('utvidelser', [0, 0, 900, 460]);
await own('settings', '#presets');
await save('fargesett', [0, 0, 900, 460]);
// Startsiden, med panelet der den tilpasses.
for (const [k, v] of [['start_link_list', [{ url: 'https://tur.test/', title: 'Fjellturer' }, { url: 'https://mat.test/', title: 'Oppskrifter' }, { url: 'https://nytt.test/', title: 'Lokalavisen' }]], ['start_tiles', 'cards'], ['start_hello', true], ['start_back', 'aurora'], ['start_count', false], ['start_marks', false], ['clock_style', 'flip'], ['side_tabs', false]]) await set(k, v);
await main((n) => n.open('nattugle://app/start')); await until(() => page('!!document.querySelector("#links")')); await sleep(500);
await page('openPanel()'); await sleep(400);
await save('startside', [0, 0, 900, 620]);
await page('show("klokke");document.querySelector(".clocks button[value=neon]").click();document.querySelectorAll("#panel h3")[4].scrollIntoView()'); await sleep(400);
await save('klokker', [0, 0, 900, 620]);
await set('side_tabs', true);
await visit('https://tur.test/');
await page(`location.href = 'https://tur.test/fjelltur.mp4'`).catch(() => {});
await main((n) => n.act('downloads')); await until(() => page('/deler/.test(document.body.textContent)')); await sleep(5000);
await ui('document.querySelector("#note .x")?.click()'); await sleep(600);
await save('nedlasting', [0, 0, 900, 300]);
await set('side_tabs', true);
{ const id = await main((n) => n.addRoom('Jobb', '#5b8def')); await main((n, id) => { n.goRoom(id); n.op('lock_set', { id, lock: 'pin scrypt 32768 8 1 AA== AA==' }); n.act('lock'); }, id); await until(() => ui('!document.querySelector("#lock").hidden')); await sleep(600); await ui('for (const x of [1, 2, 3, 4]) document.execCommand("insertText", false, x)'); }
await save('laas', [0, 0, 900, 510]);
await main((n) => n.goRoom(0)); await visit('https://tur.test/'); await main((n) => n.set('mail_width', 320));
await main((n) => n.set('mail', 'gmail')); await main((n) => n.act('mail')); await until(() => ui('!document.querySelector("#mail").hidden && document.querySelector(".mail .badge")?.textContent === "2"')); await sleep(1500);
await ui('document.querySelector("#note .x")?.click()'); await sleep(400);
await save('epost', [0, 0, 900, 420]);
app.kill(); await app.gone; web.close(); process.exit();
