// Prøver tastene, menylinjen og vindusknappene på en ekte Mac.
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron } from 'playwright';
import { screenshot } from './skjermbilde.mjs';

if (process.platform !== 'darwin') { console.log('Bare på Mac'); process.exit(0); }
const require = createRequire(import.meta.url), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const check = (what, ok, more = '') => { console.log(ok ? 'ok  ' : 'FEIL', what, ok ? '' : more); if (!ok) bad++; };
const until = async (f, ms = 8000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(60)) if (await f()) return true; return false; };
const web = createServer((q, a) => { a.setHeader('Content-Type', 'text/html'); a.end(`<title>${q.url}</title><input id=i value="to ord"><textarea id=t></textarea>`); }).listen(0, '127.0.0.1');
await new Promise((r) => web.once('listening', r));
const at = `http://127.0.0.1:${web.address().port}`;
const app = await _electron.launch({ executablePath: require('electron'), args: [path.resolve(import.meta.dirname, '../app')], env: { ...process.env, NODE_OPTIONS: '', NATTUGLE_DATA: mkdtempSync(path.join(tmpdir(), 'mac-')), NATTUGLE_SUPPORT: tmpdir(), NATTUGLE_TEST: '1' } });
const main = (f, arg) => app.evaluate((e, [src, x]) => new Promise((ok, no) => setTimeout(async () => { try { ok(await (0, eval)(`(${src})`)(globalThis.nattugle, x, e)); } catch (z) { no(z); } })), [f.toString(), arg]);
await until(() => main((n) => n.state().tabs.some((t) => t.wc && !t.loading)), 20000);
const page = (code) => main((n, c) => { const s = n.state(); return s.tabs.find((t) => t.id === s.active).wc.executeJavaScript(c, true); }, code);
const press = (keyCode, modifiers = [], to = 'page') => main((n, [keyCode, modifiers, to]) => { const s = n.state(), wc = to === 'ui' ? s.ui.webContents : s.tabs.find((t) => t.id === s.active).wc; wc.focus(); for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode, modifiers }); }, [keyCode, modifiers, to]);
const count = () => main((n) => n.state().tabs.length), url = () => main((n) => { const s = n.state(); return s.tabs.find((t) => t.id === s.active).url; });
const go = async (p) => { await main((n, u) => { const s = n.state(); s.tabs.find((t) => t.id === s.active).load(u); }, at + p); await until(async () => (await url()) === at + p && (await page('document.readyState')) === 'complete'); };

/** Siden er ferdig og klar for taster. Mac-ene med Intel er trege. */
const calm = async (p) => { const ok = await until(async () => (await url()) === at + p && !(await main((n) => { const s = n.state(); return s.tabs.find((t) => t.id === s.active).loading; })) && (await page('document.readyState')) === 'complete', 20000); await sleep(500); return ok; };

await go('/en'); await go('/to'); await calm('/to');
await press('Left', ['meta']);
check('⌘← går tilbake', await calm('/en'), await url());
await press('Right', ['meta']);
check('⌘→ går frem', await calm('/to'), await url());
await page("i.focus();i.setSelectionRange(6,6)");
await press('Left', ['meta']); await sleep(700);
check('⌘← i et tekstfelt blir på siden', (await url()) === `${at}/to`);
const n0 = await count();
await press('T', ['meta']);
check('⌘T åpner en fane', await until(async () => (await count()) === n0 + 1));
await press('Tab', ['control']);
check('⌃Tab bytter fane', await until(async () => (await url()) === `${at}/to`), await url());
await press('Y', ['meta']);
check('⌘Y åpner historikken', await until(async () => /app\/history/.test(await url())), await url());
await press('W', ['meta']);
check('⌘W lukker fanen', await until(async () => !/app\/history/.test(await url())), await url());
await press(',', ['meta']);
check('⌘, åpner innstillingene', await until(async () => /app\/settings/.test(await url())), await url());
await until(() => page("!!document.querySelector('#keys button')"));
const text = await page('document.body.innerText');
check('innstillingene nevner Mac og ikke Windows', text.includes('Følg macOS') && text.includes('⌘T') && !/Windows|PC-en|Ctrl/.test(text), /.*(Windows|PC-en|Ctrl).*/.exec(text)?.[0]);
const menu = await main((_, __, e) => e.Menu.getApplicationMenu().items.map((i) => [i.label, i.submenu.items.map((x) => [x.role, x.label, x.accelerator])]));
check('menylinjen finnes', menu.map((m) => m[0]).join() === 'Nattugle,Arkiv,Rediger,Vis,Gå,Vindu,Hjelp', JSON.stringify(menu.map((m) => m[0])));
check('kopier, lim inn og avslutt ligger der', ['copy', 'paste', 'quit', 'hide'].every((r) => menu.some((m) => m[1].some((x) => x[0]?.toLowerCase() === r))), JSON.stringify(menu));
const ui = (code) => main((n, c) => n.state().ui.webContents.executeJavaScript(c), code);
check('Nattugles egne vindusknapper er skjult', (await ui("getComputedStyle(document.querySelector('#wins')).display")) === 'none');
for (const side of [true, false]) {
  await main((n, on) => { n.settings().side_tabs = on; n.settingsChanged(); }, side);
  await sleep(500);
  const left = await ui(`Math.min(...[...document.querySelectorAll('${side ? '#bar' : '#strip'} button,#field')].filter(b=>b.getClientRects().length&&b.getBoundingClientRect().top<40).map(b=>b.getBoundingClientRect().left))`);
  check(`det er plass til de tre knappene (${side ? 'faner på siden' : 'faner øverst'})`, left >= 74, left);
  if (process.env.SHOTS) screenshot(path.join(process.env.SHOTS, `mac-${side ? 'side' : 'topp'}.png`));
}
// GitHubs Mac-er med Intel har ikke skjermkort, og der hender det at macOS aldri fullfører overgangen. Da sier prøven ingenting om Nattugle.
const entered = await main((n) => new Promise((r) => { const { win } = n.state(); win.once('enter-full-screen', () => r(true)); setTimeout(() => r(false), 20000); win.setFullScreen(true); }));
if (!entered && process.arch === 'x64') console.log('     macOS fullførte ikke overgangen til fullskjerm, så den er ikke prøvd her');
else {
  check('i fullskjerm er plassen borte', entered && await until(async () => !(await ui("document.body.classList.contains('lights')"))));
  await main((n) => n.state().win.setFullScreen(false));
  check('og tilbake', await until(async () => (await ui("document.body.classList.contains('lights')")) && !(await main((n) => n.state().win.isFullScreen())), 20000));
}
await main((_, u, e) => e.app.emit('open-url', { preventDefault() {} }, u), `${at}/fra-mail`);
check('lenker fra andre programmer åpnes', await until(async () => (await url()) === `${at}/fra-mail`), await url());
await app.close().catch(() => {});
web.close();
console.log(bad ? `${bad} feil` : 'Alt bestått');
process.exit(bad ? 1 : 0);
