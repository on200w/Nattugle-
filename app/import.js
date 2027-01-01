'use strict';
const { tr } = require('./lang');
// Henter bokmerker fra andre nettlesere på maskinen. Alt skjer lokalt, og filene deres blir bare lest.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { MAC } = require('./mac');
/** På Mac ligger alt samlet. Safari lar ikke andre lese bokmerkene, så derfra må brukeren lage en fil. */
const SUPPORT = process.env.NATTUGLE_SUPPORT || path.join(os.homedir(), 'Library/Application Support');
const LOCAL = process.env.LOCALAPPDATA || '', ROAMING = process.env.APPDATA || '';
/** Nettlesere bygget på Chromium har én mappe per profil, og bokmerkene i JSON. */
const CHROMIUM = MAC ? [
  ['Chrome', 'Google/Chrome'], ['Edge', 'Microsoft Edge'], ['Brave', 'BraveSoftware/Brave-Browser'], ['Vivaldi', 'Vivaldi'], ['Chromium', 'Chromium'], ['Arc', 'Arc/User Data'],
  ['Opera', 'com.operasoftware.Opera'], ['Opera GX', 'com.operasoftware.OperaGX'],
].map(([name, dir]) => [name, path.join(SUPPORT, dir)]) : [
  ['Chrome', path.join(LOCAL, 'Google/Chrome/User Data')], ['Edge', path.join(LOCAL, 'Microsoft/Edge/User Data')], ['Brave', path.join(LOCAL, 'BraveSoftware/Brave-Browser/User Data')],
  ['Vivaldi', path.join(LOCAL, 'Vivaldi/User Data')], ['Chromium', path.join(LOCAL, 'Chromium/User Data')], ['Opera', path.join(ROAMING, 'Opera Software/Opera Stable')], ['Opera GX', path.join(ROAMING, 'Opera Software/Opera GX Stable')],
];
const FIREFOX = MAC ? [['Firefox', 'Firefox/Profiles'], ['Zen', 'zen/Profiles'], ['LibreWolf', 'librewolf/Profiles']].map(([name, dir]) => [name, path.join(SUPPORT, dir)]) : [['Firefox', path.join(ROAMING, 'Mozilla/Firefox/Profiles')], ['Zen', path.join(ROAMING, 'zen/Profiles')], ['LibreWolf', path.join(ROAMING, 'librewolf/Profiles')]];

const json = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const folders = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name); } catch { return []; } };

/** Profilene som har bokmerker: [{ id, name, profile, file, kind }] */
function sources() {
  const found = [];
  for (const [name, dir] of CHROMIUM) {
    const names = json(path.join(dir, 'Local State'))?.profile?.info_cache || {};
    // Opera kan ha bokmerkene rett i hovedmappen.
    for (const p of ['.', ...folders(dir).filter((f) => f === 'Default' || /^Profile \d+$/.test(f))]) {
      const file = path.join(dir, p, 'Bookmarks');
      if (fs.existsSync(file)) found.push({ kind: 'chromium', name, profile: names[p]?.name || '', file });
    }
  }
  for (const [name, dir] of FIREFOX) {
    for (const p of folders(dir)) {
      const file = path.join(dir, p, 'places.sqlite');
      if (fs.existsSync(file)) found.push({ kind: 'firefox', name, profile: p.split('.').slice(1).join('.'), file });
    }
  }
  // Profilnavnet er bare nyttig når det er flere av samme nettleser.
  return found.map((s, id) => ({ ...s, id, profile: found.filter((x) => x.name === s.name).length > 1 ? s.profile : '' }));
}

function fromChromium(file) {
  const roots = JSON.parse(fs.readFileSync(file, 'utf8')).roots || {}, out = [];
  const walk = (n, folder) => {
    if (n.type === 'url') out.push({ url: n.url, title: n.name || '', folder });
    for (const c of n.children || []) walk(c, c.type === 'folder' ? [folder, clean(c.name)].filter(Boolean).join('/') : folder);
  };
  for (const [key, node] of Object.entries(roots)) if (node?.children) walk(node, key === 'bookmark_bar' ? '' : tr('Andre bokmerker'));
  return out;
}

/** Firefox holder databasen åpen, så den leses fra en kopi. */
function fromFirefox(file) {
  const { DatabaseSync } = require('node:sqlite');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nattugle-'));
  try {
    const copy = path.join(dir, 'places.sqlite');
    fs.copyFileSync(file, copy);
    if (fs.existsSync(file + '-wal')) fs.copyFileSync(file + '-wal', copy + '-wal');
    const db = new DatabaseSync(copy);
    const rows = db.prepare('SELECT b.id, b.type, b.parent, b.title, b.guid, p.url FROM moz_bookmarks b LEFT JOIN moz_places p ON p.id = b.fk ORDER BY b.parent, b.position').all();
    db.close();
    const byId = new Map(rows.map((r) => [r.id, r]));
    const where = (id) => {
      const names = [];
      for (let r = byId.get(id), n = 0; r && n < 50; r = byId.get(r.parent), n++) {
        if (r.guid === 'tags________') return null; // etiketter er ikke bokmerker
        if (r.guid === 'toolbar_____') return names.join('/');
        if (/_{4,}$/.test(r.guid)) return [tr('Andre bokmerker'), ...names].join('/');
        names.unshift(clean(r.title));
      }
      return names.join('/');
    };
    return rows.filter((r) => r.type === 1 && r.url).map((r) => ({ url: r.url, title: r.title || '', folder: where(r.parent) })).filter((p) => p.folder !== null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const clean = (name) => (name || tr('Uten navn')).replaceAll('/', '-').trim();

/** Bokmerkene fra en av kildene `sources` fant. */
function read(id) {
  const s = sources()[id];
  if (!s) throw new Error(tr('Fant ikke nettleseren.'));
  return s.kind === 'firefox' ? fromFirefox(s.file) : fromChromium(s.file);
}

module.exports = { sources, read };
