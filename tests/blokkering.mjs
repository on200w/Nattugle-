// Prøver at blokkeringen holder på ekte sider, uten og med utvidelser, og etter at listene er hentet på nytt. Trenger nett.
// Kjør: node tests/blokkering.mjs
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url), { _electron } = createRequire(process.env.PW || import.meta.url)('playwright');
const dir = mkdtempSync(path.join(tmpdir(), 'nattugle-')), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, ms = 15000) { const end = Date.now() + ms; for (;;) { let v; try { v = await f(); } catch {} if (v || Date.now() > end) return v; await sleep(200); } }
mkdirSync(path.join(dir, 'data'), { recursive: true });
writeFileSync(path.join(dir, 'data', 'settings.json'), JSON.stringify({ welcomed: true, forget_sites: false }));
const app = await _electron.launch({ executablePath: require('electron'), args: [path.resolve(import.meta.dirname, '../app')], env: { ...process.env, NODE_OPTIONS: '', NATTUGLE_DATA: path.join(dir, 'data'), LOCALAPPDATA: dir, APPDATA: dir, NATTUGLE_TEST: '1' } });
app.process().stderr.on('data', (d) => { if (/Kjernen|Error:/.test(d)) console.log('   |', String(d).trim().slice(0, 400)); });
const main = (f, arg) => app.evaluate((e, [src, x]) => new Promise((ok, no) => { setTimeout(async () => { try { ok(await (0, eval)(`(${src})`)(globalThis.nattugle, x, e)); } catch (err) { no(err); } }); }), [f.toString(), arg]);
const page = (code) => main((n, c) => n.state().tabs.find((t) => t.id === n.state().active).wc.executeJavaScript(c, true), code);
await until(() => main((n) => !!n.state().tabs.length));
await main((_, __, e) => { e.dialog.showMessageBox = async () => ({ response: 0 }); });
let bad = 0;
const SITES = ['https://www.youtube.com/watch?v=Jhg45kqunuE', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.vg.no/', 'https://www.dagbladet.no/'];
async function round(what) {
  for (const u of SITES) {
    await main((n, x) => { n.open(x); }, u);
    await until(() => page(`document.readyState!=='loading'&&location.href.startsWith(${JSON.stringify(new URL(u).origin)})`), 20000);
    await sleep(2500);
    const r = await page(`(async()=>{const net=await Promise.all(['https://securepubads.g.doubleclick.net/pagead/x.js','https://googleads.g.doubleclick.net/pagead/id','https://www.google-analytics.com/collect'].map((u)=>fetch(u,{mode:'no-cors'}).then(()=>1,()=>0)));const y=window.ytInitialPlayerResponse;return {skript:navigator.globalPrivacyControl===true,sluppet:net.join(''),annonser:y?!!(y.adPlacements||y.playerAds||y.adSlots):null}})()`).catch((e) => ({ feil: String(e).slice(0, 200) }));
    const count = await main((n) => { const t = n.state().tabs.find((x) => x.id === n.state().active); return t.blocked ?? t.total ?? null; });
    const ok = r.skript && r.sluppet === '000' && !r.annonser;
    if (!ok) bad++;
    console.log(ok ? 'ok  ' : 'FEIL', what, u, JSON.stringify(r), 'stoppet:', count);
    await main((n) => n.close(n.state().active));
  }
}
await round('ny profil');
await sleep(18000);
await round('ferske lister');
for (const [name, id] of [['SponsorBlock', 'mnjggcdmjocbbbhaepdhchncahnbgone'], ['Return YouTube Dislike', 'gebbhagfogifgggkldgodflihgfeippi'], ['Bitwarden', 'nngceckbapebfimnlniiiahkandclblb'], ['Stylus', 'clngdbkpkpeebahjckkjfobafhncgmne']]) {
  console.log('installerer', name, await main((n, i) => n.ext.install(i, 0), id));
  await sleep(2500);
  await round(`med ${name}`);
}
console.log(bad ? `FEIL ${bad}` : 'Alt bestått');
await Promise.race([app.close().catch(() => {}), sleep(8000)]);
process.exit(bad ? 1 : 0);
