'use strict';
// Bygger filtermotoren i en egen, kortlevd prosess, så minnet byggingen trenger, gis tilbake.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { load } = require('./core');

const BUNDLED = [path.join(__dirname, 'lists'), path.join(__dirname, '../assets/lists')].find((d) => fs.existsSync(d));
const bundled = (file) => zlib.gunzipSync(fs.readFileSync(path.join(BUNDLED, file + '.gz'))).toString();

/** En nedlastet liste brukes bare hvis den ser ut som en filterliste og ikke er mistenkelig kort. */
const looksValid = (text, len) => /^\uFEFF?\s*[!\[]/.test(text) && text.length > len / 3;

function build({ lists, listDir, mine, engineFile, scamFile }) {
  const core = load();
  for (const l of lists.filter((x) => x.used)) {
    let text = bundled(l.file);
    try {
      const fresh = fs.readFileSync(path.join(listDir, l.file), 'utf8');
      if (looksValid(fresh, text.length)) text = fresh;
    } catch {}
    core.op('build_add', { file: l.file, text });
  }
  const [engine, scam] = core.buildFinish(mine);
  for (const [file, data] of [[scamFile, scam], [engineFile, engine]]) {
    fs.writeFileSync(file + '.tmp', data);
    fs.renameSync(file + '.tmp', file);
  }
}

if (process.parentPort) {
  process.parentPort.once('message', ({ data }) => {
    let ok = true;
    try { build(data); } catch (e) { ok = false; console.error(e); }
    process.parentPort.postMessage(ok);
    setTimeout(() => process.exit(0), 50);
  });
}
module.exports = { build, bundled, looksValid };
