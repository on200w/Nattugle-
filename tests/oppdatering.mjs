// Prøver hele oppdateringen på Windows: en installert Nattugle finner en nyere versjon, henter den og legger den inn når den lukkes.
// Kjøres etter installert.mjs. Utgivelsen etterlignes av en liten tjener på maskinen.
import { execFileSync, execSync, spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { createServer as secure } from 'node:https';
import { tmpdir } from 'node:os';
import path from 'node:path';

const { build } = JSON.parse(readFileSync('package.json', 'utf8')), meta = readFileSync('app/package.json', 'utf8'), { name, version } = JSON.parse(meta);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(500)) if (f()) return true; return false; };
const must = (what, ok) => { console.log(ok ? 'ok  ' : 'FEIL', what); if (!ok) process.exit(1); };
const ps = (c) => execFileSync('powershell', ['-NoProfile', '-Command', c]).toString().trim();

// Den nyere versjonen er den samme koden med høyere nummer, pakket raskt.
const next = version.replace(/\d+$/, (n) => +n + 1), out = mkdtempSync(path.join(tmpdir(), 'ny-'));
try {
  writeFileSync('app/package.json', meta.replace(`"version": "${version}"`, `"version": "${next}"`));
  execSync(`npx electron-builder --win --x64 --publish never -c.compression=store "-c.directories.output=${out}"`, { stdio: 'inherit' });
} finally { writeFileSync('app/package.json', meta); }

const asked = [], sent = [];
const server = createServer((q, a) => {
  const f = path.join(out, path.basename(decodeURIComponent(q.url.split('?')[0])));
  asked.push(q.url);
  sent.push(...Object.keys(q.headers));
  if (!existsSync(f)) { a.writeHead(404); return a.end(); }
  a.writeHead(200, { 'Content-Length': statSync(f).size });
  createReadStream(f).pipe(a);
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));

const dir = [name, build.productName].map((d) => path.join(process.env.LOCALAPPDATA, 'Programs', d)).find(existsSync), exe = path.join(dir, build.productName + '.exe');
const config = path.join(dir, 'resources', 'app-update.yml');
must('den installerte ser etter utgivelser på GitHub', /provider: github/.test(readFileSync(config, 'utf8')) && /repo: Nattugle-/.test(readFileSync(config, 'utf8')));
const installed = () => { try { return ps(`(Get-Item '${exe}').VersionInfo.ProductVersion`); } catch { return ''; } };
must(`har ${version} (${installed()})`, installed().startsWith(version));

// Snarveien i Start-menyen kan forsvinne. Da skal oppdateringen legge den tilbake, ellers finner ikke Windows-søket Nattugle.
const link = path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', build.productName + '.lnk');
const target = (l = link) => { try { return ps(`(New-Object -ComObject WScript.Shell).CreateShortcut('${l}').TargetPath`); } catch { return ''; } };
const inStart = () => { try { return ps(`(Get-StartApps | ? Name -eq '${build.productName}').AppID`); } catch { return ''; } };
must('snarveien finnes før oppdateringen', existsSync(link));
// Prøvene av utviklingsutgaven kan ha latt motoren lage sin egen snarvei med samme app-ID. Da viser Start-menyen den i stedet.
rmSync(path.join(path.dirname(link), 'Electron.lnk'), { force: true });
const entries = () => `${ps("Get-StartApps | ? { $_.Name -match 'nattugle|electron' -or $_.AppID -match 'nattugle|electron' } | % { $_.Name + ' = ' + $_.AppID }")} | ${readdirSync(path.dirname(link)).join(', ')} | ${target()}`;
console.log('     før varselet:', entries());
must('Start-menyen viser Nattugle før varselet', await until(() => inStart() === build.appId, 60e3));
// Det første varselet om e-post får Windows til å skrive om snarveien. Programmet skal fortsatt finnes i Start-menyen etterpå.
{
  const tmp = mkdtempSync(path.join(tmpdir(), 'post-')), data = path.join(tmp, 'data'), key = path.join(tmp, 'k.pem'), cert = path.join(tmp, 'c.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '2', '-subj', '/CN=nattugle-test'], { stdio: 'ignore' });
  const pin = createHash('sha256').update(execFileSync('openssl', ['pkey', '-pubout', '-outform', 'DER', '-in', key])).digest('base64');
  let feeds = 0;
  const mail = secure({ key: readFileSync(key), cert: readFileSync(cert) }, (q, a) => { if (!q.url.endsWith('/feed/atom')) { a.writeHead(404); return a.end(); } a.writeHead(200, { 'Content-Type': 'application/atom+xml' }); a.end(`<feed><fullcount>${feeds++ ? 3 : 1}</fullcount></feed>`); }).listen(0, '127.0.0.1');
  await new Promise((r) => mail.once('listening', r));
  mkdirSync(data); writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ welcomed: true, news: false, mail: 'gmail' }));
  const before = statSync(link).mtimeMs;
  const n = spawn(exe, ['--no-proxy-server', `--host-resolver-rules=MAP mail.google.com:443 127.0.0.1:${mail.address().port}`, `--ignore-certificate-errors-spki-list=${pin}`], { env: { ...process.env, NATTUGLE_DATA: data }, stdio: 'ignore' });
  let gone = false;
  n.on('exit', () => { gone = true; });
  must('e-posten sjekkes to ganger', await until(() => feeds > 1, 200e3));
  await sleep(10e3);
  ps(`(Get-Process -Id ${n.pid}).CloseMainWindow()`);
  must('nettleseren lukkes etter varselet', await until(() => gone, 20e3));
  mail.close();
  console.log(`     etter varselet, snarveien ${statSync(link).mtimeMs === before ? 'er urørt' : 'ble skrevet om'}:`, entries());
  must('Start-menyen viser fortsatt Nattugle', await until(() => inStart() === build.appId, 60e3));
  must('med riktig mål, og bare én snarvei', target().toLowerCase() === exe.toLowerCase() && readdirSync(path.dirname(link)).filter((f) => /nattugle/i.test(f)).length === 1);
}
writeFileSync(config, `provider: generic\nurl: http://127.0.0.1:${server.address().port}/\nupdaterCacheDirName: ${name}-updater\n`);
rmSync(link);
// Brukes en snarvei mens filene byttes ut, peker Windows den til den gamle versjonen i en midlertidig mappe som så slettes.
const desk = path.join(ps("[Environment]::GetFolderPath('Desktop')"), build.productName + '.lnk'), wrong = path.join(tmpdir(), 'nsaTest.tmp', 'old-install', build.productName + '.exe');
const aim = (l, to) => ps(`$s = (New-Object -ComObject WScript.Shell).CreateShortcut('${l}'); $s.TargetPath = '${to}'; $s.Save()`);
must('snarveien på skrivebordet finnes', existsSync(desk));
aim(desk, wrong);

const p = spawn(exe, [], { env: { ...process.env, NATTUGLE_DATA: mkdtempSync(path.join(tmpdir(), 'data-')) }, stdio: 'ignore' });
let done = false;
p.on('exit', () => { done = true; });
must('den nye versjonen er hentet', await until(() => existsSync(path.join(process.env.LOCALAPPDATA, `${name}-updater`, 'pending', 'update-info.json')), 90e3));
await sleep(5000);
aim(desk, wrong); // programmet har rettet den ved start, og nå skal installeren gjøre det
ps(`(Get-Process -Id ${p.pid}).CloseMainWindow()`);
must('nettleseren lukkes', await until(() => done, 20e3));
must(`${next} er lagt inn (${installed()})`, await until(() => installed().startsWith(next), 90e3));
must('snarveien er lagt tilbake', await until(() => existsSync(link), 30e3));
must(`den peker på programmet (${target()})`, target().toLowerCase() === exe.toLowerCase());
console.log('     etter oppdateringen:', entries());
must(`Start-menyen viser Nattugle (${inStart()})`, await until(() => inStart() === build.appId, 60e3));
must(`den på skrivebordet er rettet (${target(desk)})`, target(desk).toLowerCase() === exe.toLowerCase());
// En snarvei som er der, skal bli stående gjennom neste oppdatering.
// Denne gangen som etter «Start på nytt nå»: installeringen vises, og Nattugle åpnes igjen av seg selv.
const running = () => ps(`@(Get-CimInstance Win32_Process | ? { $_.ExecutablePath -eq '${exe}' -and $_.CommandLine -notmatch '--type=' }).ProcessId`), t0 = Date.now();
const setup = spawn(path.join(out, build.nsis.artifactName.replace('${ext}', 'exe')), ['--updated', '--force-run'], { stdio: 'ignore' });
must('installeringen vises', await until(() => +ps(`@(Get-Process | ? { $_.Id -eq ${setup.pid} -and $_.MainWindowHandle -ne 0 }).Count`) > 0, 30e3));
must('Nattugle åpnes igjen etter oppdateringen', await until(() => !!running(), 120e3));
console.log(`     det tok ${Math.round((Date.now() - t0) / 1000)} sekunder`);
await sleep(4000);
ps(`Get-Process -Id ${running().split(/\s+/)[0]} | % { $_.CloseMainWindow() }`);
must('og kan lukkes', await until(() => !running(), 30e3));
must('snarveien blir stående', existsSync(link) && await until(() => inStart() === build.appId, 60e3));
// Nattugle retter også snarveiene selv når den starter, uten en oppdatering.
aim(desk, wrong);
const again = spawn(exe, [], { env: { ...process.env, NATTUGLE_DATA: mkdtempSync(path.join(tmpdir(), 'data-')) }, stdio: 'ignore' });
must('snarveien rettes ved start', await until(() => target(desk).toLowerCase() === exe.toLowerCase(), 40e3));
ps(`(Get-Process -Id ${again.pid}).CloseMainWindow()`);
console.log(asked.join(' '), '|', [...new Set(sent)].join(' '));
must('ingen fast bruker-ID sendes med', !sent.some((h) => /staging|user-id/.test(h)));
server.close();
process.exit(0);
