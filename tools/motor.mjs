// Finner ut hvilken Electron Nattugle skal ha. Kjøres av oppdater.yml, som leser svarene fra GITHUB_OUTPUT.
//   ny       en rettelse innen samme hovedversjon, minst ett døgn gammel. Den kan tas inn uten at noen ser på den.
//   stor     en ny hovedversjon. Den kan endre hvordan ting virker, så eieren bestemmer.
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const parts = (v) => v.split('.').map(Number);
const newer = (a, b) => { const x = parts(a), y = parts(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };

/** `times` er når hver utgave kom. Det første døgnet står en utgave urørt, så en feil eller et angrep rekker å bli oppdaget. */
export function choose(now, times, clock = Date.now()) {
  const ready = Object.keys(times).filter((v) => /^\d+\.\d+\.\d+$/.test(v) && clock - Date.parse(times[v]) >= 864e5);
  const best = (list) => list.reduce((a, b) => (newer(b, a) ? b : a), now);
  const ny = best(ready.filter((v) => parts(v)[0] === parts(now)[0])), stor = best(ready);
  return { ny: ny === now ? '' : ny, stor: parts(stor)[0] > parts(now)[0] ? stor : '' };
}

/** Brukere som har hoppet over flere versjoner, ser også denne. */
export const note = (text, v) => text.replace(/^\[\r?\n/, `[\n  {"v": "${v}", "engine": true, "points": [\n    ["Sikkerhetsrettelser", "Motoren er oppdatert."]\n  ]},\n`);

if (process.argv[2] === 'nytt') {
  writeFileSync('src/nytt.json', note(readFileSync('src/nytt.json', 'utf8'), JSON.parse(readFileSync('app/package.json')).version));
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const now = JSON.parse(readFileSync('package.json')).devDependencies.electron;
  const info = JSON.parse(execFileSync('npm view electron versions time --json', { shell: true, maxBuffer: 64e6 }));
  const times = Object.fromEntries(info.versions.map((v) => [v, info.time[v]])); // bare utgaver som fortsatt finnes
  const r = choose(now, times);
  console.log(`Har ${now}. Rettelse: ${r.ny || 'ingen'}. Ny hovedversjon: ${r.stor || 'ingen'}.`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `ny=${r.ny}\nstor=${r.stor}\n`);
}
