'use strict';
const { tr } = require('./lang');
// Utvidelser fra Chrome Nettmarked. Filene deles av alle arbeidsområdene, men hver økt har sin egen utgave
// med egne data. Biblioteket som gir dem chrome.tabs og resten, lastes først når brukeren har en utvidelse.
const fs = require('node:fs');
const path = require('node:path');
const { app, ipcMain } = require('electron');
const crx = require('./crx');
const { isWeb, originOf, pageUrl } = require('./tab');
const { MAC, PC } = require('./mac');
const { guard } = require('./extension-guard');
const { requests } = require('./extension-requests');

const STORE = 'https://chromewebstore.google.com', ID = /^[a-p]{32}$/;
const isExt = (u) => u.startsWith('chrome-extension://');
const storeUrl = (id = '') => STORE + (id && `/detail/${id}`);
/** Id-en på siden til en utvidelse i nettmarkedet. */
const onStore = (u) => (originOf(u) === STORE ? /^\/detail\/(?:[^/]+\/)?([a-p]{32})(?=[/?#]|$)/.exec(new URL(u).pathname)?.[1] || '' : '');

// ---- hva utvidelsen får gjøre, med ord ----

const CAN = {
  tabs: 'se hvilke sider du har åpne', webNavigation: 'se hvilke sider du har åpne', history: 'lese og endre historikken', bookmarks: 'lese og endre bokmerker', downloads: 'styre nedlastinger', cookies: 'lese og endre informasjonskapsler',
  clipboardRead: 'lese det du har kopiert', clipboardWrite: 'endre det du har kopiert', geolocation: 'se hvor du er', nativeMessaging: 'snakke med programmer på {0}', notifications: 'vise varsler', management: 'styre andre utvidelser',
  debugger: 'lese og endre alt på sidene, som et utviklerverktøy', proxy: 'styre nettforbindelsen', privacy: 'endre personverninnstillinger', desktopCapture: 'ta bilde av skjermen', tabCapture: 'ta opp sidene du ser på',
};
/** Utvidelser som tar vare på passord selv. Er en av dem på, spør ikke Nattugle om det samme. */
const KEEPERS = new Set(['nngceckbapebfimnlniiiahkandclblb', 'aeblfdkhhhdcdjpifhhbdiojplfjncoa', 'ghmbeldphafepmbegfdlkpapadhbakde', 'hdokiejnpimakedhajhdlcegeplioahd', 'fdjamakpfbbddfjaooikfcpapjohcfmg', 'eiaeiblijfjekdanodkjadfinkhbfgcd', 'oboonakemofpalcgghocfoadofidjkkk']); // Bitwarden, 1Password, Proton Pass, LastPass, Dashlane, NordPass, KeePassXC
/** Det som krever at utvidelsen stopper trafikk selv. Nattugles egen blokkering går foran. */
const BLOCKS = ['webRequestBlocking', 'declarativeNetRequest', 'declarativeNetRequestWithHostAccess'];
function wants(m) {
  const all = [...(m.permissions || [])].filter((p) => typeof p === 'string');
  const hosts = [...(m.host_permissions || []), ...all.filter((p) => p === '<all_urls>' || p.includes('://')), ...(m.content_scripts || []).flatMap((c) => c.matches || [])];
  const names = [...new Set(hosts.map((h) => (/^(<all_urls>|(\*|https?|file):\/\/\*?\/)/.test(h) ? '*' : /^[^:]+:\/\/(?:\*\.)?([^/]+)/.exec(h)?.[1])).filter(Boolean))];
  const list = names.includes('*') ? [tr('lese og endre alt på alle nettsteder, også det du skriver')] : names.length ? [tr('lese og endre alt på {0}{1}', names.slice(0, 4).join(', '), names.length > 4 ? tr(' og {0} til', names.length - 4) : '')] : [];
  return [...new Set([...list, ...all.map((p) => CAN[p] && tr(CAN[p], tr(PC))).filter(Boolean)])];
}

/** Et navn i manifestet kan vise til en oversettelse. */
function text(value, m, read) {
  const key = /^__MSG_(.+)__$/.exec(value || '')?.[1]?.toLowerCase();
  if (!key) return String(value || '');
  for (const l of ['nb', 'no', m.default_locale, 'en']) {
    try { const all = read(`_locales/${l}/messages.json`), hit = Object.keys(all).find((k) => k.toLowerCase() === key); if (hit) return all[hit].message; } catch {}
  }
  return '';
}
const describe = (m, read) => ({ name: text(m.name, m, read).slice(0, 80) || tr('Uten navn'), about: text(m.description, m, read).slice(0, 300) });

const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 4; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };

/**
 * Gir vinduet til en utvidelse størrelsen innholdet ber om, og følger med så lenge det er åpent.
 * Motoren skal melde fra om dette selv, men gjør det ikke når vinduet ennå er skjult.
 */
async function fit(popup) {
  const w = popup.browserWindow, start = Date.now();
  const measure = `(() => {
    const h = document.documentElement, was = h.getAttribute('style'), now = h.getBoundingClientRect().width;
    if (!document.body) return null;
    let width = now;
    if (Math.abs(now - h.clientWidth) < 2) { h.style.setProperty('width', 'max-content', 'important'); width = h.getBoundingClientRect().width; }
    if (was === null) h.removeAttribute('style'); else h.setAttribute('style', was);
    return { width: Math.ceil(width), height: Math.ceil(h.scrollHeight > h.clientHeight ? h.scrollHeight : h.getBoundingClientRect().height) };
  })()`;
  await popup.whenReady();
  let last = '';
  while (!w.isDestroyed()) {
    const z = await w.webContents.executeJavaScriptInIsolatedWorld(999, [{ code: measure }]).catch(() => null);
    if (w.isDestroyed()) return;
    if (z && `${z.width} ${z.height}` !== last) {
      last = `${z.width} ${z.height}`;
      popup.setSize(z);
      popup.updatePosition();
      if (z.width > 25 || Date.now() - start > 1000) { if (popup.hidden) popup.show(); } else last = ''; // innholdet kan komme litt etter siden
      await new Promise((r) => setTimeout(r, 30)); // høyden kan endre seg når bredden gjør det
    } else await new Promise((r) => setTimeout(r, Date.now() - start < 3000 ? 100 : 400));
  }
}

/** `ui`: { dir, win(), rooms(), session(room), tabs(room), current(), open(url, opts), activate(id), close(id), ask(title, text, opts), say(text), changed() } */
function setup(ui) {
  const at = (...p) => path.join(ui.dir, ...p), LIST = at('liste.json');
  let list = []; // { id, version, on, pinned, allowed, name, about, options, home }
  try { list = JSON.parse(fs.readFileSync(LIST, 'utf8')).filter((x) => ID.test(x.id) && fs.existsSync(at(x.id, x.version, 'manifest.json'))); } catch {}
  const save = () => { fs.mkdirSync(ui.dir, { recursive: true }); fs.writeFileSync(LIST + '.tmp', JSON.stringify(list)); fs.renameSync(LIST + '.tmp', LIST); ui.changed(); };
  const find = (id) => list.find((x) => x.id === id);
  const rooms = new Map(); // arbeidsområde → biblioteket for økten
  const busy = new Set();
  const popups = new Set(); // vinduene til utvidelser som er åpne nå
  let adding = false; // en fane legges til, og skal ikke hentes frem av den grunn

  // ---- økten ----

  function library(room) {
    if (rooms.has(room)) return rooms.get(room);
    const { ElectronChromeExtensions } = require('electron-chrome-extensions');
    const ses = ui.session(room), tabOf = (wc) => ui.tabs(room).find((t) => t.wc === wc);
    /** Utvidelser får åpne nettsider og sine egne sider, aldri Nattugles egne eller filer. */
    const allowed = (u) => (u && (isWeb(u) || isExt(u)) ? u : '');
    const openTab = (d) => ui.open(allowed(d.url) || pageUrl('start'), { room, background: d.active === false || !!ui.current()?.url.startsWith(pageUrl('welcome')) });
    const lib = new ElectronChromeExtensions({
      session: ses,
      createTab: async (d) => [openTab(d), ui.win()],
      selectTab: (wc) => { const t = !adding && tabOf(wc); if (t) ui.activate(t.id); },
      removeTab: (wc) => { const t = !wc.isDestroyed() && tabOf(wc); if (t) ui.close(t.id); },
      // Egne vinduer åpnes som faner.
      createWindow: async (d) => { for (const url of [d.url || ''].flat()) openTab({ url }); return ui.win(); },
      removeWindow: async () => {},
      assignTabDetails: (d, wc) => {
        const all = ui.tabs(room), t = tabOf(wc);
        if (!t) return;
        Object.assign(d, { index: all.indexOf(t), pinned: t.pinned, title: t.label, url: isWeb(t.url) || isExt(t.url) ? t.url : 'about:blank' });
      },
      requestPermissions: (ext, p) => {
        const more = wants({ permissions: p.permissions, host_permissions: p.origins });
        return !more.length || ui.ask(tr('Gi {0} flere tillatelser?', ext.name), tr('Utvidelsen vil også kunne:\n\n{0}', more.map((x) => `• ${x}`).join('\n')), { yes: tr('Tillat'), no: tr('Ikke tillat'), sign: 'extensions' });
      },
    });
    ses.registerPreloadScript({ id: 'nattugle-utvidelser', type: 'frame', filePath: path.join(__dirname, 'extension-preload.js') });
    ses.registerPreloadScript({ id: 'nattugle-utvidelser-sw', type: 'service-worker', filePath: path.join(__dirname, 'extension-preload.js') });
    lib.guard = guard(lib, ses);
    lib.request = requests(lib, ses, lib.guard);
    const { router } = lib.api.tabs.ctx, { contextMenus } = lib.api, update = router.getHandler('tabs.update').callback;
    router.handle('tabs.update', (e, ...a) => { const p = a.find((x) => x && typeof x === 'object'); if (p?.url && !allowed(new URL(p.url, e.extension.url).href)) throw new Error('Invalid URL'); return update(e, ...a); });
    router.handle('contextMenus.update', ({ extension }, id, props) => { const item = lib.api.contextMenus.menus.get(extension.id)?.get(id); if (item) Object.assign(item, props); });
    // Biblioteket sier ikke hvilken meny valget lå i, og Bitwarden bruker det til å vite hva det skal gjøre.
    contextMenus.onClicked = (id, menuItemId, wc, p = {}) => {
      const tab = !wc.isDestroyed() && contextMenus.ctx.store.tabDetailsCache.get(wc.id), item = contextMenus.menus.get(id)?.get(menuItemId);
      if (!tab) return;
      let frameId = 0;
      try { if (p.frame?.parent) frameId = p.frame.frameTreeNodeId; } catch {}
      const info = { menuItemId, parentMenuItemId: item?.parentId, editable: !!p.isEditable, pageUrl: p.pageURL, frameId, frameUrl: p.frameURL || undefined, linkUrl: p.linkURL || undefined, srcUrl: p.srcURL || undefined, selectionText: p.selectionText || undefined, mediaType: ['image', 'video', 'audio'].includes(p.mediaType) ? p.mediaType : undefined };
      if (item?.type === 'checkbox' || item?.type === 'radio') Object.assign(info, { wasChecked: !!item.checked, checked: item.type === 'radio' || !item.checked });
      router.sendEvent(id, 'contextMenus.onClicked', Object.fromEntries(Object.entries(info).filter(([, v]) => v !== undefined)), tab);
    };
    lib.api.browserAction.observers.add({ isDestroyed: () => false, send: ui.changed });
    lib.on('browser-action-popup-created', (popup) => {
      const { browserWindow: w, extensionId } = popup;
      fit(popup);
      popups.add(w);
      w.once('closed', () => popups.delete(w));
      const close = () => setImmediate(() => !w.isDestroyed() && w.close());
      w.webContents.setWindowOpenHandler((d) => { if (isWeb(d.url) || d.url.startsWith(`chrome-extension://${extensionId}/`)) { ui.open(d.url, { room }); close(); } return { action: 'deny' }; });
      w.webContents.on('will-navigate', (d) => { if (isWeb(d.url)) { d.preventDefault(); ui.open(d.url, { room }); close(); } });
      w.webContents.on('before-input-event', (_, i) => { if (i.key === 'Escape' && i.type === 'keyDown') close(); });
    });
    rooms.set(room, lib);
    for (const t of ui.tabs(room)) tab(t);
    return lib;
  }

  async function load(x, room) {
    const ses = ui.session(room);
    library(room);
    if (ses.extensions.getExtension(x.id)) return;
    const seen = watch(ses);
    await ses.extensions.loadExtension(at(x.id, x.version));
    wake(ses, x, seen).catch(console.error);
  }
  /** Sist en bakgrunnsdel begynte å starte i økten. */
  const starts = new WeakMap();
  function watch(ses) {
    if (!starts.has(ses)) {
      starts.set(ses, 0);
      ses.serviceWorkers.on('running-status-changed', ({ runningStatus }) => { if (runningStatus === 'starting') starts.set(ses, Date.now()); });
    }
    return Date.now();
  }
  /**
   * Ser til at bakgrunnsdelen kommer i gang, for uten den gjør utvidelsen ingenting. Motoren starter den selv, og på
   * en treg maskin tar det mer enn et sekund. Ber vi om en start imens, blir den aldri ferdig, så her ventes det.
   * Er den ikke i gang etter fem sekunder, har den stoppet for godt i motoren, og da hjelper det å laste utvidelsen igjen.
   */
  async function wake(ses, x, from) {
    const scope = `chrome-extension://${x.id}/`, loaded = () => ses.extensions.getExtension(x.id);
    const running = () => Object.values(ses.serviceWorkers.getAllRunning()).some((w) => w.scope === scope);
    if (!loaded()?.manifest.background?.service_worker) return;
    for (let left = 3; ; left--) {
      for (let asked = false; Date.now() - Math.max(from, starts.get(ses)) < (starts.get(ses) < from ? 12e3 : 5e3);) {
        await new Promise((r) => setTimeout(r, 100));
        if (!loaded() || running()) return; // slått av eller fjernet imens, eller i gang
        if (!asked && Date.now() - from > 3000 && starts.get(ses) < from) { asked = true; ses.serviceWorkers.startWorkerForScope(scope).catch(() => {}); }
      }
      if (!left) return;
      ses.extensions.removeExtension(x.id);
      from = watch(ses);
      await ses.extensions.loadExtension(at(x.id, x.version));
    }
  }
  const unload = (id) => { for (const r of rooms.keys()) { const e = ui.session(r).extensions; if (e.getExtension(id)) e.removeExtension(id); } };
  /** En utvidelse som ikke lar seg laste, skal ikke stoppe de andre eller nettleseren. */
  const loadIn = (room, all = list) => Promise.all(all.filter((x) => x.on).map((x) => load(x, room).then(() => { delete x.error; }, (e) => { console.error(e); x.error = true; }))).then(ui.changed);
  const loadAll = (all) => Promise.all(ui.rooms().map((r) => loadIn(r, all)));

  /** En fane har fått en side. */
  function tab(t) {
    const lib = rooms.get(t.room);
    if (!lib || !t.wc) return;
    adding = true;
    try { lib.addTab(t.wc, ui.win()); } finally { adding = false; }
    if (ui.current() === t) lib.selectTab(t.wc);
  }

  // ---- nettmarkedet ----

  /**
   * Rett etter at en utvidelse er slått av, kan motoren avbryte forespørsler som er på vei, eller miste dem
   * uten å si fra. Kommer det ikke noe på en stund, prøves det på nytt.
   */
  async function get(url, room, opts) {
    for (let left = 2; ; left--) {
      const stop = new AbortController();
      const soon = (p) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(tr('Ikke noe svar'))), 10e3); })]).finally(() => clearTimeout(t)); };
      try {
        const r = await soon(ui.session(room).fetch(url, { credentials: 'omit', ...opts, signal: stop.signal })), parts = [];
        if (r.ok) for (const body = r.body.getReader(); ;) { const { done, value } = await soon(body.read()); if (done) break; parts.push(value); }
        return { ok: r.ok, status: r.status, data: Buffer.concat(parts) };
      } catch (e) {
        stop.abort();
        if (!left) throw e;
        await new Promise((ok) => setTimeout(ok, 800));
      }
    }
  }
  async function fetchFrom(url, room) {
    const r = await get(url, room);
    if (!r.ok) throw new Error(tr('Fikk svaret {0}', r.status));
    return r.data;
  }
  const crxUrl = (id) => `https://clients2.google.com/service/update2/crx?response=redirect&acceptformat=crx3&prodversion=${process.versions.chrome}&x=${encodeURIComponent(`id=${id}&uc`)}`;

  /** Pakker ut en hentet pakke og gjør den klar, uten å slå den på. */
  function unpack(id, packed) {
    const { key, zip } = crx.open(packed, id), files = crx.unzip(zip), m = crx.manifest(files);
    if (!/^\d+(\.\d+){0,3}$/.test(m.version)) throw new Error(tr('Ugyldig versjonsnummer'));
    const read = (f) => crx.json(files.find(([n]) => n === f)[1]);
    const opt = m.options_ui?.page || m.options_page;
    return {
      entry: { id, version: m.version, ...describe(m, read), options: opt ? String(opt).replace(/^\//, '') : '', home: isWeb(m.homepage_url || '') ? m.homepage_url : '', allowed: wants(m), blocks: BLOCKS.some((p) => m.permissions?.includes(p)) },
      write: () => { const to = at(id, m.version); fs.rmSync(to, { recursive: true, force: true }); crx.extract(files, key, to + '.ny'); fs.renameSync(to + '.ny', to); },
    };
  }

  /** Henter, spør og installerer. Returnerer 'ok', 'nei' eller 'feil'. */
  async function install(id, room, packed) {
    if (!ID.test(id) || busy.has(id)) return 'feil';
    if (find(id)) return 'ok';
    busy.add(id);
    try {
      if (!packed) ui.say(tr('Henter utvidelsen …'), 0);
      const { entry, write } = unpack(id, packed || await fetchFrom(crxUrl(id), room));
      ui.say('');
      const text = [entry.allowed.length ? tr('Den vil kunne:\n\n{0}', entry.allowed.map((x) => `• ${x}`).join('\n')) : tr('Den ber ikke om noen spesielle tillatelser.'), ...(entry.blocks ? [tr('Nattugle blokkerer reklame selv. Det denne utvidelsen skal blokkere, virker derfor trolig ikke her.')] : []), tr('Installer bare utvidelser du stoler på.')].join('\n\n');
      if (!(await ui.ask(tr('Installere {0}?', entry.name), text, { yes: tr('Installer'), no: tr('Avbryt'), sign: 'extensions' }))) return 'nei';
      write();
      const x = { ...entry, on: true, pinned: true };
      list.push(x);
      await loadAll([x]);
      if (x.error) { await remove(id); throw new Error(tr('Kunne ikke lastes')); }
      save();
      ui.say(tr('{0} er installert.', x.name));
      return 'ok';
    } catch (e) {
      console.error(e);
      ui.say(tr('Utvidelsen kunne ikke installeres.'));
      return 'feil';
    } finally { busy.delete(id); ui.changed(); }
  }

  async function remove(id) {
    if (!find(id)) return;
    unload(id);
    list = list.filter((x) => x.id !== id);
    save();
    for (const r of rooms.keys()) await ui.session(r).clearData({ origins: [`chrome-extension://${id}`] }).catch(() => {});
    sweep();
  }

  /** Sletter filer og lagrede data fra utvidelser som er fjernet. Det som er i bruk, tas neste gang Nattugle starter. */
  function sweep() {
    const drop = (dir, stay) => { try { for (const n of fs.readdirSync(dir)) if (ID.test(n) && !stay(n)) try { fs.rmSync(path.join(dir, n), { recursive: true, force: true }); } catch {} } catch {} };
    drop(ui.dir, find);
    for (const x of list) try { for (const v of fs.readdirSync(at(x.id))) if (v !== x.version) fs.rmSync(at(x.id, v), { recursive: true, force: true }); } catch {}
    for (const r of ui.rooms()) { const p = ui.session(r).storagePath; if (p) for (const d of ['Local Extension Settings', 'Sync Extension Settings', 'Managed Extension Settings']) drop(path.join(p, d), find); }
  }

  /** Spør Google om nye versjoner. Bare id-ene sendes. Returnerer hvor mange som ble oppdatert. */
  async function update() {
    if (!list.length) return 0;
    const r = await get('https://update.googleapis.com/service/update2/json', ui.rooms()[0], {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ request: { '@updater': 'nattugle', acceptformat: 'crx3', app: list.map((x) => ({ appid: x.id, updatecheck: {} })), os: { platform: MAC ? 'mac' : 'win', arch: process.arch }, prodversion: process.versions.chrome, protocol: '3.1' } }),
    });
    const found = JSON.parse(r.data.toString().replace(/^\)\]\}'\s*/, '')).response?.app || [];
    let n = 0;
    for (const f of found) {
      const x = find(f.appid), u = f.updatecheck, base = u?.urls?.url?.map((y) => y.codebase).find((y) => y?.startsWith('https://')), pack = u?.manifest?.packages?.package?.[0]?.name;
      if (!x || u.status !== 'ok' || !base || !pack || !newer(u.manifest.version, x.version)) continue;
      try { if (await upgrade(x, await fetchFrom(base + pack, ui.rooms()[0]))) n++; } catch (e) { console.error(e); }
    }
    return n;
  }
  async function upgrade(x, packed) {
    const { entry, write } = unpack(x.id, packed);
    if (!newer(entry.version, x.version)) return false;
    const more = entry.allowed.filter((a) => !x.allowed.includes(a));
    if (more.length && !(await ui.ask(tr('Oppdatere {0}?', x.name), tr('Den nye versjonen vil også kunne:\n\n{0}\n\nSvarer du nei, beholdes den gamle versjonen.', more.map((a) => `• ${a}`).join('\n')), { yes: tr('Oppdater'), no: tr('Behold den gamle'), sign: 'extensions' }))) return false;
    write();
    unload(x.id);
    Object.assign(x, entry);
    save();
    await loadAll([x]);
    sweep();
    return true;
  }

  // Siden i nettmarkedet spør som om den var i Chrome. Bare den siden får svar.
  ipcMain.handle('nettmarked', async (e, what, id) => {
    const f = e.senderFrame, t = ui.tabs().find((x) => x.wc === e.sender);
    if (!t || !f || f.parent || f.origin !== STORE) return null;
    if (what === 'list') return list.map((x) => ({ id: x.id, enabled: x.on, version: x.version, name: x.name }));
    if (what === 'install') return install(String(id), t.room);
    if (what === 'enable') { await toggle(String(id), true); return true; }
    if (what === 'remove') return askRemove(String(id));
    return null;
  });

  async function toggle(id, on) {
    const x = find(id);
    if (!x || x.on === on) return;
    x.on = on;
    if (on) await loadAll([x]); else unload(id);
    save();
  }
  async function askRemove(id) {
    const x = find(id);
    if (!x || !(await ui.ask(tr('Fjerne {0}?', x.name), tr('Utvidelsen og alt den har lagret i Nattugle, blir slettet.'), { yes: tr('Fjern'), no: tr('Avbryt'), sign: 'extensions', warn: true }))) return false;
    await remove(id);
    return true;
  }

  // ---- det som vises ----

  const icons = new Map();
  /** Ikonet utvidelsen bruker nå. Det kan være byttet for én fane. */
  function icon(lib, id, tabId, key) {
    if (icons.has(key)) return icons.get(key);
    icons.set(key, icons.get(id) || '');
    const r = lib.api.browserAction.handleCRXRequest({ url: `crx://extension-icon/${id}/32/1?tabId=${tabId}` });
    if (r.status === 200) r.arrayBuffer().then((b) => { const d = `data:image/png;base64,${Buffer.from(b).toString('base64')}`; icons.set(key, d); icons.set(id, d); ui.changed(); });
    if (icons.size > 300) icons.clear();
    return icons.get(key) || '';
  }
  /** Knappene til utvidelsene i området, slik de skal se ut for fanen som vises. */
  function buttons(t) {
    const lib = t && rooms.get(t.room);
    if (!lib) return [];
    const { actions } = lib.api.browserAction.getState(), n = t.wc?.id;
    return list.filter((x) => x.on && !x.error).map((x) => {
      const a = actions.find((y) => y.id === x.id), own = { ...a, ...a?.tabs?.[n] };
      return { id: x.id, name: x.name, title: own.title || x.name, pinned: x.pinned, badge: String(own.text || '').slice(0, 4), color: typeof own.color === 'string' ? own.color : Array.isArray(own.color) ? `rgb(${own.color.slice(0, 3).join()})` : '', icon: a ? icon(lib, x.id, n, `${x.id} ${x.version} ${a.tabs?.[n]?.iconModified ? `${n} ${a.tabs[n].iconModified}` : a.iconModified || ''}`) : '', active: !!a };
    });
  }
  /** Et klikk på knappen: vinduet til utvidelsen, eller det den ellers gjør. */
  function click(id, t, rect) {
    const lib = t?.wc && rooms.get(t.room);
    if (!lib) return;
    lib.guard.grant(id, t.wc.id, t.url);
    lib.api.browserAction.activateClick({ eventType: 'click', extensionId: id, tabId: t.wc.id, anchorRect: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.w), height: Math.round(rect.h) } });
  }
  const openOptions = (id) => { const x = find(id); if (x?.options && x.on) ui.open(`chrome-extension://${id}/${x.options}`); };

  /** Til siden «Utvidelser». Ikonene leses fra filene, så de vises også når utvidelsen er av. */
  const shown = () => list.map((x) => {
    let icon = '';
    try { const m = JSON.parse(fs.readFileSync(at(x.id, x.version, 'manifest.json'), 'utf8')), f = Object.entries(m.icons || {}).sort((a, b) => Math.abs(a[0] - 48) - Math.abs(b[0] - 48))[0]?.[1]; if (f) icon = `data:image/${/\.svg$/i.test(f) ? 'svg+xml' : 'png'};base64,${fs.readFileSync(path.join(at(x.id, x.version), f)).toString('base64')}`; } catch {}
    return { ...x, icon };
  });

  return {
    install, remove, askRemove, toggle, update, upgrade, tab, buttons, click, openOptions, shown, onStore, storeUrl,
    keepers: KEEPERS, keepsPasswords: () => list.some((x) => x.on && !x.error && KEEPERS.has(x.id)),
    has: (id) => !!find(id), any: () => list.some((x) => x.on), blocks: () => list.some((x) => x.on && x.blocks),
    pin: (id, on) => { const x = find(id); if (x) { x.pinned = on; save(); } },
    closePopups: () => { for (const w of popups) if (!w.isDestroyed()) w.destroy(); },
    selected: (t) => { if (t.wc) rooms.get(t.room)?.selectTab(t.wc); },
    /** Noe skal hentes fra nettet, og utvidelser som lytter, får vite det. */
    request: (room, d) => rooms.get(room)?.request('onBeforeRequest', d),
    menu: (t, p) => { try { return rooms.get(t.room)?.getContextMenuItems(t.wc, p) || []; } catch (e) { console.error(e); return []; } },
    origins: () => list.map((x) => `chrome-extension://${x.id}`),
    /** Laster utvidelsene i området som vises først, så de er på plass før den første siden. */
    async start(room) { sweep(); if (!list.some((x) => x.on)) return; await loadIn(room); Promise.all(ui.rooms().filter((r) => r !== room).map((r) => loadIn(r))); },
    room: (room) => loadIn(room),
    /** Gjør nettmarkedet klart i en økt, første gang noen går dit. */
    visitStore: (ses) => { if (!ses.getPreloadScripts().some((s) => s.id === 'nattugle-nettmarked')) ses.registerPreloadScript({ id: 'nattugle-nettmarked', type: 'frame', filePath: path.join(__dirname, 'store-preload.js') }); },
  };
}

module.exports = { setup, isExt, STORE, wants };
