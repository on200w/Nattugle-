// Prøver knappene for å minimere, maksimere og lukke med ekte musepeker. Kjør på Windows: node tests/vindu.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

const require = createRequire(import.meta.url), { _electron } = createRequire(process.env.PW || import.meta.url)('playwright');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, ms) { const end = Date.now() + ms; for (;;) { if (await f()) return true; if (Date.now() > end) return false; await sleep(50); } }
let bad = 0;
const check = (name, ok, more = '') => { console.log(ok ? 'ok  ' : 'FEIL', name, ok ? '' : more); if (!ok) bad++; };

const ps = spawn('powershell', ['-NoProfile', '-Command', `
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class M {
  [StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, Rr, B; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(int f, int x, int y, int d, IntPtr e);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
  public static string Rect(long h) { R r; GetWindowRect((IntPtr)h, out r); return r.L + " " + r.T + " " + r.Rr + " " + r.B; }
}
'@
[void][M]::SetProcessDPIAware()
while ($l = [Console]::In.ReadLine()) { $a = $l.Split(' ')
  if ($a[0] -eq 'rect') { [M]::Rect($a[1]) }
  if ($a[0] -eq 'move') { [void][M]::SetCursorPos([int]$a[1] - 2, [int]$a[2]); Start-Sleep -m 30; [void][M]::SetCursorPos($a[1], $a[2]); 'ok' }
  if ($a[0] -eq 'drag') { [void][M]::SetCursorPos($a[1], $a[2]); Start-Sleep -m 100; [M]::mouse_event(2,0,0,0,0); foreach ($i in 1..10) { Start-Sleep -m 30; [void][M]::SetCursorPos([int]$a[1] + 6 * $i, [int]$a[2] + 4 * $i) }; Start-Sleep -m 60; [M]::mouse_event(4,0,0,0,0); 'ok' }
  if ($a[0] -eq 'tap') { [void][M]::SetCursorPos($a[1], $a[2]); [M]::mouse_event(2,0,0,0,0); Start-Sleep -m 25; [M]::mouse_event(4,0,0,0,0); 'ok' }
  if ($a[0] -eq 'click') { [void][M]::SetCursorPos([int]$a[1] - 3, [int]$a[2]); Start-Sleep -m 60; [void][M]::SetCursorPos($a[1], $a[2]); Start-Sleep -m 120; [M]::mouse_event(2,0,0,0,0); Start-Sleep -m 60; [M]::mouse_event(4,0,0,0,0); 'ok' }
}`], { stdio: ['pipe', 'pipe', 'inherit'] });
const lines = readline.createInterface({ input: ps.stdout })[Symbol.asyncIterator]();
const mouse = async (line) => { ps.stdin.write(line + '\n'); return (await lines.next()).value; };

async function round(scale, settings) {
  const dir = mkdtempSync(path.join(tmpdir(), 'nattugle-')), data = path.join(dir, 'data');
  mkdirSync(data, { recursive: true });
  writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ welcomed: true, window: [40, 40, 940, 640, false], ...settings }));
  const app = await _electron.launch({ executablePath: require('electron'), args: [path.resolve(import.meta.dirname, '../app'), `--force-device-scale-factor=${scale}`], env: { ...process.env, NODE_OPTIONS: '', NATTUGLE_DATA: data, LOCALAPPDATA: dir, APPDATA: dir, NATTUGLE_TEST: '1' } });
  const win = (f) => app.evaluate((e, src) => (0, eval)(`(${src})`)(globalThis.nattugle.state().win, globalThis), f.toString());
  const menu = (on) => app.evaluate(async (_, x) => globalThis.nattugle.state().ui.webContents.executeJavaScript(x ? 'document.querySelector("#strip").dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true,clientX:200,clientY:200})),1' : '1'), on);
  await sleep(3500);
  // Ligger øverst, så ingen andre vinduer på maskinen tar klikkene.
  await win((w, g) => { g.closed = 0; w.removeAllListeners('close'); w.on('close', (e) => { e.preventDefault(); g.closed++; }); w.setAlwaysOnTop(true); w.focus(); });
  const hwnd = await win((w) => String(w.getNativeWindowHandle().readUInt32LE(0)));
  const what = `${settings.side_tabs === false ? 'faner øverst' : 'faner på siden'}, tetthet ${settings.density ?? 1}, ${scale * 100} %`, h = [34, 40, 46][settings.density ?? 1];
  for (const big of [false, true]) {
    await win(big ? (w) => w.maximize() : (w) => w.unmaximize());
    await sleep(700);
    const [, T, R] = (await mouse(`rect ${hwnd}`)).split(' ').map(Number), at = (x, y) => [Math.round(R - x * scale), Math.round(T + y * scale)];
    const edge = big ? 8 : 0;
    console.log(`== ${what}${big ? ', maksimert' : ''}`);
    const hot = () => app.evaluate(() => globalThis.nattugle.state().ui.webContents.executeJavaScript('[...document.querySelectorAll("#wins .hot")].map((b)=>b.id).join()'));
    const seen = [];
    for (let n = 0; n < 4; n++) for (const i of [2, 1, 0]) { await mouse('move ' + at(i * 46 + 23 + edge, 18 + edge).join(' ')); await sleep(120); seen.push(await hot()); }
    check('knappen under musen lyser opp hver gang', seen.join(' ') === Array(4).fill('min max shut').join(' '), seen.join(' '));
    await mouse('move ' + at(400, 300).join(' ')); await sleep(200);
    check('og slutter når musen er borte', (await hot()) === '', await hot());
    await mouse('click ' + at(2 * 46 + 23 + edge, 18 + edge).join(' ')); await sleep(500); await mouse('move 5 5'); await win((w) => w.restore()); await sleep(600);
    check('minimer er ikke markert når vinduet kommer tilbake', (await hot()) === '', await hot());
    if (!big && settings.side_tabs === false) { await mouse('drag ' + at(300, 14).join(' ')); await sleep(500); const now = (await mouse(`rect ${hwnd}`)).split(' ').map(Number); check('vinduet kan flyttes med musen', now[2] !== R, now.join()); await win((w) => w.setPosition(40, 40)); await sleep(300); }
    if (settings.side_tabs !== false) {
      const act = () => app.evaluate(() => new Promise((ok) => setTimeout(() => ok(globalThis.nattugle.act('sidehide') || 0)))), out = () => app.evaluate(() => globalThis.nattugle.state().ui.webContents.executeJavaScript('document.body.classList.contains("peek")'));
      const L = await app.evaluate((e) => { const w = globalThis.nattugle.state().win, b = w.getContentBounds(); return e.screen.dipToScreenPoint({ x: Math.round(b.x), y: Math.round(b.y) }).x; });
      // GetWindowRect tar med den usynlige kanten rundt vinduet, så stripen måles fra innholdet.
      const [frame] = (await mouse(`rect ${hwnd}`)).split(' ').map(Number), to = (x) => `move ${Math.round(L + x * scale)} ${Math.round(T + 300 * scale)}`, got = [];
      console.log(`     innholdet starter ${L - frame} piksler inn i vinduet`);
      await mouse(to(600)); await act(); await sleep(500);
      for (let n = 0; n < 3; n++) { await mouse(to(5)); await mouse(to(3)); await sleep(600); got.push(await out()); await mouse(to(100)); await sleep(500); got.push(await out()); await mouse(to(600)); await mouse(to(605)); await sleep(700); got.push(await out()); }
      await act(); await sleep(500);
      // Knappen, med musen stående stille der etterpå
      const where = await app.evaluate(() => globalThis.nattugle.state().ui.webContents.executeJavaScript('(() => { const r = document.querySelector(".tuckbtn").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()'));
      const top = await app.evaluate((e) => { const b = globalThis.nattugle.state().win.getContentBounds(); return e.screen.dipToScreenPoint({ x: Math.round(b.x), y: Math.round(b.y) }).y; });
      const left = () => app.evaluate(() => { const s = globalThis.nattugle.state(); return s.tabs.find((t) => t.id === s.active).view.getBounds().x; });
      await mouse(`click ${Math.round(L + where[0] * scale)} ${Math.round(top + where[1] * scale)}`); await sleep(700);
      check('ett klikk på knappen skjuler fanene mens musen står stille', !(await out()) && (await left()) === 8, [await out(), await left()].join());
      check('skjulte faner kommer frem ved kanten og går bort igjen', got.join() === Array(3).fill('true,true,false').join(), got.join());
      await act(); await sleep(300);
    }
    // Ett klikk skal holde, også rett etter at faner er byttet, siden har fått fokus eller et annet vindu var aktivt.
    let missed = [];
    for (let n = 0; n < 16; n++) {
      const kind = ['rett på', 'ny fane', 'siden har fokus', 'annet vindu aktivt'][n % 4], before = await win((w) => w.isMaximized());
      if (n % 4 === 1) await app.evaluate(() => { globalThis.nattugle.open('nattugle://app/start'); });
      if (n % 4 === 2) await mouse('click ' + at(450, 400).join(' '));
      if (n % 4 === 3) await app.evaluate((e) => { const w = globalThis.other ??= new e.BaseWindow({ x: 0, y: 700, width: 200, height: 60 }); w.show(); w.focus(); });
      const [, t, r] = (await mouse(`rect ${hwnd}`)).split(' ').map(Number), off = before ? 8 : 0;
      await mouse(`tap ${Math.round(r - (69 + off) * scale)} ${Math.round(t + (12 + off) * scale)}`);
      if (!(await until(async () => (await win((w) => w.isMaximized())) !== before, 1500))) missed.push(kind);
      await sleep(150);
    }
    check('ett klikk holder hver gang (16 klikk på maksimer)', !missed.length, missed.join(', '));
    await app.evaluate(() => { globalThis.other?.destroy(); globalThis.other = null; });
    for (const open of [false, true]) for (const y of [6, 20, h - 5]) {
      const got = [];
      for (const [i, name] of [[2, 'minimer'], [1, 'maksimer'], [0, 'lukk']]) {
        await win(big ? (w) => { if (w.isMinimized()) w.restore(); if (!w.isMaximized()) w.maximize(); } : (w) => { if (w.isMinimized()) w.restore(); if (w.isMaximized()) w.unmaximize(); });
        await sleep(350);
        await win((w, g) => { g.closed = 0; });
        if (open) { await menu(true); await sleep(250); }
        await mouse('click ' + at(i * 46 + 23 + edge, y + edge).join(' '));
        await sleep(450);
        const s = await win((w, g) => ({ min: w.isMinimized(), max: w.isMaximized(), closed: g.closed }));
        if (!(i === 2 ? s.min : i === 1 ? !s.min && s.max !== big : s.closed === 1)) got.push(`${name} ${JSON.stringify(s)}`);
      }
      check(`knappene virker ${y} px ned${open ? ' med en meny åpen' : ''}`, !got.length, got.join(' | '));
    }
  }
  const gone = new Promise((ok) => app.process().once('exit', ok));
  app.evaluate((e) => e.app.exit(0)).catch(() => {});
  await Promise.race([gone, sleep(8000)]);
}
const all = [[1, {}], [1.25, {}], [1, { side_tabs: false }], [1.5, { density: 2 }]];
for (const [scale, s] of all) await round(scale, s).catch((e) => check('runden ble ferdig', false, e.stack));
ps.kill();
console.log(bad ? `${bad} feil` : 'Alt bestått');
process.exit(bad ? 1 : 0);
