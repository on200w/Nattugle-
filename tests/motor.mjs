// Prøver hvilken motor tools/motor.mjs velger. Kjør: node tests/motor.mjs
import { readFileSync } from 'node:fs';
import { choose, note } from '../tools/motor.mjs';
import assert from 'node:assert';
const c = Date.parse('2027-01-10T00:00:00Z'), o = '2027-01-01T00:00:00Z', n = '2027-01-09T12:00:00Z';
assert.deepEqual(choose('45.8.2',{'45.8.2':o,'45.8.1':o},c),{ny:'',stor:''});
assert.deepEqual(choose('45.8.2',{'45.8.3':o,'45.10.0':o,'45.11.0':n,'46.0.0-beta.1':o},c),{ny:'45.10.0',stor:''});
assert.deepEqual(choose('45.8.2',{'46.1.0':o,'44.9.9':o},c),{ny:'',stor:'46.1.0'});
const news = JSON.parse(note(readFileSync(new URL('../src/nytt.json', import.meta.url), 'utf8'), '9.9.9'));
assert.equal(news[0].v, '9.9.9');
assert(news[0].engine && news[0].points.length === 1 && news.length > 10);
assert.equal(JSON.parse(note(readFileSync(new URL('../src/nytt.json', import.meta.url), 'utf8').replace(/\r?\n/g, '\r\n'), '9.9.9'))[0].v, '9.9.9', 'linjeskift fra Windows');
const order = (v) => v.split('.').reduce((n, x) => n * 1000 + Number(x), 0);
assert(news.every((n, i) => !i || order(n.v) < order(news[i - 1].v)), 'nyeste øverst');
assert.equal(news[1].v, JSON.parse(readFileSync(new URL('../app/package.json', import.meta.url))).version, 'versjonen mangler tekst i src/nytt.json');
const en = JSON.parse(readFileSync(new URL('../src/en.json', import.meta.url), 'utf8'));
const mangler = news.flatMap((n) => (n.engine ? [] : n.points.flatMap((p) => p.slice(0, 2)))).filter((t) => t && !(t in en));
assert.deepEqual(mangler, [], 'nyheter uten engelsk tekst i src/en.json');
console.log('valget ok');
