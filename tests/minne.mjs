// Sammenligner minnebruken på ekte nettsteder med Edge og Chrome på samme maskin. Kjøres på Windows etter installert.mjs.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { screenshot } from './skjermbilde.mjs';

const name = JSON.parse(readFileSync('package.json', 'utf8')).build.productName;
const sites = ['https://www.nrk.no/', 'https://www.vg.no/', 'https://www.theguardian.com/international', 'https://en.wikipedia.org/wiki/Owl', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ps = (c) => execFileSync('powershell', ['-NoProfile', '-Command', c]).toString().trim();
const programs = [JSON.parse(readFileSync('app/package.json', 'utf8')).name, name].map((d) => path.join(process.env.LOCALAPPDATA, 'Programs', d, name + '.exe'));
const browsers = [
  ['Nattugle', programs.find(existsSync), []],
  ['Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', ['--no-first-run', '--no-default-browser-check']],
  ['Edge', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', ['--no-first-run']],
];
for (const [label, exe, args] of browsers) {
  if (!exe || !existsSync(exe)) { console.log(label, 'finnes ikke her'); continue; }
  const data = mkdtempSync(path.join(tmpdir(), 'minne-'));
  const env = { ...process.env, NATTUGLE_DATA: data };
  const own = label === 'Nattugle' ? [] : [`--user-data-dir=${data}`, ...args];
  const root = spawn(exe, own, { env, stdio: 'ignore' });
  await sleep(15e3);
  // Prosessene som hører til dette vinduet, funnet fra den vi startet. Windows bruker prosessnumre om igjen,
  // så et barn må være startet etter forelderen for å telle med. Ellers kan vi stoppe noe som ikke er vårt.
  const tree = `$all=@(Get-CimInstance Win32_Process); $by=@{}; $all | % { $by[[int]$_.ProcessId]=$_ }; $ids=@(${root.pid}); do { $n=$ids.Count; $ids=@($all | ? { $p=$by[[int]$_.ParentProcessId]; $ids -contains $_.ProcessId -or ($ids -contains $_.ParentProcessId -and $p -and $_.CreationDate -ge $p.CreationDate) } | % ProcessId) } while ($ids.Count -gt $n)`;
  const measure = () => ps(`${tree}; $p=Get-CimInstance Win32_PerfRawData_PerfProc_Process | ? { $ids -contains $_.IDProcess }; '{0} MB i {1} prosesser' -f [math]::Round(($p | measure WorkingSetPrivate -Sum).Sum/1MB), @($p).Count`);
  console.log(label, ps(`(Get-Item '${exe}').VersionInfo.ProductVersion`));
  console.log(label, 'tom:', measure());
  for (const u of sites) { spawn(exe, [...own, u], { env, stdio: 'ignore' }); await sleep(8e3); }
  await sleep(20e3);
  console.log(label, `med ${sites.length} nettsteder:`, measure());
  if (process.env.SHOTS) screenshot(path.join(process.env.SHOTS, `ekte-${label}.png`));
  ps(`${tree}; Stop-Process -Id $ids -Force -ErrorAction SilentlyContinue; exit 0`);
  await sleep(3000);
}
