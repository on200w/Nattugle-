'use strict';
// Språket i Nattugle. Norsk tekst er nøkkelen, og engelsk står i src/en.json, som kjernen gir ut.
let words = {};

/** `tr('Vis {0}', navn)`: teksten på det valgte språket. Finnes den ikke der, brukes den norske. */
const tr = (s, ...a) => String(words[s] ?? s).replace(/\{(\d)\}/g, (all, i) => (i < a.length ? a[i] : all));

/** Språket PC-en står på. Prøvene kjører på engelske maskiner og leser norsk tekst, så der velges det av NATTUGLE_LANG. */
function system() {
  if (process.env.NATTUGLE_LANG) return process.env.NATTUGLE_LANG;
  if (process.env.NATTUGLE_TEST) return 'nb';
  return require('electron').app?.getPreferredSystemLanguages()[0] || 'nb';
}

module.exports = { tr, system, set: (w) => { words = w || {}; }, words: () => words };
