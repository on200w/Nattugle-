// Legger inn den ferdige installeren på Windows, starter programmet og ser at det virker. Kjøres i GitHub Actions.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { screenshot } from './skjermbilde.mjs';

const name = JSON.parse(readFileSync('package.json', 'utf8')).build.productName;
const setup = path.resolve('dist', name.replace(' ', '-') + '-installer.exe');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const must = (what, ok) => { console.log(ok ? 'ok  ' : 'FEIL', what); if (!ok) process.exit(1); };

console.log(Math.round(statSync(setup).size / 1e6), 'MB');
execFileSync(setup, ['/S']);
const dir = [path.join(process.env.LOCALAPPDATA, 'Programs', name), path.join(process.env.LOCALAPPDATA, 'Programs', 'nattugle')].find(existsSync);
must('installert for brukeren alene', !!dir);
const data = mkdtempSync(path.join(tmpdir(), 'nattugle-'));
const p = spawn(path.join(dir, name + '.exe'), [], { env: { ...process.env, NATTUGLE_DATA: data }, stdio: 'ignore' });
let code = null;
p.on('exit', (c) => { code = c; });
const built = path.join(data, `filters-${JSON.parse(readFileSync('app/package.json', 'utf8')).version}.dat`), t0 = Date.now();
while (!existsSync(built) && code === null && Date.now() - t0 < 60e3) await sleep(250);
console.log('filtre etter', Math.round((Date.now() - t0) / 1000), 's:', readdirSync(data).join(', '));
if (existsSync(path.join(data, 'feil.log'))) console.log(readFileSync(path.join(data, 'feil.log'), 'utf8'));
must('programmet kjører', code === null);
must('filtrene er bygget', existsSync(built));
if (process.env.SHOTS) screenshot(path.join(process.env.SHOTS, 'installert.png'));
const fonster = execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${p.pid}).MainWindowTitle; (Get-Process -Id ${p.pid}).CloseMainWindow()`]).toString();
for (let i = 0; i < 40 && code === null; i++) await sleep(250);
must(`lukkes pent (${fonster.trim().replace(/\s+/g, ' ')})`, code === 0);
must('økten er lagret', existsSync(path.join(data, 'session.json')));
