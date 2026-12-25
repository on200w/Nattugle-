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
const PNG = `const c=document.createElement('canvas');c.width=60;c.height=20;const g=c.getContext('2d');g.fillStyle='#369';g.fillRect(0,0,60,20);g.fillText('hei',5,12);window.pic=c.toDataURL();window.pic2=c.toDataURL();window.raw=[...g.getImageData(0,0,60,20).data]`;
{
  const { page, errors } = await open('https://butikk.test/', `<!doctype html><meta charset=utf-8><title>t</title><script>${PNG}</script>
    <nav><button id=wrong onclick="window.wrong=1">Avvis</button></nav>
    <div class=cookie-banner>Vi bruker informasjonskapsler <a href="/les-mer">Avvis</a><button onclick="window.yes=1">Godta alle</button><button onclick="window.no=(window.no||0)+1;this.closest('div').remove()">Kun nødvendige</button></div>`);
  const r = await page.evaluate('({no:window.no,yes:window.yes,wrong:window.wrong===1,href:location.pathname})');
  check('kapselbanner: trykker bare på avslag', r.no === 1 && !r.yes && !r.wrong && r.href === '/', JSON.stringify(r));
  const other = await open('https://annen.test/', `<!doctype html><meta charset=utf-8><title>t</title><script>${PNG}</script>`);
  const [a, b] = [await page.evaluate('[pic,pic2]'), await other.page.evaluate('[pic,pic2]')];
  check('gjenkjenning: samme svar på samme nettsted', a[0] === a[1]);
  check('gjenkjenning: ulikt svar på to nettsteder', a[0] !== b[0]);
  const f = await page.evaluate(`({cores:navigator.hardwareConcurrency, mem:navigator.deviceMemory, native:/native code/.test(HTMLCanvasElement.prototype.toDataURL.toString()), max:Math.max(...raw.map((v,i)=>i%4<3&&raw[3]===255?Math.min(Math.abs(v-raw[i%4]),1):0))})`);
  check('gjenkjenning: maskinvare skjult', f.cores === 8 && (f.mem === undefined || f.mem === 8) && f.native, JSON.stringify(f));
  check('nye skript: ingen skriptfeil', errors.concat(other.errors).length === 0, errors.concat(other.errors).join('; '));
  await page.close(); await other.page.close();
}
{
  const id = 'dQw4w9WgXcQ';
  const { page, log } = await open('https://www.youtube.com/watch?v=' + id, '<!doctype html><title>t</title><video id=v></video>');
  const api = Object.keys(log).filter((u) => u.includes('sponsor.ajay.app'));
  check('SponsorBlock: spør bare med fire tegn', api.length === 1 && /skipSegments\/[0-9a-f]{4}\?/.test(api[0]) && !api[0].includes(id) && log[api[0]] === 'allow', JSON.stringify(api));
  await page.close();
}
await browser.close();
srv.kill();
process.exit(bad ? 1 : 0);
