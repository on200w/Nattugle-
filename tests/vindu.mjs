// Prøver knappene for å minimere, maksimere og lukke med ekte musepeker. Kjør på Windows: node tests/vindu.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

const require = createRequire(import.meta.url), { _electron } = createRequire(process.env.PW || import.meta.url)('playwright');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const check = (name, ok, more = '') => { console.log(ok ? 'ok  ' : 'FEIL', name, ok ? '' : more); if (!ok) bad++; };

const ps = spawn('powershell', ['-NoProfile', '-Command', `
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class M {
  [StructLayout(LayoutKind.Sequential)] public struct P { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, Rr, B; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(P p);
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, int m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(int f, int x, int y, int d, IntPtr e);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
  public static string Hit(int x, int y) { var h = WindowFromPoint(new P { X = x, Y = y }); return SendMessage(h, 0x84, IntPtr.Zero, (IntPtr)((y << 16) | (x & 0xffff))).ToString(); }
  public static string Rect(long h) { R r; GetWindowRect((IntPtr)h, out r); return r.L + " " + r.T + " " + r.Rr + " " + r.B; }
}
'@
[void][M]::SetProcessDPIAware()
while ($l = [Console]::In.ReadLine()) { $a = $l.Split(' ')
  if ($a[0] -eq 'hit') { ($a[1..999] | % { $p = $_.Split(','); [M]::Hit($p[0], $p[1]) }) -join ' ' }
  if ($a[0] -eq 'rect') { [M]::Rect($a[1]) }
  if ($a[0] -eq 'click') { [void][M]::SetCursorPos([int]$a[1] - 3, [int]$a[2]); Start-Sleep -m 60; [void][M]::SetCursorPos($a[1], $a[2]); Start-Sleep -m 120; [M]::mouse_event(2,0,0,0,0); Start-Sleep -m 60; [M]::mouse_event(4,0,0,0,0); 'ok' }
}`], { stdio: ['pipe', 'pipe', 'inherit'] });
const lines = readline.createInterface({ input: ps.stdout })[Symbol.asyncIterator]();
const mouse = async (line) => { ps.stdin.write(line + '\n'); return (await lines.next()).value; };

const SIGNS = { 0: '0', 1: '.', 2: '-', 8: 'm', 9: 'M', 12: '^', 14: '^', 11: '>', 20: 'X', '-1': 't' };
async function round(scale, settings) {
  const dir = mkdtempSync(path.join(tmpdir(), 'nattugle-')), data = path.join(dir, 'data');
  mkdirSync(data, { recursive: true });
  writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ welcomed: true, window: [40, 40, 940, 640, false], ...settings }));
  const app = await _electron.launch({ executablePath: require('electron'), args: [path.resolve(import.meta.dirname, '../app'), `--force-device-scale-factor=${scale}`], env: { ...process.env, NODE_OPTIONS: '', NATTUGLE_DATA: data, LOCALAPPDATA: dir, APPDATA: dir, NATTUGLE_TEST: '1' } });
  const win = (f) => app.evaluate((e, src) => (0, eval)(`(${src})`)(e.BaseWindow.getAllWindows()[0], globalThis), f.toString());
  const menu = (on) => app.evaluate(async (_, x) => globalThis.nattugle.state().ui.webContents.executeJavaScript(x ? 'document.querySelector("#strip").dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true,clientX:200,clientY:200})),1' : '1'), on);
  await sleep(3500);
  await win((w, g) => { g.closed = 0; w.removeAllListeners('close'); w.on('close', (e) => { e.preventDefault(); g.closed++; }); w.focus(); });
  const hwnd = await win((w) => String(w.getNativeWindowHandle().readUInt32LE(0)));
  const what = `${settings.side_tabs === false ? 'faner øverst' : 'faner på siden'}, tetthet ${settings.density ?? 1}, ${scale * 100} %`, h = [34, 40, 46][settings.density ?? 1];
  for (const big of [false, true]) {
    await win(big ? (w) => w.maximize() : (w) => w.unmaximize());
    await sleep(700);
    const [, T, R] = (await mouse(`rect ${hwnd}`)).split(' ').map(Number), at = (x, y) => [Math.round(R - x * scale), Math.round(T + y * scale)];
    const edge = big ? 8 : 0, points = [];
    for (let y = 1; y < h + 4; y += 4) for (let x = 142; x > 0; x -= 4) points.push(at(x + edge, y + edge).join());
    const hits = (await mouse('hit ' + points.join(' '))).split(' ').map((n) => SIGNS[n] ?? `(${n})`);
    console.log(`== ${what}${big ? ', maksimert' : ''}`);
    for (let i = 0; i < hits.length; i += 36) console.log('  ', hits.slice(i, i + 36).join(''));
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
  app.process().kill();
}
const all = [[1, {}], [1.25, {}], [1, { side_tabs: false }], [1.5, { density: 2 }]];
for (const [scale, s] of all) await round(scale, s).catch((e) => check('runden ble ferdig', false, e.stack));
ps.kill();
console.log(bad ? `${bad} feil` : 'Alt bestått');
process.exit(bad ? 1 : 0);
