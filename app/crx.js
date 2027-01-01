'use strict';
const { tr } = require('./lang');
// Leser pakkene utvidelser kommer i (CRX3), og godtar bare dem som er signert av utvidelsen selv.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const MAX_FILES = 20000, MAX_SIZE = 500e6;

/** Id-en er de første 16 bytene av nøkkelens SHA-256, skrevet med a–p i stedet for 0–f. */
const idOf = (key) => [...crypto.createHash('sha256').update(key).digest('hex').slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');

/** Feltene i en protobuf-melding: [[nummer, bytes]]. Bare felter med lengde trengs her. */
function fields(b) {
  const out = [];
  let i = 0;
  const int = () => { let n = 0, k = 1, c; do { if (i >= b.length || k > 2 ** 35) throw new Error(tr('Ugyldig pakke')); c = b[i++]; n += (c & 127) * k; k *= 128; } while (c & 128); return n; };
  while (i < b.length) {
    const tag = int(), kind = tag % 8;
    if (kind === 0) int();
    else if (kind === 2) { const n = int(); if (i + n > b.length) throw new Error(tr('Ugyldig pakke')); out.push([Math.floor(tag / 8), b.subarray(i, i += n)]); }
    else throw new Error(tr('Ugyldig pakke'));
  }
  return out;
}
const get = (list, n) => list.find(([k]) => k === n)?.[1];

/** Sjekker signaturen og returnerer { key, zip }. `id` er utvidelsen brukeren ba om. */
function open(b, id) {
  if (b.length < 16 || b.toString('latin1', 0, 4) !== 'Cr24' || b.readUInt32LE(4) !== 3) throw new Error(tr('Dette er ikke en utvidelse'));
  const size = b.readUInt32LE(8), head = fields(b.subarray(12, 12 + size)), zip = b.subarray(12 + size), signed = get(head, 10000);
  const key = signed && head.filter(([n]) => n === 2).map(([, p]) => fields(p)).find((p) => get(p, 1) && idOf(get(p, 1)) === id);
  if (!key || idOf(get(key, 1)) !== [...get(fields(signed), 1).toString('hex')].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('')) throw new Error(tr('Pakken tilhører en annen utvidelse'));
  const len = Buffer.alloc(4);
  len.writeUInt32LE(signed.length);
  const ok = crypto.createVerify('sha256').update('CRX3 SignedData\0').update(len).update(signed).update(zip).verify({ key: get(key, 1), format: 'der', type: 'spki' }, get(key, 2));
  if (!ok) throw new Error(tr('Signaturen stemmer ikke'));
  return { key: get(key, 1), zip };
}

/** Filene i en zip: [[navn, innhold]]. Navn som peker ut av mappen, og for store pakker, blir avvist. */
function unzip(b) {
  let end = b.length - 22;
  while (end >= 0 && b.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error(tr('Pakken er skadet'));
  const count = b.readUInt16LE(end + 10), out = [];
  if (count > MAX_FILES) throw new Error(tr('Pakken er for stor'));
  let at = b.readUInt32LE(end + 16), total = 0;
  for (let n = 0; n < count; n++) {
    if (b.readUInt32LE(at) !== 0x02014b50) throw new Error(tr('Pakken er skadet'));
    const method = b.readUInt16LE(at + 10), packed = b.readUInt32LE(at + 20), size = b.readUInt32LE(at + 24), nameLen = b.readUInt16LE(at + 28), start = b.readUInt32LE(at + 42);
    const name = b.toString('utf8', at + 46, at + 46 + nameLen).replaceAll('\\', '/');
    at += 46 + nameLen + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
    if (name.endsWith('/') || name.startsWith('_metadata/')) continue;
    if (/[\0-\x1f:*?"<>|]/.test(name) || name.split('/').some((p) => !p || /^\.\.?$/.test(p) || /[. ]$/.test(p))) throw new Error(tr('Pakken har et ugyldig filnavn'));
    if ((total += size) > MAX_SIZE) throw new Error(tr('Pakken er for stor'));
    const from = start + 30 + b.readUInt16LE(start + 26) + b.readUInt16LE(start + 28), raw = b.subarray(from, from + packed);
    const data = method === 0 ? raw : method === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: Math.max(size, 1) }) : null;
    if (data?.length !== size) throw new Error(tr('Pakken er skadet'));
    out.push([name, data]);
  }
  return out;
}

/** Pakker ut til `dir`, som må være ny. Nøkkelen skrives i manifestet, så utvidelsen beholder id-en sin. */
function extract(files, key, dir) {
  for (const [name, data] of files) {
    const f = path.join(dir, name);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, name === 'manifest.json' ? JSON.stringify({ ...manifest(files), key: key.toString('base64') }) : data);
  }
}
const json = (b) => JSON.parse(b.toString('utf8').replace(/^\uFEFF/, ''));
function manifest(files) {
  const m = files.find(([n]) => n === 'manifest.json');
  if (!m) throw new Error(tr('Pakken mangler manifest'));
  return json(m[1]);
}

module.exports = { open, unzip, extract, manifest, json, idOf };
