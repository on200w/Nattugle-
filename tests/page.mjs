// Tester blokkering og skjuling i en ekte Chromium. Kjør: cargo build --release --example filterserver && node tests/page.mjs
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createRequire } from 'node:module';
const require = createRequire(process.env.PW || import.meta.url);
const { chromium } = require('playwright');

const srv = spawn(new URL('../target/release/examples/filterserver', import.meta.url).pathname, { stdio: ['pipe', 'pipe', 'inherit'] });
const waiting = [];
createInterface({ input: srv.stdout }).on('line', (l) => waiting.shift()(JSON.parse(l)));
const ask = (m) => new Promise((r) => { waiting.push(r); srv.stdin.write(JSON.stringify(m) + '\n'); });

const kinds = { document: 'subdocument', xhr: 'xmlhttprequest', fetch: 'xmlhttprequest' };
const browser = await chromium.launch();
async function open(url, html) {
  const page = await browser.newPage();
  const log = {}, errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const post = (m) => page.evaluate((x) => window.__recv && window.__recv(x), m).catch(() => {});
  await page.exposeBinding('__send', async (_, m) => {
    if (m.t === 'css') { const css = await ask({ op: 'css', url, classes: m.classes, ids: m.ids }); if (css) await post({ t: 'css', css }); }
    else log[m.t] = true;
  });
  await page.addInitScript(() => {
    if (window !== window.top) return;
    const hs = [];
    window.__recv = (data) => hs.forEach((h) => h({ data }));
    window.chrome = window.chrome || {};
    window.chrome.webview = { postMessage: (m) => window.__send(m), addEventListener: (_, h) => hs.push(h) };
  });
  await page.addInitScript(await ask({ op: 'script', url, host: new URL(url).hostname }));
  await page.route('**/*', async (route) => {
    const q = route.request();
    if (q.isNavigationRequest() && q.frame() === page.mainFrame()) return route.fulfill({ contentType: 'text/html', body: html });
    const v = await ask({ op: 'check', url: q.url(), source: url, kind: kinds[q.resourceType()] || q.resourceType() });
    log[q.url()] = Array.isArray(v) ? 'replace' : v;
    if (Array.isArray(v)) return route.fulfill({ contentType: v[0], body: v[1] });
    if (v === 'block') { post({ t: 'gone', url: q.url() }); return route.fulfill({ status: 403, body: '' }); }
    return route.fulfill({ contentType: q.resourceType() === 'script' ? 'text/javascript' : 'text/html', body: q.resourceType() === 'script' ? 'window.ran=(window.ran||0)+1' : 'ok' });
  });
  await page.goto(url);
  await page.waitForTimeout(1200);
  return { page, log, errors };
}
let bad = 0;
const check = (name, ok, extra = '') => { console.log(ok ? 'ok  ' : 'FEIL', name, ok ? '' : extra); if (!ok) bad++; };
const hidden = (page, sel) => page.$eval(sel, (e) => getComputedStyle(e).display === 'none');

{
  const { page, log, errors } = await open('https://www.example.com/', `<!doctype html><title>t</title>
    <p id=main class=content>Innhold</p><div class=above-header-advert>annonse</div>
    <iframe id=f src="https://googleads.g.doubleclick.net/pagead/ads?x=1"></iframe>
    <script src="/app.js"></script><script src="https://www.google-analytics.com/analytics.js"></script>
    <script src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script>
    <script>setTimeout(()=>{const d=document.createElement('div');d.id='late';d.className='a-dserver';d.textContent='sen annonse';document.body.append(d)},300)</script><input id=i>`);
  check('egne skript kjører', (await page.evaluate('window.ran')) === 1 && log['https://www.example.com/app.js'] === 'allow');
  check('analytics stoppet', log['https://www.google-analytics.com/analytics.js'] !== 'allow');
  check('annonseskript stoppet', log['https://securepubads.g.doubleclick.net/tag/js/gpt.js'] !== 'allow');
  check('innhold synlig', !(await hidden(page, '#main')));
  check('annonseboks skjult', await hidden(page, '.above-header-advert'));
  check('sen annonseboks skjult', await hidden(page, '#late'));
  check('tom annonseramme skjult', await hidden(page, '#f'));
  check('Global Privacy Control', await page.evaluate('navigator.globalPrivacyControl === true'));
  await page.type('#i', 'hei');
  check('utfylte skjema oppdages', log.dirty === true);
  check('ingen skriptfeil', errors.length === 0, errors.join('; '));
  await page.close();
}
{
  const { page, errors } = await open('https://www.youtube.com/watch?v=x', `<!doctype html><title>t</title><script>
    var ytInitialPlayerResponse={videoDetails:{title:'v'},adPlacements:[1],playerAds:[1],adSlots:[1]};
    window.parsed=JSON.parse('{"videoDetails":{"title":"v"},"adPlacements":[1],"playerAds":[1]}');</script><ytd-ad-slot-renderer id=ad>x</ytd-ad-slot-renderer>`);
  const r = await page.evaluate('({a:ytInitialPlayerResponse, b:window.parsed})');
  check('YouTube: annonser fjernet fra spilleren', !(r.a && r.a.adPlacements) && !r.b?.adPlacements, JSON.stringify(r));
  check('YouTube: videodata beholdt', (r.a?.videoDetails || r.b?.videoDetails)?.title === 'v', JSON.stringify(r));
  check('YouTube: ingen skriptfeil', errors.length === 0, errors.join('; '));
  await page.close();
}
{
  // Eget filter: prosedyrefiltre går gjennom samme kode som listene bruker.
  const { page } = await open('https://proc.test/', `<!doctype html><div id=a><p><b>Sponset innhold</b></p></div><div id=b><p><b>Nyheter</b></p></div>`);
  check('prosedyrefilter skjuler rett boks', (await hidden(page, '#a')) && !(await hidden(page, '#b')));
  await page.close();
}
await browser.close();
srv.kill();
process.exit(bad ? 1 : 0);
