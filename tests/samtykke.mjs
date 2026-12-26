// Åpner kjente nettsteder og skriver hvilke som fortsatt viser en boks om informasjonskapsler. Trenger nett.
// Resultatet avhenger av andres sider, så funn her stopper ikke byggingen. Kjør: node tests/samtykke.mjs
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url), { _electron } = createRequire(process.env.PW || import.meta.url)('playwright');
const dir = mkdtempSync(path.join(tmpdir(), 'nattugle-')), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SITES = `www.vg.no www.nrk.no www.dagbladet.no www.aftenposten.no www.tv2.no e24.no www.nettavisen.no www.finn.no www.yr.no www.komplett.no www.elkjop.no www.power.no
www.oda.com www.clasohlson.com/no www.ikea.com/no/no www.xxl.no www.zalando.no www.hm.com/no_no www.dnb.no www.nav.no www.vy.no www.sas.no www.norwegian.no www.prisjakt.no www.apotek1.no www.vinmonopolet.no
www.telenor.no www.posten.no www.skatteetaten.no www.helsenorge.no www.matprat.no www.bbc.com www.theguardian.com stackoverflow.com www.booking.com www.spotify.com/no`.split(/\s+/);
mkdirSync(path.join(dir, 'data'), { recursive: true });
writeFileSync(path.join(dir, 'data', 'settings.json'), JSON.stringify({ welcomed: true, forget_sites: false }));
const app = await _electron.launch({ executablePath: require('electron'), args: [path.resolve(import.meta.dirname, '../app')], env: { ...process.env, NODE_OPTIONS: '', NATTUGLE_DATA: path.join(dir, 'data'), LOCALAPPDATA: dir, APPDATA: dir, NATTUGLE_TEST: '1' } });
const main = (f, arg) => app.evaluate((e, [src, x]) => new Promise((ok, no) => { setTimeout(async () => { try { ok(await (0, eval)(`(${src})`)(globalThis.nattugle, x, e)); } catch (err) { no(err); } }); }), [f.toString(), arg]);
await sleep(4000);

// Googles samtykkeside for Norge: svaret skal føre videre til butikken.
await main((n) => n.go('https://consent.google.com/m?continue=https://chromewebstore.google.com/&gl=NO&m=0&pc=cws&hl=no&src=1'));
await sleep(12000);
console.log('Google:', await main(async (n) => { const t = n.state().tabs.find((x) => x.id === n.state().active); return `${t.url.slice(0, 120)} | ${t.title} | ${(await t.wc.executeJavaScript('document.body.innerText')).replace(/\s+/g, ' ').slice(0, 160)}`; }));

// Bokser som ligger fast over siden og handler om informasjonskapsler.
const LOOK = `(() => { const out = []; const walk = (r) => { for (const e of r.querySelectorAll('*')) { if (e.shadowRoot) walk(e.shadowRoot); const s = getComputedStyle(e); if (s.position !== 'fixed' && s.position !== 'sticky' && e.localName !== 'dialog') continue;
  const b = e.getBoundingClientRect(), t = (e.innerText || '').replace(/\\s+/g, ' ').trim(); if (s.visibility === 'hidden' || s.display === 'none' || +s.opacity === 0 || b.width < 100 || b.height < 30 || b.bottom < 0 || b.top > innerHeight) continue;
  if (e.localName === 'iframe' && /consent|cmp|privacy|cookie/i.test(e.src + e.id)) out.push('iframe ' + e.id + ' ' + e.src.slice(0, 80));
  if (/cookie|informasjonskaps|samtykke|consent/i.test(t) && t.length < 6000) out.push((e.id || e.className || e.localName).toString().slice(0, 60) + ' | ' + t.slice(0, 120) + ' | knapper: ' + [...e.querySelectorAll('button,[role=button],a')].map((x) => (x.innerText || x.ariaLabel || '').trim()).filter(Boolean).slice(0, 8).join(' / ')); } }; walk(document); return out.slice(0, 2); })()`;
let left = 0;
for (let i = 0; i < SITES.length; i += 4) {
  const part = SITES.slice(i, i + 4);
  const ids = await main(async (n, l) => l.map((u) => { n.open('https://' + u); return n.state().active; }), part);
  await sleep(14000);
  for (const [k, u] of part.entries()) {
    const r = await main(async (n, [id, look]) => { const t = n.state().tabs.find((x) => x.id === id); return Promise.race([t.wc.executeJavaScript(look).then((l) => ({ l, title: t.title, scroll: 0 })), new Promise((ok) => setTimeout(ok, 4000, { l: ['svarte ikke'] }))]); }, [ids[k], LOOK]).catch((e) => ({ l: [String(e).slice(0, 120)] }));
    if (r.l.length) left++;
    console.log(r.l.length ? 'IGJEN' : 'ok   ', u, r.title ? `«${r.title.slice(0, 50)}»` : '', r.l.join('\n        '));
  }
  await main((n, l) => l.forEach((id) => n.close(id)), ids);
}
console.log(`${left} av ${SITES.length} viser fortsatt en boks`);
await app.close().catch(() => {});
process.exit(0);
