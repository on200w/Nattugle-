// Installerer kjente utvidelser fra det ekte Chrome Nettmarked og skriver hva som virker. Trenger nett.
// Resultatet avhenger av andres tjenester, så feil her stopper ikke byggingen. Kjør: node tests/nettmarked.mjs
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url), { _electron } = createRequire(process.env.PW || import.meta.url)('playwright');
const dir = mkdtempSync(path.join(tmpdir(), 'nattugle-')), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, ms = 15000) { const end = Date.now() + ms; for (;;) { let v; try { v = await f(); } catch {} if (v || Date.now() > end) return v; await sleep(200); } }
const LIST = [
  ['Dark Reader', 'eimadpbcbfnmbkopoojfekhnkhdbieeh'], ['Bitwarden', 'nngceckbapebfimnlniiiahkandclblb'], ['uBlock Origin Lite', 'ddkjiahejlhfcafbddmgiahcphecmpfh'], ['SponsorBlock', 'mnjggcdmjocbbbhaepdhchncahnbgone'], ['Tampermonkey', 'dhdgffkkebhmkfjojejmpbldmpobfkfo'],
  ['Google Oversetter', 'aapbdbdomjkkjkaonfhkkikfgjllcleb'], ['LanguageTool', 'oldceeleldhonbafppcapldpdifcinji'], ['Return YouTube Dislike', 'gebbhagfogifgggkldgodflihgfeippi'], ['1Password', 'aeblfdkhhhdcdjpifhhbdiojplfjncoa'], ['React Developer Tools', 'fmkadmapgofadopljbjfkapdkoienihi'],
];
mkdirSync(path.join(dir, 'data'), { recursive: true });
writeFileSync(path.join(dir, 'data', 'settings.json'), JSON.stringify({ welcomed: true, forget_sites: false }));
const app = await _electron.launch({ executablePath: require('electron'), args: [path.resolve(import.meta.dirname, '../app')], env: { ...process.env, NODE_OPTIONS: '', NATTUGLE_DATA: path.join(dir, 'data'), LOCALAPPDATA: dir, APPDATA: dir, NATTUGLE_TEST: '1' } });
app.process().stderr.on('data', (d) => { if (/Error/.test(d)) console.log('   |', String(d).trim().replace(/\s+/g, ' ').slice(0, 400)); });
let where = 'start', pid = 0;
/** Skriver hvor i motoren hovedprosessen står, med symbolene fra Electron. */
function stack() {
  const cdb = 'C:\\Program Files (x86)\\Windows Kits\\10\\Debuggers\\x64\\cdb.exe';
  console.log(pid, spawnSync('tasklist', ['/fi', 'imagename eq electron.exe'], { encoding: 'utf8' }).stdout);
  if (!existsSync(cdb)) return console.log('uten cdb');
  const r = spawnSync(cdb, ['-pv', '-p', String(pid), '-y', `srv*${path.join(dir, 'sym')}*https://symbols.electronjs.org*https://msdl.microsoft.com/download/symbols`, '-c', '.lines -d; .echo START; ~0kc 60; ~*kc 30; .echo SLUTT; q'], { encoding: 'utf8', timeout: 8 * 60e3, maxBuffer: 1e8 });
  console.log(String(r.stdout).slice(0, 90000), r.stderr?.slice(-2000), r.error || '');
}
app.process().once('exit', (c) => { console.log(`FEIL nettleseren avsluttet med ${c} ved: ${where}`); process.exit(1); });
const raw = (f, arg) => app.evaluate((e, [src, x]) => new Promise((ok, no) => { setTimeout(async () => { try { ok(await (0, eval)(`(${src})`)(globalThis.nattugle, x, e)); } catch (err) { no(err); } }); }), [f.toString(), arg]);
// Svarer den ikke, har motoren frosset eller krasjet. Da er det bedre å si hvor enn å vente.
const main = async (f, arg) => {
  const slow = setTimeout(() => { console.log(`FEIL nettleseren svarte ikke ved: ${where}`); stack(); process.exit(1); }, 45e3);
  try { return await raw(f, arg); } catch (e) { await sleep(1500); throw e; } finally { clearTimeout(slow); }
};
const page = (code) => main((n, c) => n.state().tabs.find((t) => t.id === n.state().active).wc.executeJavaScript(c, true), code);
await until(() => main((n) => !!n.state().tabs.length));
await main((n, _, e) => {
  globalThis.asked = []; globalThis.said = [];
  e.dialog.showMessageBox = async (_, o) => { globalThis.asked.push(o); return { response: 0 }; };
  e.session.defaultSession.serviceWorkers.on('console-message', (_, d) => { if (d.level >= 2) globalThis.said.push(`${d.sourceUrl.split('/').slice(2, 3)}: ${d.message}`.slice(0, 300)); });
});

if (process.env.JAKT) {
  pid = await main(() => process.pid);
  for (let k = 1, end = Date.now() + 5 * 60e3; Date.now() < end; k++) for (const [name, id] of LIST.slice(8)) {
    where = `${name} hentes, runde ${k}`;
    const r = await main((n, i) => n.ext.install(i, 0), id);
    console.log(where, r);
    if (r !== 'ok') { await sleep(3000); continue; }
    await sleep(name === '1Password' ? 3000 : 300);
    where = `${name} klikkes, runde ${k}`;
    await main((n) => { n.open('https://example.com/'); });
    await sleep(1500);
    await main((n, i) => { const t = n.state().tabs.find((y) => y.id === n.state().active); n.ext.click(i, t, { x: 900, y: 5, w: 32, h: 32 }); }, id).catch(() => {});
    await sleep(name === '1Password' ? 5000 : 300);
    await main((n, _, e) => e.BrowserWindow.getAllWindows().forEach((w) => w.destroy()));
    where = `${name} slås av, runde ${k}`;
    await main((n, i) => n.ext.toggle(i, false), id);
    where = `${name} fjernes, runde ${k}`;
    if (name !== '1Password') for (const [, i] of LIST.slice(8)) await main((n, y) => n.ext.remove(y), i);
  }
  process.exit(0);
}

console.log('== siden i nettmarkedet');
await main((n, id) => n.go(`https://chromewebstore.google.com/detail/dark-reader/${id}`), LIST[0][1]);
const buttons = 'JSON.stringify([...document.querySelectorAll("button")].map((b)=>(b.disabled?"(av) ":"")+b.innerText.trim()).filter((t)=>t.length>2).slice(0,25))';
await until(() => page('/dark reader/i.test(document.title)'), 30000);
await sleep(4000);
console.log(await page('document.title'), await page(buttons));
const pressed = await page('(()=>{const b=[...document.querySelectorAll("button")].find((b)=>/^(legg til|add to|get)/i.test(b.innerText.trim())&&!b.disabled);b?.click();return b?.innerText||""})()');
console.log('trykket på:', pressed, '| installert:', !!(await until(() => main((n, id) => n.ext.has(id), LIST[0][1]), 30000)));
await sleep(2000);
console.log('knappene etterpå:', await page(buttons));

for (const [name, id] of LIST) {
  where = name;
  console.log(`== ${name}`);
  console.log('installasjon:', await main((n, i) => n.ext.install(i, 0), id));
  const x = await main((n, i) => n.ext.shown().find((y) => y.id === i), id);
  if (!x) continue;
  console.log(x.name, x.version, '| tillatelser:', x.allowed.join('; '), x.blocks ? '| blokkerer selv' : '', x.icon ? '' : '| uten ikon', x.error ? '| LASTES IKKE' : '');
  await sleep(4000);
  // Mange åpner en velkomstside. Vinduet prøves på en vanlig nettside.
  await main((n) => n.open('https://example.com/'));
  await until(() => page('document.readyState==="complete"&&location.host==="example.com"'));
  await sleep(1500);
  await main((n, i) => { const t = n.state().tabs.find((y) => y.id === n.state().active); n.ext.click(i, t, { x: 900, y: 5, w: 32, h: 32 }); }, id).catch((e) => console.log('klikk:', e.message.slice(0, 200)));
  await sleep(5000);
  console.log('vindu:', JSON.stringify(await main((n, _, e) => Promise.all(e.BrowserWindow.getAllWindows().map(async (w) => [w.isVisible(), w.getBounds().width, w.getBounds().height, (await w.webContents.executeJavaScript('document.body.innerText')).replace(/\s+/g, ' ').slice(0, 250)])))));
  await main((n, _, e) => e.BrowserWindow.getAllWindows().forEach((w) => w.destroy()));
  if (name === 'Dark Reader') console.log('mørk side:', await page('document.documentElement.dataset.darkreaderMode+" "+getComputedStyle(document.body).backgroundColor'));
  console.log('feil:', JSON.stringify([...new Set(await main(() => globalThis.said.splice(0)))].slice(0, 8)));
  await main((n, i) => n.ext.toggle(i, false), id);
}
console.log('== slår alle av og på');
for (let k = 0; k < 6; k++) {
  for (const [name, id] of LIST) { where = `${name} av og på, runde ${k}`; await main((n, i) => n.ext.toggle(i, true), id); }
  await main((n) => { n.open('https://example.com/'); });
  await sleep([200, 1500, 5000][k % 3]);
  for (const [name, id] of LIST) { where = `${name} av, runde ${k}`; await main((n, i) => n.ext.toggle(i, false), id); }
}
where = 'oppdatering';
console.log('== oppdatering:', await main((n) => n.ext.update().catch((e) => String(e))));
app.process().removeAllListeners('exit');
await Promise.race([app.close().catch(() => {}), sleep(8000)]);
process.exit(0);
