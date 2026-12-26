// Prøver hopp over sponsede deler på ekte YouTube, med en video SponsorBlock kjenner. Trenger nett.
// Resultatet avhenger av andres tjenester, så feil her stopper ikke byggingen. Kjør: node tests/youtube.mjs
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url), { _electron } = createRequire(process.env.PW || import.meta.url)('playwright');
const dir = mkdtempSync(path.join(tmpdir(), 'nattugle-')), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, ms = 15000) { const end = Date.now() + ms; for (;;) { let v; try { v = await f(); } catch {} if (v || Date.now() > end) return v; await sleep(300); } }
const found = [];
for (const hex of ['0a1b', '1c2d', '2e3f', '4a5b', '7c8d']) {
  const r = await fetch(`https://sponsor.ajay.app/api/skipSegments/${hex}?categories=${encodeURIComponent('["sponsor"]')}`);
  if (r.ok) for (const v of await r.json()) for (const s of v.segments) if (s.actionType === 'skip' && s.segment[0] > 20 && s.videoDuration > 120) found.push({ id: v.videoID, votes: s.votes, segment: s.segment, length: s.videoDuration });
}
found.sort((a, b) => b.votes - a.votes);
found.unshift({ id: 'Jhg45kqunuE', votes: 0, segment: [62, 79], length: 793 }); // prøvd for hånd
console.log('videoer:', JSON.stringify(found.slice(0, 6)));
mkdirSync(path.join(dir, 'data'), { recursive: true });
writeFileSync(path.join(dir, 'data', 'settings.json'), JSON.stringify({ welcomed: true, sponsorblock: true, forget_sites: false }));
const app = await _electron.launch({ executablePath: require('electron'), args: [path.resolve(import.meta.dirname, '../app')], env: { ...process.env, NODE_OPTIONS: '', NATTUGLE_DATA: path.join(dir, 'data'), LOCALAPPDATA: dir, APPDATA: dir, NATTUGLE_TEST: '1' } });
const main = (f, arg) => app.evaluate((e, [src, x]) => new Promise((ok, no) => { setTimeout(async () => { try { ok(await (0, eval)(`(${src})`)(globalThis.nattugle, x, e)); } catch (err) { no(err); } }); }), [f.toString(), arg]);
const page = (code) => main((n, c) => n.state().tabs.find((t) => t.id === n.state().active).wc.executeJavaScript(c, true), code);
await until(() => main((n) => !!n.state().tabs.length));
let good = false;
for (const v of found.slice(0, 6)) {
  await main((n, id) => { n.go(`https://www.youtube.com/watch?v=${id}`); }, v.id);
  await until(() => page(`location.search.includes(${JSON.stringify(v.id)})&&document.querySelector('#movie_player video')?.duration>0`), 20000);
  const state = await page(`(()=>{const p=document.querySelector('#movie_player'),v=p?.querySelector('video'),b=p?.querySelector('.ytp-progress-bar');return {tittel:document.title,side:location.href,spiller:p?.className,lengde:v?.duration,feil:p?.querySelector('.ytp-error')?.innerText,linje:b&&[b.offsetWidth,b.offsetHeight]}})()`);
  console.log(v.id, JSON.stringify(state));
  // På byggemaskiner lar YouTube ofte være å sende videoen. Da settes lengden for hånd, så merkene likevel prøves på den ekte spilleren.
  const faked = !(state.lengde > 0);
  if (faked) await page(`(()=>{const v=document.querySelector('#movie_player video');let at=${v.segment[0] - 1};Object.defineProperty(v,'duration',{get:()=>${v.length}});Object.defineProperty(v,'currentTime',{get:()=>at,set:(x)=>{at=x}});document.querySelector('#movie_player').seekTo=(x)=>{at=x}})()`);
  const marks = await until(() => page(`(()=>{const l=[...document.querySelectorAll('.nattugle-sponsor>i')].map((i)=>{const r=i.getBoundingClientRect(),b=i.closest('.ytp-progress-bar').getBoundingClientRect();return {fra:(r.left-b.left)/b.width,til:(r.right-b.left)/b.width,h:r.height,linje:b.height,farge:getComputedStyle(i).backgroundColor}});return l.length&&l})()`), 10000);
  console.log('merker:', JSON.stringify(marks), 'ventet:', v.segment.map((s) => s / v.length));
  if (!marks) continue;
  await page(`document.querySelector('#movie_player video').play().catch(()=>{});document.querySelector('#movie_player video').currentTime=${v.segment[0] - 1}`);
  if (faked) await page(`(()=>{const v=document.querySelector('#movie_player video');v.currentTime=${v.segment[0] + 1};v.dispatchEvent(new Event('timeupdate'))})()`);
  const at = await until(() => page(`(()=>{const t=document.querySelector('#movie_player video').currentTime;return t>=${v.segment[1] - 1}&&t})()`), 20000);
  console.log('hoppet til:', at, faked ? '(lengden satt for hånd)' : '', 'ventet:', v.segment[1]);
  const shot = await main(async (n) => { const t = n.state().tabs.find((x) => x.id === n.state().active); return (await t.wc.capturePage()).resize({ width: 900 }).toJPEG(60).toString('base64'); });
  console.log(`BILDE ${shot}`);
  if (at) { good = true; break; }
}
// Utvidelsen fra nettmarkedet, slik velkomstsiden anbefaler. Da skal Nattugle ikke hoppe selv.
await main((n, _, e) => { e.dialog.showMessageBox = async () => ({ response: 0 }); n.act('welcome'); });
await until(() => page("!!document.querySelector('#exts button')"));
await page("document.querySelector('#exts button').click()");
const have = await until(() => page("document.querySelector('#exts button').textContent==='Installert'"), 40000);
console.log(have ? 'ok   SponsorBlock installeres fra velkomstsiden' : 'FEIL SponsorBlock ble ikke installert', await page('location.href'));
await sleep(3000);
console.log('siden er fortsatt velkomsten:', await page('location.href'));
await main((n) => { n.open('https://www.youtube.com/watch?v=Jhg45kqunuE'); });
await sleep(15000);
const ext = await page("({egne:document.querySelectorAll('.nattugle-sponsor').length,deres:document.querySelectorAll('#previewbar').length,knapper:document.querySelectorAll('[id*=SponsorBlock i],[id*=sponsorblock i],.playerButton').length})");
console.log('med utvidelsen:', JSON.stringify(ext));
if (!have || ext.egne) good = false;
console.log(good ? 'Alt bestått' : 'FEIL ikke bekreftet på YouTube');
await Promise.race([app.close().catch(() => {}), sleep(8000)]);
process.exit(good ? 0 : 1);
