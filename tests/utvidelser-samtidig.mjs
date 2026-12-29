// Flere utvidelser på en gang, der én tegner ikonet sitt mens den starter. Det kunne låse bakgrunnsdelen for godt:
// motoren holder en lås mens skriptet kjører, og laster resten av utvidelsene i den samme prosessen. Kjør: node tests/utvidelser-samtidig.mjs
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { launch } from './styr.mjs';

const ROUNDS = +(process.argv[2] || 5);
let bad = 0;
const check = (name, ok, extra = '') => { console.log(ok ? 'ok  ' : 'FEIL', name, ok ? '' : JSON.stringify(extra)); if (!ok) bad++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const data = mkdtempSync(path.join(tmpdir(), 'nattugle-')), list = [];

// Id-en følger av nøkkelen. Den som tegner, er først i alfabetet, så de andre lastes etter den.
function add(first, manifest, files = {}) {
  let key, id;
  do { key = randomBytes(64); id = [...createHash('sha256').update(key).digest().subarray(0, 16).toString('hex')].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join(''); } while (!first.includes(id[0]));
  const dir = path.join(data, 'utvidelser', id, '1');
  mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries({ 'manifest.json': JSON.stringify({ manifest_version: 3, version: '1', key: key.toString('base64'), ...manifest }), ...files })) writeFileSync(path.join(dir, name), text);
  list.push({ id, version: '1', on: true, name: manifest.name });
  return id;
}
const id = add('ab', { name: 'Tegner', action: {}, permissions: ['storage'], background: { service_worker: 'sw.js' } }, { 'sw.js': `console.log('i gang');
const c = new OffscreenCanvas(8, 8), g = c.getContext('2d'), ut = {};
g.fillRect(0, 0, 2, 8); g.fillStyle = '#0a0'; g.save(); g.translate(2, 0); g.fillStyle = '#00f'; g.fillRect(0, 0, 2, 8); g.restore(); g.fillRect(4, 0, 4, 8);
g.font = '20px sans-serif'; ut.skrift = g.font; g.fillText('', 0, 0);
const d = new OffscreenCanvas(8, 8), h = d.getContext('2d'); h.drawImage(c, 0, 0);
const bilde = h.getImageData(0, 0, 8, 8), rad = (b) => [0, 3, 6].map((x) => [...b.data.slice(x * 4, x * 4 + 4)].join()).join(' ');
chrome.action.setIcon({ imageData: { 8: bilde } });
console.log('ferdig');
ut.slags = g instanceof OffscreenCanvasRenderingContext2D && g.canvas === c;
c.convertToBlob().then(createImageBitmap).then((b) => { h.clearRect(0, 0, 8, 8); h.drawImage(b, 0, 0); ut.fil = rad(h.getImageData(0, 0, 8, 8)); });
setTimeout(() => { ut.straks = rad(bilde); h.clearRect(0, 0, 8, 8); ut.tom = rad(h.getImageData(0, 0, 8, 8)); g.fillRect(0, 0, 8, 8); ut.etter = rad(g.getImageData(0, 0, 8, 8)); }, 100);
setTimeout(() => console.log('UT ' + JSON.stringify(ut)), 600);` });
for (let i = 0; i < 6; i++) add('op', { name: 'Nabo ' + i, host_permissions: Array.from({ length: 1500 }, (_, n) => `https://side${n}.test/*`) });
writeFileSync(path.join(data, 'utvidelser', 'liste.json'), JSON.stringify(list));
writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ welcomed: true, restore: true }));

const app = launch([...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), '--password-store=basic'], { NATTUGLE_DATA: data, LOCALAPPDATA: path.join(data, 'tom'), APPDATA: path.join(data, 'tom') });
const look = () => app.main((n, id) => {
  const ses = n.state().net.room(0).session, S = (globalThis.S ||= { starts: 0, out: '', log: [], from: Date.now() }), t = n.state().tabs.find((x) => x.id === n.state().active);
  if (!S.on) { S.on = true; ses.serviceWorkers.on('running-status-changed', ({ runningStatus: s }) => { S.log.push(`${Date.now() - S.from} ${s}`); if (s === 'starting') S.starts++; }); ses.serviceWorkers.on('console-message', (_, m) => { S.log.push(`${Date.now() - S.from} ${m.message.slice(0, 40)}`); if (m.message.startsWith('UT ')) S.out = m.message.slice(3); }); }
  return { ...S, all: ses.extensions.getAllExtensions().length, icon: (t && n.ext.buttons(t).find((b) => b.id === id)?.icon) || '' };
}, id).catch(() => null);
async function until(f, ms) { for (const end = Date.now() + ms; ;) { const r = await look(); if (f(r) || Date.now() > end) return r; await sleep(50); } }
check('alle utvidelsene lastes', (await until((r) => r?.all >= list.length, 30000))?.all >= list.length);
await sleep(3000);

// Når de andre er lastet, får prosessen alle i én melding, og da låste den seg nesten hver gang.
const want = '0,0,0,255 0,0,255,255 0,170,0,255';
for (let n = 1; n <= ROUNDS; n++) {
  await app.main(async (n, id) => { await n.ext.toggle(id, false); Object.assign(globalThis.S, { out: '', starts: 0, log: [], from: Date.now() }); await n.ext.toggle(id, true); }, id);
  const r = await until((x) => x?.out, 14000), u = JSON.parse(r?.out || '{}');
  check(`bakgrunnsdelen kommer i gang på første forsøk, runde ${n}`, r?.out && r.starts === 1, r);
  if (n > 1) continue;
  check('tegningene blir som skrevet', u.straks === want && u.fil === want && u.tom === '0,0,0,0 0,0,0,0 0,0,0,0', u);
  check('og lerretet virker som vanlig etterpå', u.etter === '0,170,0,255 0,170,0,255 0,170,0,255' && u.skrift === '20px sans-serif' && u.slags, u);
  check('knappen får ikonet', r.icon.startsWith('data:image/png'), r.icon.slice(0, 80));
}
app.kill(); await app.gone;
console.log(bad ? `${bad} feil` : 'Alt bestått');
process.exit(bad ? 1 : 0);
