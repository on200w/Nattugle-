// E-postpanelet mot etterligninger av Gmail, Outlook og iCloud: innlogging, antall uleste uten åpen side, varsler, lenker og valg av tjeneste.
// Kjør: node tests/epost.mjs (SHOTS=mappe gir bilder)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { launch } from './styr.mjs';
import { screenshot } from './skjermbilde.mjs';

const dir = mkdtempSync(path.join(tmpdir(), 'nattugle-')), shots = process.env.SHOTS && path.resolve(process.env.SHOTS);
let bad = 0;
const check = (name, ok, extra = '') => { console.log(ok ? 'ok  ' : 'FEIL', name, ok ? '' : JSON.stringify(extra)); if (!ok) bad++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, ms = 8000) { const end = Date.now() + ms; for (;;) { let v; try { v = await f(); } catch {} if (v || Date.now() > end) return v; await sleep(50); } }

// ---- tjenestene ----

const seen = [], now = { unread: 2, token: 1, out: false, refuse: false };
const html = (r, body, h = {}) => r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', ...h }).end(`<!doctype html><meta charset=utf-8>${body}`);
const LOOK = '<style>body{margin:0;font:15px system-ui;background:#f6f8fb;color:#1f2a37}header{padding:14px 20px;font-weight:600;background:#fff;border-bottom:1px solid #dde3ea}p{margin:0;padding:14px 20px;background:#fff;border-bottom:1px solid #eef1f5}</style>';
const inbox = (name, extra = '') => `<title>${name}</title>${LOOK}<header>${name}</header><p><b>Biblioteket</b> Boken du venter på, er klar</p><p><b>Turlaget</b> Søndagens tur går til Vettakollen</p><p>Lenke: <a id=ut href="https://lenke.test/side" target=_blank>lenke.test</a> <a id=vedlegg href="/vedlegg" target=_blank>vedlegg.dat</a></p><textarea id=svar></textarea>${extra}`;
const json = (r, v) => r.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(v));
function serve(q, r) {
  const u = new URL(q.url, `https://${q.headers.host}`), key = u.hostname + u.pathname, c = q.headers.cookie || '';
  seen.push({ key, url: u.href, cookie: c, headers: q.headers });
  const body = [];
  q.on('data', (d) => body.push(d)).on('end', () => {
    if (u.pathname === '/vedlegg') return r.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="vedlegg.dat"' }).end('innhold');
    if (key === 'mail.google.com/mail/u/0/' && !c.includes('SID=1')) return r.writeHead(302, { Location: 'https://accounts.google.com/ServiceLogin?continue=https%3A%2F%2Fmail.google.com%2Fmail%2Fu%2F0%2F' }).end();
    if (key === 'accounts.google.com/ServiceLogin') return r.writeHead(302, { 'Set-Cookie': 'SID=1; Domain=google.com; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=99999', Location: u.searchParams.get('continue') }).end();
    if (key === 'mail.google.com/mail/u/0/') return html(r, inbox('Gmail'));
    if (key === 'mail.google.com/mail/u/0/feed/atom') return c.includes('SID=1') ? r.writeHead(200, { 'Content-Type': 'application/atom+xml' }).end(`<?xml version="1.0"?><feed><fullcount>${now.unread}</fullcount><entry><title>HEMMELIG EMNE</title></entry></feed>`) : r.writeHead(401, { 'WWW-Authenticate': 'Basic realm="New mail feed"' }).end();
    // Som den ekte siden 2027-01-01: uten innlogging sender et skript brukeren til reklamesiden, bortsett fra når adressen ber om innlogging.
    if (key === 'outlook.live.com/owa/') return r.writeHead(302, { Location: '/mail/' }).end();
    if (key === 'outlook.live.com/mail/0/' && u.searchParams.get('prompt') && !now.refuse) return r.writeHead(302, { 'Set-Cookie': 'RPSSecAuth=1; Path=/; Secure; HttpOnly; SameSite=None; Max-Age=99999', Location: '/mail/0/' }).end();
    if (key === 'outlook.live.com/mail/0/' || key === 'outlook.live.com/mail/') {
      if (!c.includes('RPSSecAuth=1') || now.out) return html(r, '<title>Laster</title><script>setTimeout(() => { location.href = "https://www.microsoft.com/nb-no/outlook"; }, 50)</script>');
      return html(r, inbox('Outlook', `<img src="/bilde.png"><script>fetch('/owa/0/service.svc?action=FindItem&app=Mail', { method: 'POST', headers: { authorization: 'MSAuth1.0 usertoken="${now.token}", type="MSACT"', 'x-anchormailbox': 'PUID:1', action: 'FindItem' }, body: '{}' })</script>`));
    }
    if (key === 'outlook.live.com/owa/0/service.svc') {
      if (q.headers.authorization !== `MSAuth1.0 usertoken="${now.token}", type="MSACT"` || !c.includes('RPSSecAuth=1')) return r.writeHead(401).end();
      if (u.searchParams.get('action') !== 'GetFolder') return json(r, {});
      const ask = JSON.parse(Buffer.concat(body));
      return ask.Body.FolderIds[0].Id === 'inbox' && q.headers['x-anchormailbox'] ? json(r, { Body: { ResponseMessages: { Items: [{ ResponseCode: 'NoError', Folders: [{ UnreadCount: now.unread }] }] } } }) : r.writeHead(500).end();
    }
    if (key === 'www.icloud.com/mail/') return html(r, inbox('iCloud'), { 'Set-Cookie': ['X-APPLE-WEBAUTH-USER=1; Domain=icloud.com; Path=/; Secure; Max-Age=99999', 'X-APPLE-WEBAUTH-TOKEN=1; Domain=icloud.com; Path=/; Secure; HttpOnly; Max-Age=99999'] });
    const apple = q.headers.origin === 'https://www.icloud.com' && c.includes('X-APPLE-WEBAUTH-TOKEN=1') && q.method === 'POST';
    if (key === 'setup.icloud.com/setup/ws/1/validate') return apple && !now.out ? json(r, { dsInfo: { dsid: '12' }, webservices: { mccgateway: { url: 'https://p1-mccgateway.icloud.com:443' } } }) : r.writeHead(421).end();
    if (key === 'p1-mccgateway.icloud.com/mailws2/v1/geqs/query') return apple && u.searchParams.get('dsid') === '12' ? json(r, { domainObjects: [{ name: 'Junk', unseenCount: 9 }, { name: 'INBOX', unseenCount: now.unread }] }) : r.writeHead(421).end();
    html(r, `<title>${u.hostname}</title><h1>${u.hostname}</h1>`);
  });
}
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${dir}/k.pem`, '-out', `${dir}/c.pem`, '-days', '2', '-subj', '/CN=nattugle-test'], { stdio: 'ignore' });
const pin = createHash('sha256').update(execFileSync('openssl', ['pkey', '-pubout', '-outform', 'DER', '-in', `${dir}/k.pem`])).digest('base64');
const web = createServer({ key: readFileSync(`${dir}/k.pem`), cert: readFileSync(`${dir}/c.pem`) }, serve).listen(0, '127.0.0.1');
await sleep(100);

// ---- nettleseren ----

let app, main;
async function start(name, settings, told) {
  const data = path.join(dir, name);
  mkdirSync(data, { recursive: true }); mkdirSync(path.join(dir, 'ned'), { recursive: true });
  if (settings) writeFileSync(path.join(data, 'settings.json'), JSON.stringify(settings));
  if (told) writeFileSync(path.join(data, 'start.json'), JSON.stringify({ told, version: told }));
  app = launch(['--no-proxy-server', `--host-resolver-rules=MAP *:443 127.0.0.1:${web.address().port}`, `--ignore-certificate-errors-spki-list=${pin}`], { NATTUGLE_DATA: data, LOCALAPPDATA: dir, APPDATA: dir });
  ({ main } = app);
  await until(() => main((n) => n.state().tabs.length && n.settings()), 25000);
  await main((_, d, e) => e.app.setPath('downloads', d), path.join(dir, 'ned'));
  await sleep(500);
}
const ui = (code) => main((n, c) => n.state().ui.webContents.executeJavaScript(c), code);
const page = (code) => main((n, c) => { const s = n.state(); return s.tabs.find((t) => t.id === s.active).wc.executeJavaScript(c, true); }, code);
const mail = (code) => main((n, c) => n.mail.wc?.executeJavaScript(c, true), code);
const url = () => main((n) => { const s = n.state(); return s.tabs.find((t) => t.id === s.active)?.url; });
const state = () => main((n) => ({ ...n.mail.state(), wc: !!n.mail.wc, at: n.mail.wc?.getURL() }));
const run = () => main((n) => n.mail.run().then(() => n.mail.state()));
const told = () => main((n) => n.machine.told);
const service = (room) => main((n, r) => n.mail.service(r ?? n.room()), room);
const act = (id) => main((n, id) => n.act(id), id);
const shot = async (name) => { if (shots) { await sleep(700); screenshot(path.join(shots, `epost-${name}.png`)); } };
const loaded = (title) => until(async () => (await mail('document.title + document.readyState')) === `${title}complete`);
const count = (key) => seen.filter((s) => s.key === key).length;
const button = () => ui(`(() => { const b = document.querySelector('.tool.mail'), n = b.querySelector('.badge'); return { shown: !b.hidden, title: b.title, badge: n.hidden ? '' : n.textContent }; })()`);

// Velkomstsiden
await start('ny');
check('uten valg vises ingen knapp', !(await button()).shown);
await page("show(steps.findIndex((s) => s.dataset.step === 'epost'))");
await shot('velkomst');
await page("document.querySelector('[data-mail=outlook]').click()");
await page("document.querySelector('[data-mail=gmail]').click()");
check('bare én tjeneste kan velges', await until(async () => (await service()) === 'gmail') && (await page("document.querySelectorAll('[data-mail][aria-checked=true]').length")) === 1);
check('knappen kommer med en gang', await until(async () => (await button()).shown && /logg inn/.test((await button()).title)), await button());
await main((n) => { n.go('https://lenke.test/'); });
await until(async () => (await url()) === 'https://lenke.test/');

// Gmail
check('før innlogging: ikke noe antall', (await run()).out === true);
await act('mail');
check('panelet åpnes, og logger inn', await loaded('Gmail'), await state());
const bounds = await main((n) => { const s = n.state(), a = s.tabs.find((t) => t.id === s.active).view.getBounds(), b = n.mail.view.getBounds(), [w, h] = s.win.getContentSize(); return { a, b, w, h }; });
check('panelet ligger ved siden av siden, ikke over den', bounds.a.x + bounds.a.width <= bounds.b.x && bounds.b.x + bounds.b.width <= bounds.w && bounds.b.y + bounds.b.height <= bounds.h && bounds.a.width > 200 && bounds.b.width >= 300, bounds);
check('antallet vises på knappen', (await run()).unread === 2 && await until(async () => (await button()).badge === '2'), await button());
await shot('panel');
await mail("document.querySelector('#ut').click()");
check('en lenke åpnes i en vanlig fane', await until(async () => (await url()) === 'https://lenke.test/side') && (await state()).at === 'https://mail.google.com/mail/u/0/', await url());
check('  og fanen er ikke innlogget hos Google', !seen.some((s) => s.key.startsWith('lenke.test') && s.cookie.includes('SID')));
await mail("document.querySelector('#vedlegg').click()");
check('et vedlegg lastes ned, og siden blir stående', await until(() => main((n) => n.state().net.downloads.list(n.room()).some((x) => x.name === 'vedlegg.dat' && x.state === 'completed'))) && (await mail('document.title')) === 'Gmail');
check('ingenting fra panelet havner i historikken', !(await main((n) => JSON.stringify(n.op('suggest', { typed: 'google', complete: true })) + JSON.stringify(n.op('visited_sites')))).includes('google.com'));
await act('mail');
check('lukket panel: siden får mer plass', await until(() => main((n) => { const s = n.state(); return s.tabs.find((t) => t.id === s.active).view.getBounds().width; }).then((w) => w > bounds.a.width + 250)));
check('lukket panel: siden er borte fra minnet', await until(async () => !(await state()).wc), await state());
now.unread = 3;
check('ny e-post oppdages uten at siden er åpen', (await run()).unread === 3 && !(await state()).wc);
check('  og varsles én gang', JSON.stringify(await told()) === '[3]', await told());
now.unread = 1;
await run(); await run();
check('færre uleste varsles ikke', (await told()).length === 1 && (await button()).badge === '1');
check('emner og avsendere tas ikke vare på', !(await main((n) => JSON.stringify(n.mail.state()))).includes('HEMMELIG'));
// Lås
const id = await main((n) => n.room());
await main((n, id) => { n.op('lock_set', { id, lock: 'pin x' }); n.mail.toggle(true); }, id);
await loaded('Gmail');
await main((n, id) => n.lockRoom(id), id);
check('låst område: verken panel eller antall vises', await until(async () => !(await button()).shown && !(await main((n) => n.mail.view?.getVisible()))));
await main((n, id) => { n.op('room_open', { id }); n.op('lock_set', { id, lock: '' }); n.settingsChanged(); n.activate(n.state().tabs[0].id); }, id);
check('  og kommer tilbake etterpå', await until(async () => (await button()).shown && (await main((n) => n.mail.view?.getVisible()))));

// Outlook
await main((n) => n.set('mail', 'outlook'));
check('ved bytte blir brukeren logget ut av den forrige', await until(async () => !(await main((n, _, e) => e.session.fromPartition(`persist:epost-${n.room()}`).cookies.get({}))).length));
await act('mail');
check('Outlook åpnes', await loaded('Outlook'), await state());
now.unread = 4;
check('antallet hentes', (await run()).unread === 4, await state());
await act('mail');
await until(async () => !(await state()).wc);
let pages = count('outlook.live.com/mail/0/'), pictures = count('outlook.live.com/bilde.png');
now.unread = 5;
check('ny e-post oppdages uten å åpne siden', (await run()).unread === 5 && count('outlook.live.com/mail/0/') === pages);
now.token = 2; now.unread = 6;
check('når beviset går ut, lages et nytt i bakgrunnen', (await run()).unread === 6 && count('outlook.live.com/mail/0/') === pages + 1, await state());
check('  uten bilder, og siden lukkes igjen', count('outlook.live.com/bilde.png') === pictures && await until(async () => !(await state()).wc));
now.token = 3; now.out = true; pages = count('outlook.live.com/mail/0/');
await run(); await run(); await run();
check('er brukeren logget ut, sier knappen fra, og siden åpnes ikke om igjen', (await state()).out === true && count('outlook.live.com/mail/0/') === pages + 1, [await state(), count('outlook.live.com/mail/0/') - pages]);
now.out = false;
await act('mail');
check('  og neste trykk logger inn igjen', await loaded('Outlook') && (await run()).unread === 6, await state());

await act('mail');
await until(async () => !(await state()).wc);
now.out = now.refuse = true; pages = count('outlook.live.com/mail/0/');
await act('mail');
check('sender også innloggingen til reklamesiden, laster ikke panelet i løkke', await until(async () => (await state()).at?.startsWith('https://www.microsoft.com/')) && await sleep(1500).then(() => count('outlook.live.com/mail/0/') === pages + 2), [await state(), count('outlook.live.com/mail/0/') - pages]);
now.out = now.refuse = false;

// iCloud
await main((n) => n.set('mail', 'icloud'));
await act('mail');
check('iCloud åpnes', await loaded('iCloud'), await state());
now.unread = 7;
check('antallet hentes, bare fra innboksen', (await run()).unread === 7, await state());
await act('mail');
await until(async () => !(await state()).wc);
now.unread = 8;
check('ny e-post oppdages uten åpen side', (await run()).unread === 8 && (await told()).at(-1) === 8);
await main((n) => n.set('mail_notify', false));
now.unread = 9;
const before = (await told()).length;
check('varsler kan slås av', (await run()).unread === 9 && (await told()).length === before);
await act('settings'); await until(async () => (await url()).includes('settings'));
await page("location.hash = '#epost'"); await shot('innstillinger');
await page("document.querySelector('[data-seg=mail] [value=\"\"]').click()");
check('kan slås helt av', await until(async () => !(await button()).shown));
app.kill(); await app.gone;

// Flere som deler nettleseren: hvert område har sin egen e-post
now.unread = 2;
writeFileSync(path.join(dir, 'ny', 'settings.json'), JSON.stringify({ welcomed: true, mail: 'gmail', rooms: [{ id: 0, name: 'Privat' }, { id: 5, name: 'Kari' }] }));
await start('ny');
const kapsler = (p) => main(async (n, p, e) => (await e.session.fromPartition(p).cookies.get({})).map((c) => c.name).join(), p);
const gmails = () => seen.filter((s) => s.key === 'mail.google.com/mail/u/0/feed/atom');
const go = (id) => main((n, id) => n.goRoom(id), id);
check('e-posten fra 0.18 blir hos det første området', (await service(0)) === 'gmail' && (await service(5)) === '' && (await button()).shown);
await act('mail'); await loaded('Gmail');
check('  med innloggingen på samme sted som før', (await kapsler('persist:epost')).includes('SID'));
check('  og antallet hentes', (await run()).unread === 2);
await go(5);
check('et annet område viser verken panelet eller antallet, bare et tilbud om å velge', await until(async () => (await button()).title.startsWith('Velg e-post for Kari') && (await button()).badge === '' && !(await state()).open && !(await ui("document.body.classList.contains('mailed')"))), await state());
check('  og siden i det forrige er skjult med en gang', await main((n) => n.mail.tabs().every((t) => !t.view?.getVisible())));
check('  og siden i det forrige slås av etter en stund', await until(() => main((n) => !n.mail.tabs().length)));
const pick = (text) => ui(`[...document.querySelectorAll('[role^=menuitem]')].find((b) => b.textContent.includes('${text}'))?.click()`);
await ui("document.querySelector('.tool.mail').click()"); await sleep(400); await shot('velg');
await pick('Ikke vis e-post her');
check('  som kan skjules der', await until(async () => !(await button()).shown) && (await service(0)) === 'gmail');
// Et nytt område: valget åpner innloggingen med ett trykk.
const extra = await main((n) => { const id = n.addRoom('Ola'); n.goRoom(id); return id; });
await until(async () => (await button()).title.startsWith('Velg e-post for Ola'));
await ui("document.querySelector('.tool.mail').click()"); await sleep(400); await pick('Outlook');
check('  og i et nytt område åpner valget innloggingen med en gang', await loaded('Outlook') && (await service(extra)) === 'outlook' && (await state()).open, await state());
await main((n, id) => n.removeRoom(id), extra); await go(5);
await main((n) => n.set('mail', 'gmail'));
const asked = gmails().length;
check('samme tjeneste i et nytt område er ikke innlogget', (await run()).out === true && !gmails().slice(asked).some((s) => s.cookie.includes('SID')) && (await kapsler('persist:epost-5')) === '', await state());
await act('mail'); await loaded('Gmail');
check('  før man logger inn der', (await kapsler('persist:epost-5')).includes('SID') && (await run()).unread === 2);
await go(0);
check('tilbake i det første åpnes panelet igjen', await until(async () => (await state()).open && (await loaded('Gmail'))), await state());
now.unread = 4;
await main((n) => n.mail.run(5));
check('et åpent område varsler selv om man er i et annet', JSON.stringify(await main((n) => n.machine.toldIn)) === '[5]', await main((n) => n.machine.toldIn));
await shot('omrader');
await main((n) => { n.op('lock_set', { id: 5, lock: 'pin x' }); n.lockRoom(5); });
now.unread = 6;
const quiet = gmails().length;
await main((n) => n.mail.run(5));
check('et låst område sjekkes ikke og varsler ikke', gmails().length === quiet && (await main((n) => n.machine.toldIn.length)) === 1);
await main((n) => n.openSecret());
check('inkognito bruker e-posten til området man kom fra', await until(async () => (await button()).shown && (await state()).open));
await main((n) => n.endSecret());
await go(5);
await main((n) => n.openSecret());
check('  men ikke når det er låst', await until(async () => !(await button()).shown && !(await state()).name));
await act('settings'); await until(async () => (await url()).includes('settings'));
check('  og innstillingene der røper det ikke', (await page("document.querySelector('[data-seg=mail] [aria-pressed=true]').value")) === '');
await page("send({ t: 'mail-out' }); send({ t: 'set', key: 'mail', value: 'icloud' })"); await sleep(300);
check('  og kan ikke endre det', (await service(5)) === 'gmail' && (await kapsler('persist:epost-5')).includes('SID'));
await main((n) => n.endSecret());
await go(0);
await main((n) => { n.op('room_open', { id: 5 }); n.op('lock_set', { id: 5, lock: '' }); n.settingsChanged(); });
await main((n) => n.mail.logout(0));
check('å logge ut i ett område rører ikke det andre', (await kapsler('persist:epost')) === '' && (await kapsler('persist:epost-5')).includes('SID'));
await main((n) => n.removeRoom(5));
check('slettes området, slettes innloggingen der', (await kapsler('persist:epost-5')) === '');
app.kill(); await app.gone;

// De som oppdaterer
await start('gammel', { welcomed: true, news: false }, '0.17.0');
check('etter en oppdatering vises e-postpanelet, også uten nyheter', await until(async () => (await url()).startsWith('nattugle://app/nytt') && (await page("!!document.querySelector('.mailpick')"))), await url());
await shot('oppdatering');
await page("document.querySelector('[data-mail=icloud]').click()");
check('  og tjenesten kan velges der', await until(async () => (await service()) === 'icloud'));
await main((n) => n.tick());
app.kill(); await app.gone;
await start('gammel', null, '0.17.0');
check('  bare én gang', !(await url()).includes('epost'), await url());
app.kill();
console.log(bad ? `${bad} feil` : 'alt ok');
process.exit(bad ? 1 : 0);
