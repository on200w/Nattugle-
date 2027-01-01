// MIDLERTIDIG: ser hva de ekte innloggingssidene gjør uten konto. Kjøres bare på grenen outlook-lokke.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { launch } from './styr.mjs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SECONDS = +(process.env.SEK || 25);
mkdirSync('bilder', { recursive: true });
const PLAN = (process.env.PLAN || 'outlook gmail icloud').split(' ');
const URLS = (process.env.URLS || '').split(' ').filter(Boolean);
async function run(name, mail, url) {
  const data = mkdtempSync(path.join(tmpdir(), 'ekte-'));
  writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ welcomed: true, news: false, mail }));
  const app = launch(process.env.PROXY ? [`--proxy-server=${process.env.PROXY}`] : [], { NATTUGLE_DATA: data, LOCALAPPDATA: data, APPDATA: data, NATTUGLE_TEST: '1' });
  const { main } = app;
  for (let i = 0; i < 100; i++) { try { if (await main((n) => n.state().tabs.length)) break; } catch {} await sleep(200); }
  await main((n) => {
    globalThis.log = []; const t0 = Date.now();
    const add = (k, u) => globalThis.log.push(`${((Date.now() - t0) / 1000).toFixed(1)} ${k} ${String(u).slice(0, 420)}`);
    const ses = n.state().net.room(2 ** 32 - 2).session;
    ses.webRequest.onErrorOccurred((d) => add('FEIL ' + d.error + ' ' + d.resourceType, d.url.slice(0, 160)));
    ses.webRequest.onBeforeRedirect((d) => { if (/Frame$/.test(d.resourceType)) add('omdirigert ' + d.resourceType + ' ' + d.statusCode, d.url + ' -> ' + d.redirectURL); });
    globalThis.hook = (wc) => { if (wc.hooked) return; wc.hooked = true;
      wc.on('did-start-navigation', (d) => { if (!d.isSameDocument) add(d.isMainFrame ? 'START' : '  ramme', d.url); });
      wc.on('did-navigate', (_, u, c) => add('NAVIGERT ' + c, u)); wc.on('did-navigate-in-page', (_, u, m) => m && add('i siden', u));
      wc.on('console-message', (d) => { if (d.level === 'error' || d.level === 'warning') add('konsoll', d.message); });
    };
    setInterval(() => n.mail.wc && globalThis.hook(n.mail.wc), 5);
  });
  await main((n) => { n.act('mail'); });
  await sleep(300);
  if (url) await main((n, u) => { n.mail.wc.loadURL(u).catch(() => {}); }, url);
  for (let s = 1; s <= SECONDS; s++) { await sleep(1000); if (s === SECONDS || s === 10) { const p = await main(async (n) => (await n.mail.wc.capturePage()).toPNG().toString('base64')).catch(() => ''); if (p) writeFileSync(`bilder/${name}-${s}.png`, Buffer.from(p, 'base64')); } }
  const log = await main(() => globalThis.log);
  console.log(`\n==== ${name} ${url || ''}`);
  const seen = {};
  for (const l of log) { const k = l.replace(/^\S+ /, '').slice(0, 90); seen[k] = (seen[k] || 0) + 1; if (seen[k] <= 4) console.log(l); }
  console.log('slutt:', await main((n) => n.mail.wc.getURL() + ' | ' + n.mail.wc.getTitle()), '| antall START:', log.filter((l) => / START /.test(l)).length);
  const text = await main((n) => n.mail.wc.executeJavaScript('document.body.innerText.slice(0,400)')).catch((e) => String(e));
  console.log('tekst:', text);
  app.kill(); await app.gone;
}
for (const p of PLAN) await run(p, p, '');
for (const [i, u] of URLS.entries()) await run('adresse' + i, 'outlook', u);
process.exit(0);
