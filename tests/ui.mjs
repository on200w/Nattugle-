// Åpner nettleserens egne sider i Chromium og trykker på alt. Kjør:
// NATTUGLE_PAGES=/tmp/sider cargo test pages && node tests/ui.mjs /tmp/sider
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(process.env.PW || import.meta.url)('playwright');
const dir = process.argv[2], browser = await chromium.launch();
let bad = 0;
const check = (name, ok, extra = '') => { console.log(ok ? 'ok  ' : 'FEIL', name, ok ? '' : extra); if (!ok) bad++; };
await Promise.all(['start', 'settings', 'warning', 'listed', 'error', 'downloads', 'welcome', 'rooms', 'bookmarks'].map(async (name) => {
  const page = await browser.newPage({ viewport: { width: 1000, height: 760 } }), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => { window.sent = []; window.nattugle = { post: (m) => sent.push(m), on() {} }; });
  await page.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: readFileSync(`${dir}/${name}.html`) }));
  await page.goto(`https://nattugle.localhost/${name}`);
  await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
  if (name === 'settings') {
    await page.evaluate(() => document.querySelectorAll('[data-bool]').forEach((i) => i.click()));
    await page.evaluate(() => document.querySelectorAll('[data-seg] button').forEach((i) => i.click()));
    const r = await page.evaluate(() => ({ sent: sent.map((m) => [m.key, m.value]), known: Object.keys(DATA.settings), all: [...document.querySelectorAll('[data-bool],[data-seg],[data-num],[data-range],[data-color],[data-text]')].flatMap((e) => ['bool', 'seg', 'num', 'range', 'color', 'text'].map((k) => e.dataset[k]).filter(Boolean)) }));
    check('innstillinger: alle felt finnes i programmet', r.all.every((k) => r.known.includes(k)), r.all.filter((k) => !r.known.includes(k)).join());
    check('innstillinger: hvert valg sendes med gyldig verdi', r.sent.length > 30 && r.sent.every(([, v]) => v !== undefined && !Number.isNaN(v)));
    await page.evaluate(() => { document.querySelector('[data-bool=forget_sites]').checked || document.querySelector('[data-bool=forget_sites]').click(); });
    await page.fill('#addkeep input', 'https://www.eksempel.no/side'); await page.click('#addkeep button');
    check('innstillinger: legge til nettsted', (await page.evaluate(() => JSON.stringify(sent.at(-1)))) === '{"t":"set","key":"keep","value":["eksempel.no"]}');
  }
  if (name === 'rooms') { await page.fill('#fresh', 'Jobb'); await page.click('#add button'); check('områder: lage nytt', (await page.evaluate(() => sent.at(-1)))?.name === 'Jobb'); }
  if (name === 'welcome') {
    await page.click('.next');
    const html = '<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p><DT><H3 PERSONAL_TOOLBAR_FOLDER="true">Linje</H3><DL><p><DT><A HREF="https://a.no/">A</A><DT><H3>Mat</H3><DL><p><DT><A HREF="https://b.no/">B &amp; C</A></DL><p></DL><p><DT><H3>Annet</H3><DL><p><DT><A HREF="https://c.no/">C</A></DL></DL>';
    await page.setInputFiles('#file', { name: 'b.html', mimeType: 'text/html', buffer: Buffer.from(html) });
    await page.waitForFunction(() => sent.at(-1).t === 'import-pages');
    const got = await page.evaluate(() => JSON.stringify(sent.at(-1).pages.map((p) => [p.title, p.folder])));
    check('velkomst: bokmerkefil med mapper', got === '[["A",""],["B & C","Mat"],["C","Annet"]]', got);
    for (let i = 0; i < 3; i++) await page.click('.foot .next');
    await page.click('[data-step=ferdig] .done');
    check('velkomst: kommer til slutten', (await page.evaluate(() => sent.at(-1).t)) === 'welcomed');
  }
  if (name === 'start') { await page.fill('#q', 'ugle'); await page.press('#q', 'Enter'); check('startside: søk', (await page.evaluate(() => sent.at(-1)?.q)) === 'ugle'); }
  if (name === 'warning') check('advarsel: lenke til ekte side', (await page.getAttribute('#o', 'href')) === 'https://vipps.no/');
  if (name === 'listed') { await page.click('#p'); check('advarsel: kan åpnes likevel', (await page.evaluate(() => sent.at(-1)?.t)) === 'proceed'); }
  check(`${name}: ingen skriptfeil`, errors.length === 0, errors.join('; '));
}));
await browser.close();
process.exit(bad ? 1 : 0);
