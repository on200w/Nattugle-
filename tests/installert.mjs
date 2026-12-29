// Legger inn den ferdige installeren på Windows, starter programmet og ser at det virker. Kjøres i GitHub Actions.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { screenshot } from './skjermbilde.mjs';
import { seesUi } from './grensesnitt.mjs';

const { productName: name, nsis } = JSON.parse(readFileSync('package.json', 'utf8')).build;
const setup = path.resolve('dist', nsis.artifactName.replace('${ext}', 'exe'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const must = (what, ok) => { console.log(ok ? 'ok  ' : 'FEIL', what); if (!ok) process.exit(1); };

console.log(Math.round(statSync(setup).size / 1e6), 'MB');
// Gamle Nattugle 0.2 skal ikke blandes med den nye.
const old = path.join(process.env.LOCALAPPDATA, 'Programs', 'Nattugle');
const listed = () => execFileSync('powershell', ['-NoProfile', '-Command', "Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' | ? DisplayName -like 'Nattugle*' | % { $_.DisplayName + ' | ' + $_.QuietUninstallString }"]).toString().trim().split(/\r?\n/).filter(Boolean);
if (existsSync('tests/gammel/Nattugle-installer.exe')) { execFileSync(path.resolve('tests/gammel/Nattugle-installer.exe'), ['/S']); must('0.2 er lagt inn', existsSync(path.join(old, 'nattugle.exe'))); }
execFileSync(setup, ['/S']);
const apps = listed();
console.log(apps.join('\n'));
must('står i listen over installerte apper', apps.some((x) => x.startsWith(`${name} ${JSON.parse(readFileSync('app/package.json', 'utf8')).version}`)));
const meta = JSON.parse(readFileSync('app/package.json', 'utf8'));
const dir = [meta.name, name].map((d) => path.join(process.env.LOCALAPPDATA, 'Programs', d)).find(existsSync); // 0.2 ligger i «Nattugle»
must('installert for brukeren alene', !!dir);
const reg = (key, value) => { try { return execFileSync('reg', ['query', `HKCU\\Software\\${key}`, ...(value === undefined ? ['/ve'] : ['/v', value])], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split('REG_SZ')[1]?.trim(); } catch { return undefined; } };
const caps = reg('RegisteredApplications', 'Nattugle');
must('meldt til Windows som nettleser', caps === 'Software\\Clients\\StartMenuInternet\\Nattugle\\Capabilities' && reg(`${caps.slice(9)}\\URLAssociations`, 'https') === 'NattugleURL' && reg(`${caps.slice(9)}\\FileAssociations`, '.html') === 'NattugleHTML');
const snarvei = path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', name + '.lnk');
must('snarvei i Start-menyen', existsSync(snarvei));
must('lisensene ligger i egen mappe', existsSync(path.join(dir, 'resources', 'lisenser', 'LICENSES.chromium.html')) && !readdirSync(dir).some((f) => /\.html$/.test(f)));
const command = reg('Classes\\NattugleURL\\shell\\open\\command');
must(`lenker åpnes med programmet (${command})`, command === `"${path.join(dir, name + '.exe')}" -- "%1"`);
const data = mkdtempSync(path.join(tmpdir(), 'nattugle-'));
const p = spawn(path.join(dir, name + '.exe'), ['--remote-debugging-port=9333'], { env: { ...process.env, NATTUGLE_DATA: data }, stdio: 'ignore' });
let code = null;
p.on('exit', (c) => { code = c; });
const built = path.join(data, `filters-${JSON.parse(readFileSync('app/package.json', 'utf8')).version}.dat`), t0 = Date.now();
while (!existsSync(built) && code === null && Date.now() - t0 < 60e3) await sleep(250);
console.log('filtre etter', Math.round((Date.now() - t0) / 1000), 's:', readdirSync(data).join(', '));
if (existsSync(path.join(data, 'feil.log'))) console.log(readFileSync(path.join(data, 'feil.log'), 'utf8'));
must('programmet kjører', code === null);
must('filtrene er bygget', existsSync(built));
await seesUi(must);
if (process.env.SHOTS) screenshot(path.join(process.env.SHOTS, 'installert.png'));
// Som når Windows åpner en lenke mens nettleseren kjører
execFileSync(path.join(dir, name + '.exe'), ['--', 'https://example.com/?fra=windows'], { env: { ...process.env, NATTUGLE_DATA: data }, stdio: 'ignore', timeout: 30e3 });
// En side som er lastet ned og åpnet fra disken, skal ikke kunne lese filene rundt seg.
let answer = '';
const server = createServer((q, r) => { answer ||= new URL(q.url, 'http://x').searchParams.get('svar') || ''; r.end(); }).listen(0, '127.0.0.1');
await sleep(100);
writeFileSync(path.join(data, 'nabo.txt'), 'hemmelig');
writeFileSync(path.join(data, 'side.html'), `<script>fetch('nabo.txt').then((r) => r.text()).then((t) => 'leste ' + t, () => 'stengt').then((s) => { new Image().src = 'http://127.0.0.1:${server.address().port}/?svar=' + s; });</script>`);
execFileSync(path.join(dir, name + '.exe'), ['--', path.join(data, 'side.html')], { env: { ...process.env, NATTUGLE_DATA: data }, stdio: 'ignore', timeout: 30e3 });
for (let i = 0; i < 80 && !answer; i++) await sleep(250);
server.close();
must(`en lokal side leser ikke andre filer (${answer})`, answer === 'stengt');
await sleep(4000);
const fonster = execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${p.pid}).MainWindowTitle; (Get-Process -Id ${p.pid}).CloseMainWindow()`]).toString();
for (let i = 0; i < 40 && code === null; i++) await sleep(250);
must(`lukkes pent (${fonster.trim().replace(/\s+/g, ' ')})`, code === 0);
must('økten er lagret', existsSync(path.join(data, 'session.json')));
must('lenken fra Windows ble åpnet', readFileSync(path.join(data, 'session.json'), 'utf8').includes('example.com/?fra=windows'));

// 0.2 kan fjernes uten å røre den nye, og den nye kan fjernes og legges inn igjen.
if (existsSync(path.join(old, 'avinstaller.exe'))) {
  execFileSync(path.join(old, 'avinstaller.exe'), ['/S']);
  for (let i = 0; i < 60 && existsSync(old); i++) await sleep(250);
  must('0.2 er borte, den nye er igjen', !existsSync(old) && existsSync(path.join(dir, name + '.exe')));
}
const un = readdirSync(dir).find((f) => /^Uninstall .*\.exe$/.test(f));
execFileSync(path.join(dir, un), ['/currentuser', '/S']);
for (let i = 0; i < 120 && (existsSync(path.join(dir, name + '.exe')) || listed().length); i++) await sleep(250);
must('avinstalleres helt', !existsSync(path.join(dir, name + '.exe')) && !listed().length);
must('snarveien er fjernet', !existsSync(snarvei));
must('ikke lenger meldt som nettleser', !reg('RegisteredApplications', 'Nattugle') && reg('Classes\\NattugleURL') === undefined && !reg('Classes\\.html\\OpenWithProgids', 'NattugleHTML'));
execFileSync(setup, ['/S']);
must('kan legges inn igjen', existsSync(path.join(dir, name + '.exe')));
