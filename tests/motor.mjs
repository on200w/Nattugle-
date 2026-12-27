// Prøver hvilken motor tools/motor.mjs velger. Kjør: node tests/motor.mjs
import { choose } from '../tools/motor.mjs';
import assert from 'node:assert';
const c = Date.parse('2027-01-10T00:00:00Z'), o = '2027-01-01T00:00:00Z', n = '2027-01-09T12:00:00Z';
assert.deepEqual(choose('45.8.2',{'45.8.2':o,'45.8.1':o},c),{ny:'',stor:''});
assert.deepEqual(choose('45.8.2',{'45.8.3':o,'45.10.0':o,'45.11.0':n,'46.0.0-beta.1':o},c),{ny:'45.10.0',stor:''});
assert.deepEqual(choose('45.8.2',{'46.1.0':o,'44.9.9':o},c),{ny:'',stor:'46.1.0'});
console.log('valget ok');
