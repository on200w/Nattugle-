// Prøver det brukeren laster ned på en ekte Mac: diskfilen, advarselen, første start, og en hel oppdatering.
import { execFileSync, execSync, spawn, spawnSync } from 'node:child_process';
import { createReadStream, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { screenshot } from './skjermbilde.mjs';
import { seesUi } from './grensesnitt.mjs';

const { build } = JSON.parse(readFileSync('package.json', 'utf8')), meta = readFileSync('app/package.json', 'utf8'), { version } = JSON.parse(meta), arch = process.arch;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(400)) if (await f()) return true; return false; };
const shot = (n) => { if (process.env.SHOTS) screenshot(path.join(process.env.SHOTS, `mac-${n}.png`)); };
const must = (what, ok, more = '') => { console.log(ok ? 'ok  ' : 'FEIL', what, ok ? '' : more); if (!ok) { shot('feil'); process.exit(1); } };
const sh = (file, ...args) => { const r = spawnSync(file, args, { encoding: 'utf8' }); return { ok: r.status === 0, text: (r.stdout + r.stderr).trim() }; };
const app = '/Applications/Nattugle.app', exe = `${app}/Contents/MacOS/Nattugle`;
const plist = (key, a = app) => sh('plutil', '-extract', key, 'raw', `${a}/Contents/Info.plist`).text;
const alive = () => sh('pgrep', '-f', `^${exe}`).text.split('\n').filter(Boolean);
const name = (ext) => build.mac.artifactName.replace('${arch}', arch).replace('${ext}', ext);

rmSync(app, { recursive: true, force: true });
const disk = path.join(tmpdir(), 'nattugle-disk');
must('diskfilen åpnes', sh('hdiutil', 'attach', path.join('dist', name('dmg')), '-mountpoint', disk, '-nobrowse').ok);
must('den har Nattugle og en snarvei til Programmer', ['Nattugle.app', 'Applications'].every((f) => readdirSync(disk).includes(f)), readdirSync(disk).join());
execFileSync('ditto', [`${disk}/Nattugle.app`, app]);
sh('hdiutil', 'detach', disk);
const seal = sh('codesign', '--verify', '--deep', '--strict', '--verbose=2', app);
must('signaturen henger sammen', seal.ok, seal.text);
must('andre programmer får ikke legge kode inn i den', /flags=\S*runtime/.test(sh('codesign', '-dv', app).text), sh('codesign', '-dv', app).text);
must(`versjonen er ${version}`, plist('CFBundleShortVersionString') === version);
must('bygget for riktig prosessor', sh('lipo', '-archs', exe).text === (arch === 'x64' ? 'x86_64' : 'arm64'));
must('motorens lisenser er med', existsSync(`${app}/Contents/Resources/lisenser/LICENSES.chromium.html`));
console.log('     krever macOS', plist('LSMinimumSystemVersion'), '|', sh('spctl', '--assess', '--verbose', app).text);

// Slik kommer den fra en nettleser. macOS skal stoppe den til brukeren godkjenner den.
sh('xattr', '-w', '-r', 'com.apple.quarantine', '0081;00000000;Safari;', app);
spawn('open', [app], { stdio: 'ignore' });
await sleep(8000);
shot('advarsel');
console.log('     startet uten godkjenning:', alive().length > 0);
sh('killall', '-9', 'CoreServicesUIAgent');
for (const p of alive()) try { process.kill(+p); } catch {}
sh('xattr', '-dr', 'com.apple.quarantine', app); // det samme som skjer når brukeren velger «Åpne likevel»

// En nyere versjon, og en liten tjener som later som den er GitHub.
const next = version.replace(/\d+$/, (n) => +n + 1), out = mkdtempSync(path.join(tmpdir(), 'ny-'));
try {
  writeFileSync('app/package.json', meta.replace(`"version": "${version}"`, `"version": "${next}"`));
  execSync(`npm run dist:mac -- --${arch} -c.compression=store "-c.directories.output=${out}" -c.mac.target=zip`, { stdio: 'inherit' });
} finally { writeFileSync('app/package.json', meta); }
const asked = [], sent = [];
const server = createServer((q, a) => {
  const f = path.join(out, path.basename(decodeURIComponent(q.url.split('?')[0])));
  asked.push(q.url); sent.push(...Object.keys(q.headers));
  if (!existsSync(f)) { a.writeHead(404); return a.end(); }
  a.writeHead(200, { 'Content-Length': statSync(f).size });
  createReadStream(f).pipe(a);
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const config = `${app}/Contents/Resources/app-update.yml`, was = readFileSync(config, 'utf8');
must('den ser etter utgivelser på GitHub', /provider: github/.test(was) && /repo: Nattugle-/.test(was), was);
const aim = () => writeFileSync(config, `provider: generic\nurl: http://127.0.0.1:${server.address().port}/\nupdaterCacheDirName: nattugle-chromium-updater\n`);
aim();

const data = mkdtempSync(path.join(tmpdir(), 'data-'));
const start = () => spawn(exe, ['--remote-debugging-port=9333'], { env: { ...process.env, NATTUGLE_DATA: data }, stdio: 'ignore' });
let p = start();
await sleep(9000);
shot('velkommen');
must('den starter', p.exitCode === null);
const key = () => sh('security', 'find-generic-password', '-s', 'Nattugle', '-a', 'passord', '-w').text;
// Nøkkelen lages mens Nattugle starter, og det kan ta tid på en treg maskin.
let k0;
const since = Date.now(), made = await until(() => /^[0-9a-f]{64}$/.test(k0 = key()), 90e3);
must('nøkkelen til passordene ligger i nøkkelringen', made, k0.length > 80 ? k0 : `${k0.length} tegn`);
console.log(`     nøkkelen var der ${Math.round((Date.now() - since) / 1000 + 9)} sekunder etter start`);
const fresh = '/Applications/.Nattugle-ny/Nattugle.app';
must('den nye versjonen er hentet og pakket ut', await until(() => existsSync(`${fresh}/Contents/Info.plist`) && sh('codesign', '--verify', '--deep', '--strict', fresh).ok, 120e3), asked.join());
await sleep(3000);
shot('klar');
// Trykker på «Start på nytt nå», slik brukeren gjør.
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const ui = b.contexts().flatMap((c) => c.pages()).find((x) => x.url().endsWith('/ui.html'));
must('beskjeden vises', !!ui && (await ui.locator('#note').innerText()).includes(next), ui && await ui.locator('#note').innerText());
await ui.evaluate(() => document.querySelector('#note .go').click());
must('nettleseren lukkes', await until(() => p.exitCode !== null, 30e3));
must(`${next} er lagt inn`, await until(() => plist('CFBundleShortVersionString') === next, 20e3), plist('CFBundleShortVersionString'));
must('og åpnes igjen av seg selv', await until(() => alive().length > 0, 30e3));
must('den gamle er ryddet bort', await until(() => !existsSync('/Applications/.Nattugle-ny'), 20e3));
await sleep(8000);
shot('etter-oppdatering');
must('macOS lar den stå', alive().length > 0 && sh('codesign', '--verify', '--deep', '--strict', app).ok);
process.kill(+alive()[0], 'SIGTERM');
must('og kan lukkes', await until(() => !alive().length, 20e3), alive().join());
// Samme data som før: passordene skal kunne leses uten at macOS spør om noe.
p = start(); await sleep(9000); shot('samme-data');
await seesUi(must);
must('nøkkelen er den samme', key() === k0);
const log = existsSync(`${data}/feil.log`) ? readFileSync(`${data}/feil.log`, 'utf8') : '';
must('ingen feil i loggen', !log, log);
p.kill('SIGTERM');
await until(() => p.exitCode !== null, 20e3);
must('ingen fast bruker-ID sendes med', !sent.some((h) => /staging|user-id/.test(h)));
// Mac må vite at Nattugle kan åpne lenker, ellers kan den ikke bli standardnettleser.
const able = sh('osascript', '-l', 'JavaScript', '-e', 'ObjC.import("AppKit"); ObjC.deepUnwrap($.NSWorkspace.sharedWorkspace.URLsForApplicationsToOpenURL($.NSURL.URLWithString("https://vg.no")).valueForKey("path")).join()').text;
must('macOS kjenner den som nettleser', able.includes(app), able);
console.log(asked.join(' '));
server.close();
process.exit(0);
