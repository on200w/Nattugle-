import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
const exe = createRequire(import.meta.url)('electron');
const sites = ['https://www.nrk.no/', 'https://www.vg.no/', 'https://www.vg.no/sport', 'https://www.theguardian.com/international', 'https://en.wikipedia.org/wiki/Owl', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'];
const V = {
  storrelse: { N_FLAGS: 'js-flags=--optimize-for-size' }, semi: { N_FLAGS: 'js-flags=--max-semi-space-size=4' },
  'storrelse-semi': { N_FLAGS: 'js-flags=--optimize-for-size --max-semi-space-size=4' }, 'per-nettsted': { N_FLAGS: 'process-per-site' },
  svak: { N_FLAGS: 'enable-low-end-device-mode' }, press: { N_PRESS: '1' }, gc: { N_PRESS: 'gc' },
  alt: { N_FLAGS: 'process-per-site|js-flags=--optimize-for-size --max-semi-space-size=4', N_PRESS: '1' },
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ps = (c) => execFileSync('powershell', ['-NoProfile', '-Command', c]).toString().trim();
const measure = (data) => {
  const rows = JSON.parse(ps(`$a=@{}; Get-CimInstance Win32_Process -Filter "Name='electron.exe'" | % { $a[[int]$_.ProcessId]=$_.CommandLine }; ConvertTo-Json -Compress @(Get-CimInstance Win32_PerfRawData_PerfProc_Process | ? { $a.ContainsKey([int]$_.IDProcess) } | % { @{ w=$_.WorkingSetPrivate; p=$_.PrivateBytes; c=$a[[int]$_.IDProcess] } })`));
  const by = {}; let w = 0, p = 0;
  for (const r of rows) { const t = /--type=(\S+)/.exec(r.c)?.[1] || 'hoved'; (by[t] ??= []).push(Math.round(r.w / 1048576)); w += r.w; p += r.p; }
  return `${Math.round(w / 1048576)} MB (privat ${Math.round(p / 1048576)}) ${JSON.stringify(by)}`;
};
const name = process.argv[2];
for (const label of ['gammel', 'app', 'gammel', 'app']) {
  const extra = {};
  const data = mkdtempSync(path.join(tmpdir(), 'm-'));
  writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ welcomed: true }));
  const env = { ...process.env, NATTUGLE_DATA: data, ...extra };
  const go = (...a) => spawn(exe, [label, ...a], { env, stdio: 'inherit' });
  go();
  await sleep(40e3);
  console.log('RES', label, 'tom', measure());
  for (const u of sites) { go(u); await sleep(6e3); }
  await sleep(22e3);
  console.log('RES', label, 'sider', measure());
  ps("Stop-Process -Name electron -Force -ErrorAction SilentlyContinue; exit 0");
  await sleep(2500);
}
