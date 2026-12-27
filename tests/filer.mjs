// Skadede og låste datafiler skal ikke koste brukeren innstillinger eller bokmerker. Bruker ikke nettleseren, bare lageret.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

if (process.argv[2] === 'start') {
  // Én start av nettleseren: les, endre litt, lagre.
  const store = createRequire(import.meta.url)('../app/store.js');
  store.open(process.argv[3], []);
  const bookmarks = store.op('marks');
  store.op('set', { key: 'density', value: 2 });
  store.save({ tabs: [], active: 0 });
  console.log(JSON.stringify({ base: store.settings.base, bookmarks, trouble: store.trouble }));
  process.exit(0);
}
let bad = 0;
const check = (name, ok, extra) => { console.log(ok ? 'ok  ' : 'FEIL', name, ok ? '' : JSON.stringify(extra)); if (!ok) bad++; };
const start = (dir) => JSON.parse(execFileSync(process.execPath, [new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'), 'start', dir]).toString());
const good = { 'settings.json': JSON.stringify({ base: '#102030', welcomed: true }), 'bookmarks.json': JSON.stringify([{ url: 'https://a.no/', title: 'A' }]) };
const fresh = (files) => { const d = mkdtempSync(path.join(tmpdir(), 'filer-')); for (const [n, t] of Object.entries({ ...good, ...files })) writeFileSync(path.join(d, n), t); return d; };
const has = (r) => r.base === '#102030' && JSON.stringify(r.bookmarks).includes('https://a.no/');

let d = fresh(), r = start(d);
check('hele filer leses uten beskjed', has(r) && !r.trouble.length, r);
check('det ligger en kopi', ['settings.json.bak', 'bookmarks.json.bak'].every((f) => existsSync(path.join(d, f))));
for (const [what, text] of [['halv', '{"base":"#1020'], ['tom', ''], ['full av nuller', '\0'.repeat(300)], ['av feil slag', '7']]) {
  for (const f of Object.keys(good)) writeFileSync(path.join(d, f), text);
  r = start(d);
  check(`fil som er ${what}: kopien brukes, og brukeren får vite det`, has(r) && r.trouble.length === 2 && r.trouble.every((t) => t.includes('kopien')), r);
  check('  den skadede er tatt vare på', readFileSync(path.join(d, 'settings.json.skadet'), 'utf8') === text);
  r = start(d);
  check('  neste start er som før', has(r) && !r.trouble.length, r);
}
d = fresh({ 'settings.json': '{"base":', 'bookmarks.json': '[{"url":' });
r = start(d);
check('uten kopi: standard, og de skadede er tatt vare på', r.trouble.length === 2 && r.trouble[0].includes('settings.json.skadet') && readFileSync(path.join(d, 'bookmarks.json.skadet'), 'utf8') === '[{"url":', r);
d = fresh({ 'settings.json': '\uFEFF' + good['settings.json'] });
check('lagret fra Notisblokk med BOM', has(start(d)));
// En mappe med samme navn kan ikke leses som fil, på samme måte som en fil et annet program holder.
d = mkdtempSync(path.join(tmpdir(), 'filer-'));
mkdirSync(path.join(d, 'settings.json'));
writeFileSync(path.join(d, 'bookmarks.json'), good['bookmarks.json']);
r = start(d);
check('en låst fil blir ikke skrevet over', r.trouble.length === 1 && r.trouble[0].includes('lagres ikke') && existsSync(path.join(d, 'settings.json')) && JSON.stringify(r.bookmarks).includes('a.no'), r);
d = mkdtempSync(path.join(tmpdir(), 'filer-'));
check('første start gir ingen beskjed', !start(d).trouble.length);
console.log(bad ? `${bad} feil` : 'Alt bestått');
process.exit(bad ? 1 : 0);
