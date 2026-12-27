// Prøver hele oppdateringen på Windows: en installert Nattugle finner en nyere versjon, henter den og legger den inn når den lukkes.
// Kjøres etter installert.mjs. Utgivelsen etterlignes av en liten tjener på maskinen.
import { execFileSync, execSync, spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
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
writeFileSync(config, `provider: generic\nurl: http://127.0.0.1:${server.address().port}/\nupdaterCacheDirName: ${name}-updater\n`);
const installed = () => { try { return ps(`(Get-Item '${exe}').VersionInfo.ProductVersion`); } catch { return ''; } };
must(`har ${version} (${installed()})`, installed().startsWith(version));

// Snarveien i Start-menyen kan forsvinne. Da skal oppdateringen legge den tilbake, ellers finner ikke Windows-søket Nattugle.
const link = path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', build.productName + '.lnk');
const target = () => { try { return ps(`(New-Object -ComObject WScript.Shell).CreateShortcut('${link}').TargetPath`); } catch { return ''; } };
const inStart = () => { try { return ps(`(Get-StartApps | ? Name -eq '${build.productName}').AppID`); } catch { return ''; } };
must('snarveien finnes før oppdateringen', existsSync(link));
rmSync(link);

const p = spawn(exe, [], { env: { ...process.env, NATTUGLE_DATA: mkdtempSync(path.join(tmpdir(), 'data-')) }, stdio: 'ignore' });
let done = false;
p.on('exit', () => { done = true; });
must('den nye versjonen er hentet', await until(() => existsSync(path.join(process.env.LOCALAPPDATA, `${name}-updater`, 'pending', 'update-info.json')), 90e3));
await sleep(5000);
ps(`(Get-Process -Id ${p.pid}).CloseMainWindow()`);
must('nettleseren lukkes', await until(() => done, 20e3));
must(`${next} er lagt inn (${installed()})`, await until(() => installed().startsWith(next), 90e3));
must('snarveien er lagt tilbake', await until(() => existsSync(link), 30e3));
must(`den peker på programmet (${target()})`, target().toLowerCase() === exe.toLowerCase());
must(`Start-menyen viser Nattugle (${inStart()})`, await until(() => inStart() === build.appId, 60e3));
// En snarvei som er der, skal bli stående gjennom neste oppdatering.
execFileSync(path.join(out, build.nsis.artifactName.replace('${ext}', 'exe')), ['/S', '--updated']);
must('snarveien blir stående', existsSync(link) && await until(() => inStart() === build.appId, 60e3));
console.log(asked.join(' '), '|', [...new Set(sent)].join(' '));
must('ingen fast bruker-ID sendes med', !sent.some((h) => /staging|user-id/.test(h)));
server.close();
process.exit(0);
