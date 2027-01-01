// Lager den engelske nettsiden (docs/en/) av den norske. Kjør på nytt når docs/*.html endres: node tools/side-en.mjs
// Tekstene står i tools/side-en.json. Norsk tekst uten engelsk stopper skriptet, så siden aldri blir halvt oversatt.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const docs = path.join(import.meta.dirname, '..', 'docs');
const { tekst, skript } = JSON.parse(readFileSync(path.join(import.meta.dirname, 'side-en.json'), 'utf8'));
const missing = new Set();
const en = (s) => {
  const t = s.trim();
  if (!t || t in tekst) return t ? s.replace(t, () => tekst[t]) : s;
  if (/[æøåÆØÅ]/.test(t)) missing.add(t);
  return s;
};

function translate(html) {
  // Stiler, kommentarer, skript og tegninger står urørt mens teksten byttes.
  const kept = [];
  const bare = html.replace(/<style.*?<\/style>|<!--.*?-->|<script.*?<\/script>|<svg.*?<\/svg>/gs, (x) => `<!${kept.push(x) - 1}>`);
  const out = bare.split(/(<(?:"[^"]*"|'[^']*'|[^>"'])*>)/).map((part, i) => {
    if (!(i % 2)) return en(part);
    return part.replace(/ (aria-label|alt|title|placeholder|content|data-tittel|data-tekst)="([^"]*)"/g, (_, a, v) => ` ${a}="${en(v)}"`);
  }).join('');
  return out.replace(/<!(\d+)>/g, (_, n) => {
    let x = kept[n];
    if (x.startsWith('<script')) for (const [nb, e] of Object.entries(skript)) x = x.replaceAll(nb, () => e);
    return x;
  }).replace(/<html lang="?n[bo]"?/, '<html lang="en"')
    // Filene ligger ett hakk opp.
    .replace(/(href|src)="(bilder\/|skrift\/|favicon\.ico)/g, '$1="../$2').replace(/url\((skrift\/)/g, 'url(../$1');
}

const switcher = (html, to, text, lang) => html.replace(/(<nav [^>]*>.*?)(<\/nav>)/s, `$1<a href="${to}" lang="${lang}" hreflang="${lang}">${text}</a>$2`);

mkdirSync(path.join(docs, 'en'), { recursive: true });
for (const [from, to] of [['index.html', 'index.html'], ['personvern.html', 'privacy.html']]) {
  let page = translate(readFileSync(path.join(docs, from), 'utf8').replace(/<a href="[^"]*" lang="en" hreflang="en">English<\/a>/, ''))
    .replaceAll('href="personvern.html"', 'href="privacy.html"');
  if (from === 'index.html') page = switcher(page, '../', 'Norsk', 'nb');
  writeFileSync(path.join(docs, 'en', to), page);
}
if (missing.size) { console.error('Mangler engelsk:', [...missing]); process.exit(1); }
