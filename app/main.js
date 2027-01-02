'use strict';
const lang = require('./lang');
const { tr } = lang;
// Vinduet, fanene og handlingene. Vernet ligger i net.js, og alt som ikke er avhengig av Electron i src/ (Rust).
const fs = require('node:fs');
const path = require('node:path');
const { fileURLToPath, pathToFileURL } = require('node:url');
const { app, BaseWindow, WebContentsView, dialog, ipcMain, nativeTheme, powerMonitor, protocol, screen, shell, session, clipboard, Menu } = require('electron');
const store = require('./store');
const { Tab, internal, isWeb, originOf, pageUrl, plainUrl } = require('./tab');
const importer = require('./import');
const standard = require('./standard');
const extensions = require('./extensions');
const { MAC, bundle, menuBar, owner, vault } = require('./mac');
const secret = require('./copy');
const saver = require('./saver');
const locks = require('./lock')(() => store.save(sessionNow()));

const { op, SECRET } = store;
const LOCAL = process.env.LOCALAPPDATA || app.getPath('appData');
const HOME = path.join(LOCAL, 'Nattugle Chromium'), DIR = process.env.NATTUGLE_DATA || HOME; // «Nattugle» er datamappen til 0.2
fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
if (process.platform !== 'win32') try { fs.chmodSync(DIR, 0o700); } catch {} // andre brukere på maskinen skal ikke kunne se i den
// Ingen andre programmer får fjernstyre Nattugle med brukerens egne data. Chrome gjør det samme. Prøvene har sin egen mappe.
if (path.resolve(DIR) === path.resolve(HOME)) for (const s of ['remote-debugging-port', 'remote-debugging-pipe', 'remote-debugging-address', 'remote-allow-origins']) app.commandLine.removeSwitch(s);
app.setPath('userData', path.join(DIR, 'profil'));
app.setAppUserModelId('no.nattugle.chromium');

// Hver tom reserveprosess koster rundt 50 MB. Ingenting skal sendes til Google eller andre fra motoren selv.
app.commandLine.appendSwitch('disable-features', 'SpareRendererForSitePerProcess,MediaRouter,OptimizationHints,Translate');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-domain-reliability');
app.commandLine.appendSwitch('no-pings');
// Mindre plass til kortlivede objekter i hver side: 60–70 MB spart med seks nettsteder åpne, og bare merkbart i tunge utregninger.
app.commandLine.appendSwitch('js-flags', '--max-semi-space-size=4');
// Faner med samme nettsted deler prosess. Ulike nettsteder er fortsatt skilt fra hverandre.
app.commandLine.appendSwitch('process-per-site');
protocol.registerSchemesAsPrivileged([
  { scheme: 'nattugle', privileges: { standard: true, secure: true } }, // nettleserens egne sider
  { scheme: 'nattugle-erstatning', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, bypassCSP: true } }, // ufarlige erstatninger for blokkerte skript
]);
const { ownName, tellGoogle } = require('./google')(app.userAgentFallback);
// Samme navn som andre Chromium-nettlesere, både for nettsteder som avviser ukjente og for ikke å skille seg ut.
app.userAgentFallback = app.userAgentFallback.replace(/ (Electron|nattugle[^/ ]*)\/\S+/gi, '').replace(/Chrome\/(\d+)[\d.]+/, 'Chrome/$1.0.0.0');
Menu.setApplicationMenu(null); // på Mac kommer den senere, se `menuLine`
app.enableSandbox(); // alle prosesser med innhold fra nettet, også bakgrunnsskriptene til utvidelser
// Ordbøkene følger med. Uten dem i profilen ville motoren hentet dem fra Google.
{
  const from = [path.join(__dirname, 'ordbok'), path.join(__dirname, '../assets/ordbok')].find((d) => fs.existsSync(d)), to = path.join(DIR, 'profil', 'Dictionaries');
  fs.mkdirSync(to, { recursive: true });
  for (const f of fs.readdirSync(from)) if (f.endsWith('.bdic') && !fs.existsSync(path.join(to, f))) fs.writeFileSync(path.join(to, f), fs.readFileSync(path.join(from, f)));
  app.on('session-created', (s) => s.setSpellCheckerDictionaryDownloadURL('https://ordbok.invalid/'));
}

// Feil skrives til feil.log i datamappen, og nettleseren fortsetter.
const log = (x) => {
  const text = `${new Date().toISOString()} ${x?.stack || x}\n`;
  console.error(text);
  try { fs.appendFileSync(path.join(DIR, 'feil.log'), text); } catch {}
};
for (const e of ['uncaughtException', 'unhandledRejection']) process.on(e, log);

if (!app.requestSingleInstanceLock()) { app.exit(0); process.exit(0); }
const crash = require('./crash')(DIR, log);

let win, ui, net, mail, menus, filters, update, ext, passwords;
let tabs = [], active = 0; // fanene i alle arbeidsområdene
const lastIn = new Map(); // arbeidsområde → de to siste fanene som var fremme: [nå, før]
const closed = [];
let inset = { left: 0, top: 84, gap: 0, right: 0 }, mailAt = null, raised = false, full = false, pageFull = false, recording = false, picking = 0, quitting = false, pushing = false;
let note = null;
let menu = null; // menyen som er åpen: { run, back }, der `run` er handlingene og `back` siden som hadde fokus

/** Fanene i arbeidsområdet som vises, eller i et annet. */
const tabsIn = (room = store.room) => tabs.filter((t) => t.room === room);
let base = 0; // området brukeren var i før inkognito
/** Arbeidsområdene, med inkognito til slutt når det er åpent. */
const allRooms = () => [...store.settings.rooms, ...(tabs.some((t) => t.room === SECRET) ? [{ id: SECRET, name: tr('Inkognito'), color: '#b79bff' }] : [])];
/** Er arbeidsområdet låst med PIN eller passord? Da skal ingenting fra det vises. */
const shut = (room = store.room) => !!store.settings.rooms.find((r) => r.id === store.owner(room))?.shut;
/** Området e-posten hentes fra. Inkognito bruker den til området brukeren kom fra. */
const mailRoom = (room = store.room) => (room === SECRET ? base : room);
const roomNow = () => allRooms().find((r) => r.id === store.room);
const current = () => tabs.find((t) => t.id === active);
const dark = () => nativeTheme.shouldUseDarkColors;
const theme = () => op('theme', { dark: dark() });
const memory = () => Math.round(app.getAppMetrics().reduce((n, p) => n + (p.memory.privateBytes ?? p.memory.workingSetSize), 0) / 1024);

/** Et spørsmål der det trygge svaret er forvalgt. */
const boxes = require('./ask')({
  active: () => active,
  changed: (b) => {
    if (!win || win.isDestroyed()) return;
    hideMenu();
    stack();
    push();
    if (b) focusBox(); else if (win.isFocused()) focusPage();
  },
});
const { ask } = boxes;
/** Fanen eller e-postpanelet en melding kom fra. */
const tabOf = (wc) => tabs.find((t) => t.wc === wc) || (wc ? mail?.tabs().find((t) => t.wc === wc) : undefined);
/** Gir tastaturet til boksen som venter på svar. Den er tegnet når meldingen kommer frem. */
function focusBox() { ui.webContents.focus(); push(); setImmediate(() => ui.webContents.send('ui', { t: 'boxfocus' })); }
/** Gir tastaturet til feltet for PIN eller passord. */
function focusLock() { ui.webContents.focus(); push(); setImmediate(() => ui.webContents.send('ui', { t: 'lockfocus' })); }
function focusPage() { if (boxes.now()) focusBox(); else if (shut()) focusLock(); else if (mail.focused) mail.wc?.focus(); else current()?.wc?.focus(); }

// ---- det som vises ----

function shownUrl(t) {
  if (!t || internal(t.url)) return '';
  const url = plainUrl(t.url);
  return store.settings.full_url ? url : url.replace(/^https?:\/\/(www\.)?/, '').replace(/^([^/?#]+)\/$/, '$1');
}

/** Sender alt grensesnittet viser, samlet én gang per runde. */
function push() {
  if (pushing) return;
  pushing = true;
  setImmediate(() => {
    pushing = false;
    if (!ui || win.isDestroyed() || ui.webContents.isDestroyed()) return;
    const s = store.settings, closed = shut(), t = current(), site = t && isWeb(t.url) ? op('site', { url: t.url }) : null, nav = t?.wc?.navigationHistory;
    ui.webContents.send('ui', {
      t: 'state', max: win.isMaximized(), front: win.isFocused(), mac: MAC, lights: MAC && !win.isFullScreen(), css: theme().css, full, active, note: note && { text: note.text, label: note.label, other: note.other }, box: boxes.shown(), lock: closed ? { id: store.room, name: roomNow().name, pin: roomNow().lock === 'pin', wait: locks.wait(store.room), wrong: lockWrong, busy: unlocking } : null, auth: t?.auth ? { id: t.id, ...t.auth.ask } : null,
      // Et område uten egen farge bruker uthevingsfargen, ikke fargen til området som vises.
      rooms: allRooms().map((r) => ({ ...r, color: r.color || op('theme', { dark: dark(), room: r.id }).accent })), room: store.room,
      tabs: (closed ? [] : tabsIn()).map((x) => ({ id: x.id, label: x.label, icon: x.pinned ? x.homeIcon : x.icon, letter: x.letter, awake: !!x.wc, loading: x.loading, audio: x.audio, muted: x.muted, pinned: x.pinned, own: internal(x.url) })),
      url: shownUrl(t), whole: t && !internal(t.url) ? plainUrl(t.url) : '', web: !!site, plain: !!t?.url.startsWith('http://'), marked: !!site?.marked, off: !!site?.off, blocked: t?.blocked || 0, loading: !!t?.loading,
      back: !!nav?.canGoBack(), forward: !!nav?.canGoForward(), downloads: closed ? 0 : net.downloads.active(store.room),
      marks: s.marks_bar === 'always' || (s.marks_bar === 'start' && t?.url.startsWith(pageUrl('start'))) ? op('bar') : null,
      exts: ext.buttons(t), keyed: !!site && passwords.match(store.room, originOf(t.url)).length > 0, store: t && t.room !== SECRET && ext.onStore(t.url) && !ext.has(ext.onStore(t.url)) ? ext.onStore(t.url) : '',
      set: { density: s.density, side: s.side_tabs, tuck: s.side_tabs && s.side_hide, side_width: s.side_width, frame: s.frame, tab_width: s.tab_width, toolbar: s.toolbar }, mail: closed ? null : mail.state(), names: Object.fromEntries(op('buttons')), keys: op('keys'),
    });
  });
}

/** Forteller velkomst- og innstillingssiden om Nattugle er standardnettleseren. */
async function tellStandard() {
  const shown = () => tabs.filter((t) => t.wc && ['settings', 'welcome'].some((n) => t.url.startsWith(pageUrl(n))));
  if (!shown().length) return;
  const state = await standard.state();
  for (const t of shown()) t.post({ t: 'standard', state });
}

/** Sender innstillinger og farger til åpne egne sider. */
function tellPages() {
  for (const t of tabs) if (internal(t.url)) t.post({ t: 'theme', css: t.op('theme', { dark: dark() }).css });
  for (const t of tabs) {
    if (['settings', 'welcome'].some((n) => t.url.startsWith(pageUrl(n)))) t.post({ t: 'state', settings: { ...store.settings, mail: mail.service(mailRoom(t.room)) } });
    if (t.url.startsWith(pageUrl('rooms'))) t.post({ t: 'rooms', rooms: store.settings.rooms, room: store.room, lock_leave: store.settings.lock_leave, lock_minutes: store.settings.lock_minutes });
  }
}

function layout() {
  if (!win || win.isDestroyed()) return;
  const [width, height] = win.getContentSize();
  ui.setBounds({ x: 0, y: 0, width, height });
  if (mail.view && mailAt) { mail.view.setBounds(mailAt); mail.view.setBorderRadius(inset.gap ? 10 : 0); }
  const v = current()?.view;
  if (!v) return;
  const { left, top, gap, right } = inset;
  v.setBounds(full ? { x: 0, y: 0, width, height } : { x: left, y: top, width: Math.max(0, width - left - right), height: Math.max(0, height - top - gap) });
  v.setBorderRadius(gap && !full ? 10 : 0);
}

/** Legger grensesnittet øverst når forslagslisten skal ligge over siden, ellers siden øverst. */
function stack() {
  if (boxes.now() || ((raised || menu || current()?.auth) && !full)) win.contentView.addChildView(ui);
  else {
    if (current()?.view) win.contentView.addChildView(current().view);
    if (mail.view) win.contentView.addChildView(mail.view);
  }
}

/**
 * Viser en meny over siden. `items` er skrevet som til Electrons egne menyer, med `color`, `sign` og `image` i tillegg.
 * En `soft` meny er et forslag mens brukeren skriver: tastene går til siden, bortsett fra dem som velger i menyen.
 */
function showMenu(items, at, soft = false) {
  // I fullskjerm er grensesnittet skjult, og der brukes menyen til Windows.
  if (full) return Menu.buildFromTemplate(items.map((x) => (x.type === 'radio' || x.type === 'checkbox' ? { ...x, label: x.label.split('\t')[0] } : x))).popup({ window: win });
  hideMenu();
  const run = [], wc = current()?.wc;
  const plain = (list) => list.map((x) => {
    if (x.type === 'separator') return { line: true };
    const [label, key] = x.label.split('\t');
    return { label: label.replace(/&&/g, '&'), key: key?.replace('Shift', tr('Skift')), sign: x.sign, image: x.image, color: x.color, locked: x.locked, kind: x.type, checked: !!x.checked, off: x.enabled === false, ...(x.submenu ? { items: plain(x.submenu) } : { n: run.push(x.click) - 1 }) };
  });
  const list = plain(items);
  menu = { run, soft, back: wc?.isFocused() ? wc : null };
  stack();
  ui.webContents.send('ui', { t: 'menu', items: list, at });
}

/** Lukker menyen og gir fokus tilbake til siden, før det som ble valgt utføres. */
function hideMenu(n) {
  if (!menu) return;
  const { run, back } = menu;
  menu = null;
  stack();
  if (n === undefined) ui.webContents.send('ui', { t: 'menu' });
  if (back && !back.isDestroyed() && back === current()?.wc) back.focus();
  run[n]?.();
}

function showActive() {
  for (const t of tabs) if (t.view) t.view.setVisible(t.id === active);
  mail.sync();
  stack();
  layout();
  push();
}

function applyTheme() {
  const s = store.settings;
  nativeTheme.themeSource = s.mode === 'light' || s.mode === 'dark' ? s.mode : 'system';
  const t = theme();
  win.setBackgroundColor(s.frame ? t.strip : t.bar);
  for (const x of tabs) x.paint();
  for (const t of mail.tabs()) t.paint();
  tellPages();
  push();
}

/** Etter at noe i innstillingene er endret et annet sted enn på innstillingssiden. */
function settingsChanged() { net.settingsChanged(); applyTheme(); menuLine(); }

/** `room` er området siden valget ble gjort på, står i. Det gjelder bare e-posten, resten er felles. */
function set(key, value, room = store.room) {
  const at = mailRoom(room), before = mail.service(at);
  if (!op('set', { key, value, room })) return tellPages();
  if (key === 'language') languageChanged();
  settingsChanged();
  if (key === 'mail') { op('mail_told'); mail.chosen(at, before); }
  if (key === 'lock_leave' && value) for (const r of store.settings.rooms) if (r.id !== store.room) lockRoom(r.id);
  if (key === 'lists_off' || key === 'my_filters') refilter();
  // Åpne startsider viser det nye med en gang.
  if (/^(start|clock)_/.test(key)) for (const t of tabs) if (t.wc && t.id !== active && t.url === pageUrl('start')) t.wc.reload();
}

/** Vinduet og de egne sidene tegnes på nytt. Menyene lages hver gang de vises. */
function languageChanged() {
  lang.set(op('words'));
  hideMenu();
  ui.webContents.reload();
  for (const t of tabs) if (t.wc && internal(t.url)) t.wc.reload();
}

async function refilter() {
  const ok = await filters.rebuild();
  for (const t of tabs) if (t.url.startsWith(pageUrl('settings'))) t.post({ t: 'filters', ok });
}

/** En kort beskjed over siden. `act` er en handling eller en funksjon. `other` er en knapp til: [tekst, funksjon]. Uten tekst fjernes beskjeden. */
let noteTimer;
function say(text, act = null, label = '', ms = 6000, other = null) {
  note = text ? { room: store.room, text, act, label, other: other?.[0], act2: other?.[1] } : null;
  clearTimeout(noteTimer);
  if (ms) noteTimer = setTimeout(() => { note = null; push(); }, ms);
  push();
}

// ---- faner ----

/** Bildet i 64 punkter. Bilder fra nettet leses bare i en prosess med sandkasse, aldri her. */
const shrink = (data) => ui.webContents.executeJavaScript(`(async (i) => { i.src = ${JSON.stringify(data)}; await i.decode(); const c = Object.assign(document.createElement('canvas'), { width: 64, height: Math.max(1, Math.min(256, Math.round(64 * i.height / i.width))) }), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(i, 0, 0, c.width, c.height); return c.toDataURL('image/png'); })(new Image())`).then(String, () => '');

const tabUi = {
  theme, geek: () => store.settings.geek_requests, changed: push, close: (id) => closeTab(id), open: (url, o) => open(url, o), fullscreen: (on, page) => fullscreen(on, page), key: (e, i, t) => key(e, i, t),
  attach: (t) => { t.view.setVisible(t.id === active); win.contentView.addChildView(t.view, 0); if (t.id === active) showActive(); ext.tab(t); },
  unfocus: () => { if (!win.isDestroyed()) ui.webContents.focus(); },
  detach: (view) => { if (!win.isDestroyed()) win.contentView.removeChildView(view); },
  navigated: (t) => { if (t.id === active) recording = false; },
  session: (room) => net.room(room).session, visited: (t) => net.room(t.room).visited(t.url),
  contextMenu: (t, p) => menus.page(t, p, { x: p.x + inset.left, y: p.y + inset.top, flip: p.x + inset.left }),
  found: (r) => ui.webContents.send('ui', { t: 'found', at: r.activeMatchOrdinal, of: r.matches }),
  authEnd: () => { stack(); push(); },
  leave: (t) => { boxes.drop(t.id, 'leave'); return boxes.inTab(t.id, { kind: 'leave', title: tr('Vil du forlate siden?'), text: tr('Det du har skrevet, er kanskje ikke lagret.'), yes: tr('Forlat siden'), no: tr('Bli'), sign: 'page', warn: true }).then((r) => r.yes); },
  speak: (t, o) => boxes.inTab(t.id, o), unasked: (t, kind) => boxes.drop(t.id, kind),
  async icon(t, urls) {
    const page = t.url;
    for (const u of urls.slice(0, 3)) {
      try {
        if (!/^(https?|data):/.test(u)) continue;
        const r = await t.session.fetch(u, { credentials: 'omit', signal: AbortSignal.timeout(8000) });
        const type = r.headers.get('content-type')?.split(';')[0] || 'image/x-icon', raw = Buffer.from(await r.arrayBuffer());
        // Store bilder krympes, for ikonet vises i 16 punkter og lagres med fanene.
        if (!r.ok || !raw.length || raw.length > 2e6 || !/^image\/[\w.+-]+$/.test(type)) continue;
        const data = `data:${type};base64,${raw.toString('base64')}`, small = raw.length > 8e3 && /png|jpe?g/.test(type) ? await shrink(data) : '';
        if (!small && raw.length > 200e3) continue;
        if (t.url === page || originOf(t.url) === originOf(page)) t.setIcon(small || data);
        return;
      } catch {}
    }
  },
};

const home = () => (store.settings.home ? op('resolve', { q: store.settings.home }) : pageUrl('start'));

/** En http-adresse brukeren har lagret passord for over https. Den skal aldri åpnes ukryptert. */
tabUi.strict = (t, url) => passwords.match(t.room, originOf(url)).length > 0;

/** Åpner en ny fane. Med `webContents` har en side åpnet vinduet selv, og motoren laster adressen. */
function open(url, { opener = null, background = false, webContents = null, pinned = false, title = '', room = opener?.room ?? store.room } = {}) {
  if (store.isMail(room)) { opener = null; room = mailRoom() === store.owner(room) ? store.room : store.owner(room); } // en lenke fra e-postpanelet
  const t = new Tab(tabUi, url, title, room);
  if (pinned) t.keep();
  const at = opener ? tabs.indexOf(opener) + 1 : tabs.length;
  tabs.splice(Math.max(at, tabs.findLastIndex((x) => x.room === room && x.pinned) + 1), 0, t);
  if (webContents) t.create(webContents);
  if (shut(room)) {
    // Fanen venter til området er låst opp, og siden lastes ikke før det.
    if (webContents) t.wc.setAudioMuted(true);
    if (background || opener) push(); else activate(t.id);
    return t.wc;
  }
  if (background) { if (!webContents) t.load(url); push(); } else activate(t.id);
  return t.wc;
}

function activate(id) {
  const t = tabs.find((x) => x.id === id);
  if (!t) return;
  if (shut(t.room)) { remember(t); return showLock(t.room); } // siden vises når området er låst opp
  hideMenu();
  const old = current(), from = store.room;
  if (old && old !== t) { old.lastActive = Date.now(); old.wc?.stopFindInPage('clearSelection'); }
  const moved = t.room !== store.room;
  store.room = t.room;
  if (t.room !== SECRET && base !== t.room) { base = t.room; op('base', { id: base }); }
  remember(t);
  used.set(t.room, Date.now());
  active = id;
  recording = false;
  t.lastActive = Date.now();
  t.wake();
  ext.selected(t);
  showActive();
  if (moved) applyTheme(); // området kan ha sin egen farge
  ui.webContents.send('ui', { t: 'switched' });
  if (t.url.startsWith(pageUrl('start'))) focusField(); else t.wc?.focus();
  boxes.changed();
  if (boxes.now()) focusBox();
  if (moved) left(from);
}

/** Husker de to siste fanene som var fremme i området. */
function remember(t) { const seen = lastIn.get(t.room) || []; if (seen[0] !== t.id) lastIn.set(t.room, [t.id, seen[0]]); }

/** Lukker en fane. En favoritt blir stående, men siden i den lukkes, med mindre den skal bort (`gone`). */
function closeTab(id, gone = false) {
  if (quitting) return; // vinduet rives ned, og fanene med det
  const i = tabs.findIndex((t) => t.id === id);
  if (i < 0) return;
  const t = tabs[i], stays = t.pinned && !gone, beside = tabsIn(t.room).slice(0, tabsIn(t.room).indexOf(t)).filter((x) => !x.pinned).length;
  if (stays) t.goHome();
  else {
    tabs.splice(i, 1);
    if (isWeb(t.url)) { closed.push({ url: t.url, room: t.room }); if (closed.length > 50) closed.shift(); }
    t.sleep(false);
    net.room(t.room).forgetLater([...t.origins]);
    if (t.room === SECRET && !tabsIn(SECRET).length) return endSecret();
  }
  if (active === id) {
    // Favoritter som hviler, vekkes bare når brukeren selv velger dem.
    const left = tabsIn(t.room).filter((x) => x !== t && (!x.pinned || x.wc)), plain = left.filter((x) => !x.pinned);
    const next = left.find((x) => x.id === lastIn.get(t.room)?.[1]) || plain[Math.min(beside, plain.length - 1)] || left[0];
    if (next) activate(next.id);
    // Er det flere områder eller favoritter, blir vinduet stående. Å lukke startsiden der lukker det, som ellers.
    else if ((store.settings.rooms.length > 1 || tabsIn(t.room).length) && !t.url.startsWith(pageUrl('start'))) open(pageUrl('start'));
    else return win.close();
  }
  push();
}

// ---- arbeidsområder ----

function goRoom(id) {
  if (id === store.room || !allRooms().some((r) => r.id === id)) return;
  if (shut(id)) showLock(id); else enter(id);
}

/** Viser den siste fanen i området. */
function enter(id) {
  const mine = tabsIn(id), t = mine.find((x) => x.id === lastIn.get(id)?.[0]) || mine[0];
  if (t) activate(t.id); else open(home(), { room: id });
}

// ---- lås på arbeidsområder ----

const used = new Map(); // arbeidsområde → når det sist ble brukt
let lockWrong = false, unlocking = false;

/** Viser at området er låst, i stedet for en fane. */
function showLock(id) {
  hideMenu();
  const old = current(), from = store.room;
  if (old) old.lastActive = Date.now();
  store.room = id;
  if (base !== id) { base = id; op('base', { id }); }
  active = picking = 0;
  recording = false;
  if (from !== id) lockWrong = false;
  showActive();
  if (from !== id) applyTheme();
  ui.webContents.send('ui', { t: 'switched' });
  boxes.changed();
  if (boxes.now()) focusBox(); else focusLock();
  if (from !== id) left(from);
}

/** Brukeren har gått fra området. */
function left(id) { if (store.settings.lock_leave) lockRoom(id); }

/** Låser området hvis det har PIN eller passord. Sidene der blir stående, uten lyd og uten vinduer som ligger over andre. */
function lockRoom(id) {
  if (!op('room_shut', { id })) return false;
  for (const { wc } of tabsIn(id)) {
    if (!wc) continue;
    wc.setAudioMuted(true);
    wc.closeDevTools();
    for (const f of wc.mainFrame.framesInSubtree) f.executeJavaScript('document.pictureInPictureElement&&document.exitPictureInPicture();document.fullscreenElement&&document.exitFullscreen();0').catch(() => {});
  }
  mail.sync();
  if (note?.room === id && note.act !== 'restart') say(''); // den kan nevne et nettsted eller et brukernavn
  if (id === store.room) {
    if (full) fullscreen(false, true);
    lockWrong = false;
    boxes.refuse(); // et spørsmål kan nevne noe fra området
    ext.closePopups();
    showLock(id);
  }
  tellPages();
  push();
  return true;
}

/** Låser alle områdene som har lås. */
const lockAll = () => store.settings.rooms.filter((r) => lockRoom(r.id));

async function unlock(code) {
  const id = store.room;
  if (!shut(id) || unlocking) return;
  unlocking = true;
  push();
  const ok = await locks.check(id, code).catch((e) => { log(e); return false; });
  unlocking = false;
  if (store.room !== id || !shut(id)) return push(); // brukeren gikk et annet sted i mellomtiden
  lockWrong = !ok;
  if (!ok) return focusLock();
  op('room_open', { id });
  net.room(id).forgetLater();
  for (const t of tabsIn(id)) t.wc?.setAudioMuted(t.muted);
  tellPages();
  enter(id);
}

/** Setter, bytter eller fjerner låsen fra siden Arbeidsområder. Den gamle koden må til for å endre noe. */
async function changeLock(t, { id, now, code }) {
  const r = store.settings.rooms.find((x) => x.id === id), tell = (error = '') => t.post({ t: 'locked', id, error });
  if (!r || r.shut) return;
  if (code && !locks.valid(code)) return tell(tr('Bruk minst fire tegn.'));
  if (r.lock && !(await locks.check(id, now))) {
    const s = Math.ceil(locks.wait(id) / 1000);
    return tell(s ? tr('Feil for mange ganger. Prøv igjen om {0}.', s < 90 ? tr('{0} sekunder', s) : tr('{0} minutter', Math.ceil(s / 60))) : r.lock === 'pin' ? tr('Den nåværende PIN-en er feil.') : tr('Det nåværende passordet er feil.'));
  }
  if (!op('lock_set', { id, lock: code ? await locks.make(code) : '' })) return;
  store.save(sessionNow());
  store.backup();
  used.set(id, Date.now());
  settingsChanged();
  tell();
  if (id !== store.room) left(id);
  const key = op('keys').lock;
  say(code ? tr('{0} har fått lås.{1}', r.name, key ? tr(' Trykk {0} for å låse med en gang.', key) : '') : tr('Låsen på {0} er fjernet.', r.name));
}

/** Et område med lås slettes aldri uten et spørsmål. Det er også veien ut når koden er glemt. */
async function dropLocked(id) {
  const r = store.settings.rooms.find((x) => x.id === id);
  if (!r || !(await ask(tr('Vil du slette {0}?', r.name), tr('Faner, bokmerker, historikk, lagrede passord og innlogginger i området blir borte for godt. Det kan ikke angres. Filer du har lastet ned, blir liggende.'), { yes: tr('Slett området'), no: tr('Avbryt'), sign: 'trash', warn: true }))) return;
  if (store.settings.rooms.length < 2) addRoom('Privat');
  await removeRoom(id);
  say(tr('{0} er slettet.', r.name));
}

/** Låser det som ikke er brukt på en stund. Lyd regnes som bruk, så en film ikke blir avbrutt. */
function lockUnused() {
  const { lock_minutes: minutes, rooms } = store.settings, now = Date.now();
  for (const r of rooms) {
    if (!r.lock || r.shut) continue;
    const here = r.id === store.room && win.isFocused() && (TEST?.idle ?? powerMonitor.getSystemIdleTime()) < 15;
    if (here || !used.has(r.id) || tabsIn(r.id).some((t) => t.wc && (t.audio || t.wc.usesMedia))) used.set(r.id, now);
    else if (minutes && now - used.get(r.id) >= minutes * 60e3) lockRoom(r.id);
  }
}

function stepRoom(d) {
  const all = allRooms(), i = all.findIndex((r) => r.id === store.room);
  goRoom(all[(i + d + all.length) % all.length].id);
}

/** Tallet brukes i navn på disken og må aldri gå igjen, så klokken teller. */
function addRoom(name, color = '') {
  let id = Math.floor(Date.now() / 1000);
  while (store.settings.rooms.some((r) => r.id === id)) id++;
  const ok = op('room_add', { id, name, color });
  settingsChanged();
  if (ok && ext.any()) ext.room(id);
  return ok ? id : null;
}

/** Fjerner området med faner, bokmerker, historikk og alt nettstedene har lagret der. */
async function removeRoom(id) {
  const all = store.settings.rooms;
  if (all.length < 2 || !all.some((r) => r.id === id)) return;
  if (id === store.room) goRoom((all.find((r) => r.id !== id && !r.shut) || all.find((r) => r.id !== id)).id);
  for (const t of tabsIn(id)) { tabs.splice(tabs.indexOf(t), 1); t.sleep(false); }
  lastIn.delete(id);
  if (base === id) { base = all.find((r) => r.id !== id).id; op('base', { id: base }); }
  for (let i = closed.length; i--;) if (closed[i].room === id) closed.splice(i, 1);
  const letters = mail.remove(id);
  op('room_remove', { id });
  passwords.removeRoom(id);
  settingsChanged();
  await letters;
  await net.room(id).clearAll();
}

/** Inkognito: en økt som bare finnes i minnet, og som slettes når den siste fanen der lukkes. */
function openSecret(url = '') {
  if (!url && store.room !== SECRET && tabsIn(SECRET).length) return goRoom(SECRET);
  open(url || pageUrl('start'), { room: SECRET });
}

function endSecret() {
  const mine = tabsIn(SECRET);
  if (store.room === SECRET) goRoom(store.settings.rooms.some((r) => r.id === base) ? base : store.settings.rooms[0].id);
  for (const t of mine) { tabs.splice(tabs.indexOf(t), 1); t.sleep(false); }
  lastIn.delete(SECRET);
  for (let i = closed.length; i--;) if (closed[i].room === SECRET) closed.splice(i, 1);
  net.endSecret(store.room);
  forgetCerts(SECRET);
  say(tr('Inkognito er lukket. Historikk, informasjonskapsler og innlogginger derfra er slettet.'));
}

/** Åpner siden på nytt i et annet område. Innloggingen følger ikke med. */
function sendToRoom(t, room) {
  open(t.url, { room, background: true, pinned: t.pinned });
  closeTab(t.id, true);
  say(tr('Fanen er flyttet til {0}{1}.', shut(room) ? tr('det låste området ') : '', store.settings.rooms.find((r) => r.id === room).name));
}

function step(d) {
  const mine = tabsIn().filter((t) => !t.pinned || t.wc), i = mine.findIndex((t) => t.id === active);
  activate(mine[(i + d + mine.length) % mine.length].id);
}

/** Gjør fanen til en favoritt i arbeidsområdet sitt, eller til en vanlig fane igjen. */
function pin(t) {
  if (t.room === SECRET) return say(tr('Favoritter lagres, så de kan ikke lages i inkognito.'));
  if (t.pinned) {
    if (!t.wc && t.id !== active) return closeTab(t.id, true);
    t.pinned = false;
  } else {
    if (!isWeb(t.url)) return say(tr('Åpne nettstedet du vil ha som favoritt først.'));
    if (favorite(t.url, t.room)) return say(tr('Denne siden er allerede en favoritt.'));
    t.keep();
  }
  tabs = [...tabs.filter((x) => x.pinned), ...tabs.filter((x) => !x.pinned)];
  push();
}
const favorite = (url, room = store.room) => tabsIn(room).find((x) => x.pinned && x.home === url);

/** Legger til en favoritt uten å åpne siden. */
function addFavorite(url, title) {
  if (!isWeb(url) || favorite(url) || store.room === SECRET) return;
  const t = new Tab(tabUi, url, title, store.room);
  t.keep();
  tabs.splice(tabs.findLastIndex((x) => x.pinned) + 1, 0, t);
  push();
}

function moveTab(id, to) {
  const t = tabs.find((x) => x.id === id);
  if (!t) return;
  const mine = tabsIn(t.room).filter((x) => x !== t), pins = mine.filter((x) => x.pinned).length;
  mine.splice(t.pinned ? Math.min(to, pins) : Math.max(to, pins), 0, t);
  tabs = [...tabs.filter((x) => x.room !== t.room), ...mine];
  push();
}

/** Går til en egen side, i en fane som alt viser den hvis det finnes en. */
function openPage(name) {
  // Passord, utvidelser og områder lagres, så de sidene hører ikke hjemme i inkognito.
  if (store.room === SECRET && /^(passwords|extensions|rooms|welcome)/.test(name)) goRoom(base);
  const url = pageUrl(name), there = tabsIn().find((t) => t.url.split('#')[0] === url), t = current();
  if (there) return activate(there.id);
  if (t?.url.startsWith(pageUrl('start'))) { ui.webContents.send('ui', { t: 'left' }); t.load(url); t.wc.focus(); } else open(url, { opener: t });
}

/** PC-geek i innstillingene: minnet fordelt på faner og prosesser, og versjonene. Måles bare når noen ber om det. */
function geekInfo() {
  const left = new Map(app.getAppMetrics().map((p) => [p.pid, p])), mb = (p) => (p.memory.privateBytes ?? p.memory.workingSetSize) / 1024;
  const size = (n) => `${Math.round(n)} MB`, rows = [];
  let asleep = 0;
  for (const t of tabs) {
    if (shut(t.room) || t.room === SECRET) continue; // låste områder og inkognito vises ikke
    if (!t.wc) { asleep++; continue; }
    const p = left.get(t.wc.getOSProcessId());
    if (p) rows.push([t.title || t.url, size(mb(p))]);
    left.delete(p?.pid);
  }
  const kinds = new Map();
  for (const p of left.values()) {
    const kind = { Browser: tr('Selve nettleseren'), GPU: tr('Skjermkortet'), Tab: tr('Verktøylinje, rammer og utvidelser') }[p.type] || p.serviceName || p.name || p.type;
    kinds.set(kind, (kinds.get(kind) || 0) + mb(p));
  }
  if (asleep) rows.push([tr('Faner i dvale: {0}', asleep), '']);
  const lists = op('lists').filter((l) => l.used).map(({ file }) => {
    let when = tr('fulgte med programmet');
    try { when = fs.statSync(store.file(path.join('lists', file))).mtime.toISOString().slice(0, 10); } catch {}
    return [file, when];
  });
  return [
    [tr('Faner'), rows],
    [tr('Andre prosesser'), [...kinds].sort((a, b) => b[1] - a[1]).map(([k, n]) => [k, size(n)])],
    [tr('Filterlister'), lists],
    [tr('Versjoner'), [['Nattugle', app.getVersion()], ['Chromium', process.versions.chrome], ['Electron', process.versions.electron], ['V8', process.versions.v8]]],
  ];
}

/** Alt som er blokkert i fanen, slik det var da valget ble gjort, på en egen side. */
function showTraffic(from, host = '') {
  const t = tabOf(open(pageUrl('traffic'), { opener: from }));
  if (t) t.report = { page: shownUrl(from), total: from.blocked, host, items: from.log.slice() };
}

/** En nettside eller PDF på PC-en, som file-adresse. Aldri fra en nettverksmappe, for da ville Windows sendt påloggingen dit. */
function localFile(text, from = '') {
  let file = text.trim().replace(/^"(.*)"$/, '$1');
  try { if (/^file:\/\/\//i.test(file)) file = fileURLToPath(file); } catch { return ''; }
  if (from && !path.isAbsolute(file)) file = path.join(from, file);
  if (!path.isAbsolute(file) || /^[\\/]{2}/.test(file) || !/\.(html?|xhtml|pdf|svg)$/i.test(file)) return '';
  try { return fs.statSync(file).isFile() ? pathToFileURL(file).href : ''; } catch { return ''; }
}

function go(text) {
  const url = localFile(text) || op('resolve', { q: text }), t = current();
  ui.webContents.send('ui', { t: 'left' });
  if (t) { t.load(url); t.wc.focus(); } else open(url);
  push();
}

const focusField = () => { if (full || boxes.now()) return; if (shut()) return focusLock(); ui.webContents.focus(); push(); setImmediate(() => ui.webContents.send('ui', { t: 'field' })); }; // etter `push`, så feltet kjenner den nye fanen

/** Sier hvem som fyller skjermen, så en side ikke kan tegne en falsk nettleser eller et falskt Windows uten at det synes. */
let hint = null, hintTimer;
function tellFull(t) {
  clearTimeout(hintTimer);
  if (hint) { win.contentView.removeChildView(hint); hint.webContents.close(); hint = null; }
  if (!t) return;
  let host = '';
  try { host = new URL(t.url).host; } catch {}
  const v = hint = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true, transparent: true } }), text = tr('{0} vises i fullskjerm. Trykk Esc for å avslutte.', host || tr('Siden')).replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`);
  v.setBackgroundColor('#00000000');
  v.webContents.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><meta http-equiv=Content-Security-Policy content="default-src 'none';style-src 'unsafe-inline'"><title>Fullskjerm</title><style>html{overflow:hidden}body{margin:0;height:100vh;display:grid;place-items:center;font:15px "Segoe UI",system-ui,sans-serif;color:#fff}p{margin:0;max-width:92vw;box-sizing:border-box;padding:10px 18px;border-radius:10px;background:#1b1e23;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;direction:ltr}</style><p>${text}</p>`)}`).catch(() => {});
  const place = () => { if (hint !== v || win.isDestroyed()) return; const [w] = win.getContentSize(), width = Math.min(640, w); v.setBounds({ x: Math.round((w - width) / 2), y: 24, width, height: 48 }); win.contentView.addChildView(v); };
  place();
  for (const ms of [150, 600, 1500]) setTimeout(place, ms); // vinduet vokser litt etter litt
  hintTimer = setTimeout(() => tellFull(null), 5000);
}

function fullscreen(on, page = false) {
  if (page) pageFull = on;
  full = on;
  win.setFullScreen(on);
  tellFull(on && page ? current() : null);
  showActive();
}

function reload(hard) {
  const t = current();
  if (!t?.wc) return t?.wake();
  if (t.loading) t.wc.stop();
  else if (t.failed) t.load(t.url);
  else t.move(() => (hard ? t.wc.reloadIgnoringCache() : t.wc.reload()));
}

function act(id) {
  if (boxes.modal()) return;
  if (shut() && !['secret', 'nextroom', 'prevroom'].includes(id)) return focusLock();
  const t = current(), wc = t?.wc, s = store.settings;
  const actions = {
    newtab: () => open(s.newtab_home ? home() : pageUrl('start')), close: () => closeTab(active), reopen: () => { const i = closed.findLastIndex((p) => p.room === store.room); if (i >= 0) open(closed.splice(i, 1)[0].url); },
    secret: () => openSecret(), nextroom: () => stepRoom(1), prevroom: () => stepRoom(-1), rooms: () => openPage('rooms'), welcome: () => openPage('welcome'), bookmarks: () => openPage('bookmarks'),
    lock: () => { const done = lockAll(); if (!done.length) openPage('rooms'); else if (!shut()) say(tr('{0} er låst.', done.map((r) => r.name).join(tr(' og ')))); },
    next: () => step(1), prev: () => step(-1), pin: () => t && pin(t), mute: () => t?.mute(!t.muted), address: focusField,
    back: () => wc && t.move(() => wc.navigationHistory.goBack()), forward: () => wc && t.move(() => wc.navigationHistory.goForward()), reload: () => reload(false), hardreload: () => reload(true), home: () => t?.load(home()),
    bookmark: () => { if (t?.room === SECRET && shut(base)) return say(tr('Bokmerket hører til {0}, som er låst.', store.settings.rooms.find((r) => r.id === base).name)); if (t && isWeb(t.url)) { op('mark', { url: t.url, title: t.title }); push(); } },
    marksbar: () => set('marks_bar', s.marks_bar === 'always' ? 'never' : 'always'), sidetabs: () => set('side_tabs', !s.side_tabs), sidehide: () => s.side_tabs && set('side_hide', !s.side_hide),
    history: () => openPage('history'), passwords: () => openPage('passwords'), extensions: () => openPage('extensions'), downloads: () => openPage('downloads'), settings: () => openPage('settings'), nytt: () => openPage('nytt'),
    mail: () => { const at = mailRoom(); if (shut(at)) return say(tr('E-posten hører til {0}, som er låst.', store.settings.rooms.find((r) => r.id === at).name)); if (!mail.toggle()) openPage('settings#epost'); },
    hide: () => { if (wc && isWeb(t.url)) { picking = t.id; wc.focus(); t.post({ t: 'picker', code: op('picker') }); } },
    shield: () => { if (t && isWeb(t.url)) { op('flip', { list: 'allow', url: t.url }); settingsChanged(); reload(false); } },
    fullscreen: () => fullscreen(!full), find: () => { if (!full) { ui.webContents.focus(); ui.webContents.send('ui', { t: 'find' }); } }, print: () => wc?.print({}, () => {}),
    devtools: () => wc?.toggleDevTools(), zoomin: () => t?.zoom(1), zoomout: () => t?.zoom(-1), zoom0: () => t?.zoom(0),
  };
  actions[id]?.();
}

// ---- tastatur ----

const KEYS = { ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', Space: 'Space', Tab: 'Tab', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Comma: ',', Period: '.' };
const FIXED = { ...(MAC && { 'Ctrl+Alt+I': 'devtools', 'Ctrl+Alt+Left': 'prev', 'Ctrl+Alt+Right': 'next' }), 'Ctrl+F': 'find', 'Ctrl+P': 'print', 'Ctrl+Shift+R': 'hardreload', 'Ctrl+F5': 'hardreload', F12: 'devtools', 'Ctrl+Shift+I': 'devtools' };

/** Hovedtasten: Ctrl, eller ⌘ på Mac. Der brukes Ctrl bare sammen med Tab. */
const main = (i) => (MAC ? i.meta || (i.control && i.code === 'Tab') : i.control);

function combo(i) {
  if (MAC && i.control && i.code !== 'Tab') return '';
  // Med ⌥ skriver Mac tegn som π, så der må vi se på selve tasten.
  const k = MAC && i.alt && /^Key[A-Z]$/.test(i.code) ? i.code[3] : /^[a-z]$/i.test(i.key) ? i.key.toUpperCase() : /^Digit\d$/.test(i.code) ? i.code[5] : /^F\d+$/.test(i.key) ? i.key : KEYS[i.code];
  return k ? `${main(i) ? 'Ctrl+' : ''}${i.alt ? 'Alt+' : ''}${i.shift ? 'Shift+' : ''}${k}` : '';
}

function key(e, i, t) {
  if (i.type !== 'keyDown') return;
  // Mens en boks venter på svar, går tastene dit. Gjelder den bare fanen, virker hurtigtastene som før.
  if (boxes.now() && (t ? t.id === active : boxes.modal())) {
    const quick = main(i) || i.alt || /^F\d/.test(i.key);
    if (boxes.modal() ? (t || quick) && !(i.alt && i.key === 'F4') : !quick) e.preventDefault();
    if (t) focusBox();
    if (boxes.modal() || !quick) return;
  }
  if (menu && !['Control', 'Alt', 'Shift', 'Meta'].includes(i.key)) {
    const steps = ['ArrowDown', 'ArrowUp'].includes(i.key);
    // Skriver brukeren videre, er forslagene i veien.
    if (menu.soft && !steps && i.key !== 'Escape' && !(i.key === 'Enter' && menu.moved)) return hideMenu();
    if (steps) menu.moved = true;
    if (!main(i) && !i.alt) { e.preventDefault(); return ui.webContents.send('ui', { t: 'menukey', key: i.key }); }
    hideMenu(); // en hurtigtast virker også mens menyen er åpen
  }
  if (main(i) && !i.alt && ['+', '=', '-', '0', 'Add', 'Subtract'].includes(i.key)) { e.preventDefault(); return act({ '-': 'zoomout', Subtract: 'zoomout', 0: 'zoom0' }[i.key] || 'zoomin'); }
  const c = combo(i);
  if (!c) { if (i.key === 'Escape' && full && !pageFull) { e.preventDefault(); fullscreen(false); } return; }
  if (recording && t?.id === active) { e.preventDefault(); return t.post({ t: 'key', key: c }); }
  if (MAC && MOVES.test(c)) return; // siden får dem først, se preload.js
  const id = op('action', { combo: c }) || FIXED[c];
  if (id) { e.preventDefault(); return act(id); }
  const n = /^Ctrl\+([1-9])$/.exec(c)?.[1];
  if (n) { e.preventDefault(); const mine = tabsIn(), x = n === '9' ? mine.at(-1) : mine[n - 1]; if (x) return activate(x.id); }
  const r = allRooms()[/^Alt\+([1-9])$/.exec(c)?.[1] - 1];
  if (r) { e.preventDefault(); goRoom(r.id); }
}

/** Tastene mens e-postpanelet har fokus. De som gjelder siden, gjelder e-posten, og resten virker som ellers. */
function mailKey(e, i, t) {
  if (i.type !== 'keyDown') return;
  const c = combo(i), id = op('action', { combo: c }) || FIXED[c], { wc } = t;
  const own = { close: () => mail.toggle(false), reload: mail.reload, hardreload: mail.reload, back: () => wc.navigationHistory.goBack(), forward: () => wc.navigationHistory.goForward(), print: () => wc.print({}, () => {}), devtools: () => wc.toggleDevTools() }[id];
  const zoom = main(i) && !i.alt && { '+': 1, '=': 1, Add: 1, '-': -1, Subtract: -1, 0: 0 }[i.key];
  if (boxes.now() || menu) return key(e, i, null);
  if (typeof zoom === 'number') { e.preventDefault(); return t.zoom(zoom); }
  if (id === 'find') return; // Nattugles søk gjelder fanen
  if (MAC && MOVES.test(c)) return; // flytter i teksten på Mac
  if (own) { e.preventDefault(); return own(); }
  key(e, i, null);
}

const MOVES = /^(Ctrl|Alt)\+(Shift\+)?(Left|Right|Up|Down|Home|End)$/;
if (MAC) ipcMain.on('combo', (e, c) => { if (e.sender === current()?.wc && !boxes.now() && MOVES.test(c)) act(op('action', { combo: c })); });

/** Menylinjen øverst på skjermen på Mac. Den må finnes for at kopiering og innliming skal virke. */
function menuLine() {
  if (!MAC) return;
  const s = store.settings, keys = Object.fromEntries(op('defaults').map(([id, key]) => [id, s.keys[id] ?? key]));
  menuBar(Menu, { act, keys, report: () => open(reportUrl()), checkUpdate: () => update.check() });
  win.setWindowButtonPosition({ x: 14, y: Math.round(([34, 40, 46][s.density] - 14) / 2) });
}

// ---- meldinger fra sidene og grensesnittet ----

/** Motoren lar enhver side lukke fanen sin. Som i andre nettlesere skal bare et vindu en side har åpnet, kunne lukke seg selv. */
const STAY = 'window.close = new Proxy(window.close, { apply() {} });\n';

ipcMain.on('script', (e, url) => {
  let code = '';
  const tab = tabOf(e.sender), room = tab?.room;
  // Rammen har ikke fått den nye adressen ennå, så den kommer fra preload.js, som siden ikke når.
  try { code = op('script', { room, url, top: e.senderFrame?.parent ? e.senderFrame.top.url : url }) || ''; code = tellGoogle(url) + code; if (tab && !tab.given) code = STAY + code; } catch (x) { console.error(x); }
  e.returnValue = code; // sendes med en gang, så den kan bare settes én gang
});

ipcMain.on('page', (e, m) => {
  const f = e.senderFrame, t = tabOf(e.sender);
  if (!t || !f || f.parent || !m) return; // bare hovedrammen får snakke med nettleseren
  const url = f.url;
  if (store.isMail(t.room)) {
    // Advarsler og feilsider kan også stå i panelet. Resten av Nattugles sider hører hjemme i faner.
    if (isWeb(url)) { if (m.t === 'css') { const css = op('css', { url, classes: m.classes, ids: m.ids }); if (css) t.post({ t: 'css', css }); } } else if (internal(url)) {
      if (m.t === 'home') mail.home(t.room);
      if (m.t === 'proceed') t.load(op('proceed', { page: url }));
      if (m.t === 'retry') t.load(t.url);
    }
    return;
  }
  if (isWeb(url)) {
    if (m.t === 'css') { const css = op('css', { url, classes: m.classes, ids: m.ids }); if (css) t.post({ t: 'css', css }); }
    if (m.t === 'dirty') t.dirty = true;
    if (m.t === 'login' && t.room !== SECRET) op('remember', { list: 'logins', site: t.op('site', { url }).root });
    if (m.t === 'pick') {
      const mine = picking === t.id;
      picking = 0;
      if (mine && op('rule', { url, sel: String(m.sel || '') })) { tellPages(); refilter(); }
    }
    if (m.t === 'unpick' && op('unrule', { url })) { tellPages(); refilter(); }
    return;
  }
  if (extensions.isExt(url) || !internal(url)) return;
  const on = (name) => url.split(/[?#]/)[0] === pageUrl(name);
  if (on('settings') || on('welcome')) {
    if (m.t === 'set') set(String(m.key), m.value, t.room);
    if (m.t === 'reset') { op('reset'); languageChanged(); settingsChanged(); refilter(); }
    if (m.t === 'standard') tellStandard();
    if (m.t === 'choose-standard') standard.choose().catch(() => say(MAC ? tr('Åpne Systeminnstillinger, og velg Skrivebord og Dock.') : tr('Åpne Innstillinger i Windows, og velg Apper og Standardapper.')));
    if (m.t === 'vault') vault().then((yes) => t.post({ t: 'vault', on: yes }));
    if (m.t === 'vault-open' && MAC) shell.openExternal('x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?FileVault').catch(log);
    if (m.t === 'record') recording = !!m.on;
    if (m.t === 'geek') t.post({ t: 'geek', groups: geekInfo() });
    if (m.t === 'mail-out' && !shut(mailRoom(t.room))) mail.logout(mailRoom(t.room)).then(() => say(tr('Du er logget ut av e-posten.')));
  }
  // Startsiden tilpasses på siden selv, og får bare endre det som gjelder den.
  if (on('start') && t.room !== SECRET) {
    if (m.t === 'set' && /^(start|clock)_/.test(String(m.key))) set(String(m.key), m.value);
    if (m.t === 'image') {
      const b = /^data:image\/jpeg;base64,([\w+/=]+)$/.exec(m.data)?.[1];
      if (b) { fs.writeFileSync(store.file('background.jpg'), Buffer.from(b, 'base64')); set('start_image', true); }
    }
  }
  if (on('rooms') || on('welcome')) {
    if (m.t === 'room-add') { const id = addRoom(String(m.name || ''), String(m.color || '')); if (id && m.go) goRoom(id); }
    if (m.t === 'room-remove') { if (store.settings.rooms.find((r) => r.id === m.id)?.lock) dropLocked(m.id); else removeRoom(m.id); }
    if (m.t === 'room-lock') changeLock(t, { id: m.id, now: String(m.now || ''), code: String(m.code || '') });
    if (m.t === 'set' && ['lock_leave', 'lock_minutes'].includes(m.key)) set(m.key, m.value);
    if (m.t === 'room-go') goRoom(m.id);
    if (m.t === 'room-set') { op('room_set', { id: m.id, name: m.name, color: m.color }); settingsChanged(); }
  }
  if (on('welcome')) {
    const added = (id, pages) => { const n = t.op('import', { pages }); push(); t.post({ t: 'imported', id, found: pages.length, added: n }); };
    if (m.t === 'sources') t.post({ t: 'sources', list: importer.sources().map(({ id, name, profile }) => ({ id, name, profile })) });
    if (m.t === 'import') { try { added(m.id, importer.read(m.id)); } catch (x) { console.error(x); t.post({ t: 'imported', id: m.id, error: true }); } }
    if (m.t === 'import-pages') added(undefined, m.pages);
    const tell = () => t.post({ t: 'extensions', have: ext.shown().map((x) => x.id) });
    if (m.t === 'extensions') tell();
    if (m.t === 'ext-add') ext.install(String(m.id), t.room).then(tell);
    if (m.t === 'welcomed') { op('welcomed'); t.load(home()); focusField(); }
  }
  if (on('nytt') && m.t === 'news') set('news', !!m.on);
  if (on('nytt') && m.t === 'set' && m.key === 'mail') set('mail', m.value, t.room);
  if (on('traffic') && m.t === 'report' && t.report) {
    const { report } = t;
    t.post({ t: 'report', report });
    filters.explain(report.items.map((x) => ({ url: x.url, source: x.source, kind: require('./net').KINDS[x.type] || 'other', method: x.method }))).then((rules) => { if (t.report === report) t.post({ t: 'rules', rules }); });
  }
  if (on('traffic') && m.t === 'copy') clipboard.writeText(String(m.text));
  if (on('passwords')) passwordPage(t, m);
  if (on('extensions')) {
    if (m.t === 'ext-on') ext.toggle(m.id, !!m.on).then(tell);
    if (m.t === 'ext-add') ext.install(String(m.id), t.room).then(tell);
    if (m.t === 'ext-pin') ext.pin(m.id, !!m.on);
    if (m.t === 'ext-remove') ext.askRemove(m.id).then(tell);
    if (m.t === 'ext-options') ext.openOptions(m.id);
    if (m.t === 'ext-find') open(ext.storeUrl(), { opener: t });
    if (m.t === 'ext-update') ext.update().then((n) => { say(n ? tr('{0} {1} er oppdatert.', n, n === 1 ? tr('utvidelse') : tr('utvidelser')) : tr('Alle utvidelsene er oppdatert.')); tell(); }, () => say(tr('Fikk ikke sjekket om det finnes nye versjoner.')));
    if (m.t === 'extensions' || m.t === 'ext-pin') tell();
    function tell() { t.post({ t: 'extensions', list: ext.shown() }); }
  }
  if (on('bookmarks')) {
    if (m.t === 'mark-delete' && t.op('marks')[m.i]?.url === m.url) t.op('delete_mark', { i: m.i });
    if (m.t === 'folder-delete' && m.folder) t.op('delete_folder', { folder: m.folder });
    t.post({ t: 'marks', list: t.op('marks') });
    push();
  }
  if (m.t === 'go') go(String(m.q || ''));
  if (m.t === 'home') t.load(pageUrl('start'));
  if (m.t === 'proceed') t.load(op('proceed', { page: url }));
  if (m.t === 'retry') t.load(t.url);
  if (m.t === 'clear-history') { t.op('clear_history'); t.load(pageUrl('history')); }
  if (url.startsWith(pageUrl('downloads'))) {
    if (m.t === 'downloads') t.post({ t: 'downloads', list: net.downloads.list(t.room) });
    if (m.t === 'download') net.downloads.act(t.room, m.id, m.act);
  }
});

// ---- passord ----

/** Det som gjelder akkurat denne siden i en fane. Bare hovedsiden og rammer fra samme nettsted får svar. */
ipcMain.on('login', (e, m) => {
  const f = e.senderFrame, t = tabs.find((x) => x.wc === e.sender);
  if (!t || !f || !m || !isWeb(f.url) || f.origin !== f.top.origin || !store.settings.save_passwords) return;
  const { origin } = f, room = t.room;
  if (m.t === 'user') t.loginName = { origin, user: String(m.user).slice(0, 300), time: Date.now() };
  if (m.t === 'cred') {
    // Noen sider spør om brukernavnet først og passordet på neste side.
    const before = t.loginName?.origin === origin && Date.now() - t.loginName.time < 300e3 ? t.loginName.user : '';
    t.login = { origin, user: String(m.user || before).slice(0, 300), password: String(m.password).slice(0, 2000), time: Date.now() };
  }
  if (m.t === 'gone' && t.login?.origin === origin) offerPassword(t);
  if (m.t === 'looked') { if (m.password) t.login = null; else offerPassword(t); } // feltet står der ennå, så innloggingen gikk ikke
  if (m.t === 'field' && t.id === active && !menu) {
    const fresh = m.fresh && !skipBank(origin), all = passwords.match(room, origin), z = t.wc.getZoomFactor();
    const fill = (user, password, made) => { try { if (f.origin === origin) f.send('login', { t: 'fill', origin, user, password, fresh: made }); } catch {} };
    if (!all.length && !(fresh && passwords.state() === 'ok')) return;
    showMenu([
      ...all.map((x) => ({ label: x.user || tr('Uten brukernavn'), sign: 'key', click: () => { fill(x.user, x.password); passwords.used(room, x.id); } })),
      ...(fresh ? [{ label: tr('Lag et sterkt passord'), sign: 'shield', click: () => fill('', passwords.strong(), true) }] : []),
      { type: 'separator' }, { label: tr('Lagrede passord'), click: () => act('passwords') },
    ], { x: inset.left + m.x * z, y: inset.top + (m.y + 4) * z, w: Math.min(m.w * z, 360) }, true);
  }
});

/** En bank Nattugle kjenner, der passord ikke skal lagres. Da foreslås det heller ikke et nytt, for det ville blitt borte. */
const skipBank = (url) => store.settings.skip_banks && op('site', { url }).bank;

/** Spør om passordet skal lagres, når innloggingen ser ut til å ha gått bra. */
function offerPassword(t) {
  const { login } = t, room = t.room;
  t.login = null;
  if (shut(room) || ext.keepsPasswords()) return;
  if (!login || Date.now() - login.time > 60e3) return;
  const { origin, user, password } = login, kind = passwords.question(room, origin, user, password), host = new URL(origin).host;
  if (!kind || (kind === 'new' && skipBank(origin))) return;
  say(kind === 'new' ? tr('Vil du lagre passordet{0} på {1}?', user ? tr(' for {0}', user) : '', host) : tr('Vil du bytte det lagrede passordet for {0}?', user || host), () => { passwords.put(room, origin, user, password); push(); }, kind === 'new' ? tr('Lagre') : tr('Bytt'), 60e3,
    kind === 'new' ? [tr('Aldri her'), () => passwords.never(room, origin)] : [tr('Ikke nå'), () => {}]);
}

/** Kontoene som er lagret for siden, fra nøkkelen i adressefeltet. */
function passwordMenu(t, at) {
  showMenu([...passwords.match(t.room, originOf(t.url)).map((x) => ({ label: x.user || tr('Uten brukernavn'), sign: 'key', submenu: [
    { label: tr('Fyll inn på siden'), click: () => t.wc?.mainFrame.send('login', { t: 'fill', origin: x.origin, user: x.user, password: x.password }) },
    { label: tr('Kopier brukernavnet'), enabled: !!x.user, click: () => clipboard.writeText(x.user) }, { label: tr('Kopier passordet'), click: () => passwordPage(t, { t: 'password-copy', id: x.id }) },
  ] })), { type: 'separator' }, { label: tr('Lagrede passord'), click: () => act('passwords') }], at);
}

async function passwordPage(t, m) {
  const room = t.room, x = m.id && passwords.get(room, m.id);
  const tell = (extra) => { t.post({ t: 'passwords', on: store.settings.save_passwords, ...passwords.all(room), ...extra }); push(); };
  if (m.t === 'passwords') tell();
  if (m.t === 'password-on') { set('save_passwords', !!m.on); tell(); }
  // Har Mac-en Touch ID, må eieren bekrefte før et passord vises, kopieres eller lagres i en fil.
  if (['password-show', 'password-copy', 'password-export'].includes(m.t) && (!(await owner()) || shut(room))) return;
  if (m.t === 'password-show' && x) t.post({ t: 'password', id: x.id, password: x.password });
  if (m.t === 'password-copy' && x) {
    await secret.copy(x.password);
    say(tr('Passordet er kopiert. Det fjernes fra utklippstavlen om et minutt.'));
  }
  if (m.t === 'password-save') { const ok = x ? passwords.edit(room, x.id, String(m.url), String(m.user), String(m.password)) : !!passwords.add(room, [m]); tell({ saved: ok }); }
  if (m.t === 'password-delete' && x) { passwords.remove(room, x.id); tell(); }
  if (m.t === 'password-never') { passwords.never(room, String(m.origin), false); tell(); }
  if (m.t === 'password-import') tell({ added: passwords.add(room, m.list) });
  if (m.t === 'password-export' && await ask(tr('Lagre passordene i en fil?'), tr('Filen er ikke kryptert. Alle som får tak i den, kan lese passordene dine. Slett den når du er ferdig med den.'), { yes: tr('Lagre fil'), no: tr('Avbryt'), sign: 'key', warn: true })) {
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), 'Nattugle-passord.csv'), filters: [{ name: 'CSV', extensions: ['csv'] }] });
    if (r.filePath && !shut(room)) try { fs.writeFileSync(r.filePath, passwords.csv(room)); say(tr('Passordene er lagret i filen.')); } catch { say(tr('Filen kunne ikke lagres.')); }
  }
}

ipcMain.handle('suggest', (e, typed, complete) => (e.sender === ui.webContents ? op('suggest', { typed, complete }) : null));
/** Det grensesnittet får be om mens området er låst. */
const WHEN_SHUT = new Set(['ready', 'inset', 'raise', 'act', 'page', 'box', 'note', 'width', 'win', 'menu-pick', 'menu-close', 'menu-main', 'menu-rooms', 'room', 'unlock', 'forgot']);
ipcMain.on('words', (e) => { e.returnValue = lang.words(); });

ipcMain.on('ui', (e, m) => {
  if (e.sender !== ui.webContents || (shut() && !WHEN_SHUT.has(m.t))) return;
  const t = tabs.find((x) => x.id === m.id), at = { x: m.x, y: m.y, w: m.w };
  ({
    ready: push, inset: () => { inset = { left: m.left, top: m.top, gap: m.gap, right: m.right }; layout(); }, 'mail-inset': () => { mailAt = { x: m.x, y: m.y, width: m.w, height: m.h }; layout(); },
    'mail-reload': () => mail.reload(), 'mail-width': () => set('mail_width', Math.round(m.value)), raise: () => { raised = m.on; stack(); },
    act: () => act(m.act), go: () => { if (m.new) open(op('resolve', { q: m.text })); else go(m.text); }, page: focusPage, box: () => boxes.answer(m),
    tab: () => activate(m.id), close: () => closeTab(m.id), move: () => moveTab(m.id, m.to), pin: () => t && pin(t), mute: () => t?.mute(!t.muted), width: () => set('side_width', Math.round(m.value)),
    mark: () => { const b = op('marks')[m.i]; if (b) { if (m.new) open(b.url, { background: true }); else go(b.url); } },
    find: () => { const wc = current()?.wc; if (!m.text) return wc?.stopFindInPage('clearSelection'); wc?.findInPage(m.text, { forward: !m.back, findNext: !m.next }); },
    note: () => { const a = m.go ? note?.act : m.other && note?.act2; note = null; push(); if (a) (typeof a === 'function' ? a() : a === 'restart' ? (update.restart(), quit()) : act(a)); },
    win: () => { if (!m.typing) focusPage(); if (m.act === 'min') win.minimize(); else if (m.act === 'max') { if (win.isMaximized()) win.unmaximize(); else win.maximize(); } else win.close(); },
    unlock: () => unlock(String(m.code)), forgot: () => { if (shut()) dropLocked(store.room); },
    auth: () => t?.answer(m.user, m.password),
    'menu-pick': () => hideMenu(m.n),
    'menu-close': () => {
      const { soft } = menu || {}, wc = current()?.wc;
      hideMenu();
      // Et klikk utenfor et forslag skal virke som om forslaget ikke var der.
      const x = Math.round(m.x - inset.left), y = Math.round(m.y - inset.top);
      if (soft && wc && x >= 0 && y >= 0) for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 });
    },
    ext: () => ext.click(m.id, current(), m), 'menu-ext': () => menus.extension(m.id, at), 'menu-extensions': () => menus.extensions(at), store: () => ext.install(m.id, store.room),
    keyed: () => { const x = current(); if (x) passwordMenu(x, at); },
    'menu-main': () => menus.main(at), 'menu-shield': () => { if (current()) menus.shield(current(), at); }, 'menu-tab': () => t && menus.tab(t, at), 'menu-bar': () => menus.bar(at),
    'menu-mark': () => menus.mark(m.i, at), 'menu-marks': () => menus.marks(m, at), 'menu-rooms': () => menus.rooms(at), 'menu-mail': () => menus.mail(at), room: () => goRoom(m.id), newroom: () => openPage('rooms#ny'),
  })[m.t]?.();
});

// ---- oppstart og avslutning ----

const sessionNow = () => {
  const kept = tabs.filter((t) => t.room !== SECRET), at = store.room === SECRET ? lastIn.get(base)?.[0] : active || lastIn.get(store.room)?.[0];
  const small = (icon) => (icon.length < 80e3 ? icon : '');
  return {
  tabs: kept.map((t) => ({ url: t.url, title: t.title, pinned: t.pinned, room: t.room, ...(t.pinned && { home: t.home }), icon: small(t.pinned ? t.homeIcon : t.icon) })), active: Math.max(0, kept.findIndex((t) => t.id === at)), room: store.room === SECRET ? base : store.room,
  leftover: net.room(0).leftover(), leftovers: Object.fromEntries(store.settings.rooms.filter((r) => r.id).map((r) => [r.id, net.room(r.id).leftover()])),
};
};

function saveWindow() {
  if (!win.isMinimized() && !win.isFullScreen()) { const b = win.getNormalBounds(); op('window', { value: [b.x, b.y, b.x + b.width, b.y + b.height, win.isMaximized()] }); }
}

/** En fane som kan lukkes uten at brukeren mister noe eller merker det før den åpnes igjen. */
const idle = (t, wait) => t.id !== active && t.wc && !t.audio && !t.dirty && !t.loading && !t.wc.usesMedia && Date.now() - t.lastActive > wait;

const canRest = (t) => idle(t, -1);

/** Minnet på maskinen. Prøvene bestemmer det selv, så de går likt på alle maskiner. */
const TEST = process.env.NATTUGLE_TEST && !app.isPackaged ? { total: 16384, free: 8192, told: [], toldIn: [], linger: 1500 } : null;
const machine = () => TEST || saver.machine();

function tick() {
  lockUnused();
  store.save(sessionNow());
  const now = machine(), { save, minutes, limit, tight } = saver.limits(store.settings, now), wait = save || tight ? 30e3 : 60e3;
  let asleep = minutes ? tabs.filter((t) => idle(t, minutes * 60e3)) : [];
  // Over grensen, eller når maskinen har lite igjen, tas én om gangen, den som er minst brukt. Neste runde ser hva det hjalp.
  if (!asleep.length && (tight || (limit && memory() > limit))) asleep = tabs.filter((t) => idle(t, wait)).sort((a, b) => a.lastActive - b.lastActive).slice(0, 1);
  for (const t of asleep) t.sleep();
  if (asleep.length) push();
}

/** Legger faner i dvale med en gang, når brukeren ber om det. De som ikke kan sove uten at noe går tapt, blir stående. */
function rest(list) { for (const t of list) if (canRest(t)) t.sleep(); push(); }

/** Fra menyen: alle faner som kan hvile, også i de andre arbeidsområdene. */
function free() {
  const list = tabs.filter(canRest), n = list.length;
  rest(list);
  say(tr('{0} {1} er lagt i dvale. Trykk på en av dem for å åpne den igjen.', n, n === 1 ? tr('fane') : tr('faner')));
}

/** Grensesnittet har en egen adresse og en egen økt som ingen nettside deler. Med file:// ville den ferdige utgaven ikke fått lese det i app.asar. */
const UI = 'nattugle://ui/', UI_FILES = { 'ui.html': 'text/html; charset=utf-8', 'ui.css': 'text/css; charset=utf-8', ...Object.fromEntries(['ui.js', 'menu.js', 'box.js'].map((f) => [f, 'text/javascript; charset=utf-8'])) };
function uiSession() {
  const ses = session.fromPartition('grensesnitt', { cache: false });
  ses.protocol.handle('nattugle', (req) => {
    const file = req.url.startsWith(UI) ? req.url.slice(UI.length) : '';
    return Object.hasOwn(UI_FILES, file) ? new Response(fs.readFileSync(path.join(__dirname, file)), { headers: { 'Content-Type': UI_FILES[file] } }) : new Response('', { status: 404 });
  });
  return ses;
}

function createWindow() {
  const w = store.settings.window, area = w && screen.getDisplayMatching({ x: w[0], y: w[1], width: w[2] - w[0], height: w[3] - w[1] }).workArea;
  // En skjerm kan være koblet fra siden sist.
  const seen = w && w[2] - w[0] > 300 && w[0] < area.x + area.width - 80 && w[2] > area.x + 80 && w[1] >= area.y - 20 && w[1] < area.y + area.height - 80;
  win = new BaseWindow({ ...(seen ? { x: w[0], y: w[1], width: w[2] - w[0], height: w[3] - w[1] } : { width: 1280, height: 860 }), minWidth: 420, minHeight: 320, show: false, title: 'Nattugle', icon: path.join(__dirname, 'nattugle.ico'), titleBarStyle: 'hidden' });
  ui = new WebContentsView({ webPreferences: { session: uiSession(), preload: path.join(__dirname, 'ui-preload.js'), sandbox: true, contextIsolation: true, transparent: true } });
  ui.setBackgroundColor('#00000000');
  win.contentView.addChildView(ui);
  ui.webContents.loadURL(`${UI}ui.html`).catch(log);
  // Uten grensesnittet er vinduet ubrukelig, så det lastes igjen hvis prosessen dør.
  let again = 0;
  ui.webContents.on('render-process-gone', (_, d) => { if (d.reason !== 'clean-exit' && !quitting && again++ < 5) { hideMenu(); ui.webContents.reload(); } });
  ui.webContents.on('will-navigate', (e) => e.preventDefault());
  ui.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  ui.webContents.on('before-input-event', (e, i) => key(e, i, null));
  ui.webContents.on('context-menu', (_, p) => { if (p.isEditable) menus.field(p); });
  if (seen && w[4]) win.maximize();
  win.on('resize', () => { hideMenu(); layout(); if (MAC) push(); });
  win.on('blur', () => { hideMenu(); push(); });
  for (const n of ['maximize', 'unmaximize', 'restore', 'focus']) win.on(n, push);
  for (const n of ['minimize', 'restore']) win.on(n, () => ui.webContents.send('ui', { t: 'cool' }));
  for (const n of ['resized', 'moved', 'maximize', 'unmaximize']) win.on(n, saveWindow);
  win.on('leave-full-screen', () => { if (full) { full = pageFull = false; showActive(); } else push(); });
  win.on('enter-full-screen', push);
  win.on('swipe', (_, to) => act({ left: 'back', right: 'forward' }[to])); // Mac
  win.on('focus', () => { tellStandard(); if (!ui.webContents.isFocused()) focusPage(); });
  win.on('session-end', () => crash.done()); // Windows slås av
  if (MAC) powerMonitor.on('shutdown', () => { store.save(sessionNow()); crash.done(); });
  win.on('app-command', (_, c) => { if (c === 'browser-backward') act('back'); if (c === 'browser-forward') act('forward'); });
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); quit(); } });
}

/** Skjemaet på nettsiden. Det etter # sendes ikke til tjeneren, og siden viser det før brukeren sender noe. */
const reportUrl = (crashed = '') => `https://on200w.github.io/Nattugle-/#problemer?${new URLSearchParams({ ...(crashed && { krasj: crashed }), om: tr('Nattugle {0}, {1} {2} {3}{4}', app.getVersion(), MAC ? 'macOS' : 'Windows', process.getSystemVersion(), process.arch, crash.gpuOff ? tr(', uten skjermkort') : '') })}`;

let closing = false;
async function quit() {
  if (quitting || closing) return;
  closing = net.downloads.lost();
  const go = !closing || await ask(tr('Vil du lukke Nattugle?'), tr('En nedlasting er ikke ferdig, og kan ikke fortsette senere.'), { yes: tr('Lukk'), no: tr('Avbryt'), sign: 'downloads', warn: true, first: true });
  closing = false;
  if (!go) { if (!tabsIn().length) open(pageUrl('start')); return; }
  quitting = true;
  saveWindow();
  const last = sessionNow();
  win.hide();
  mail.stop();
  await net.downloads.close().catch(log);
  if (store.settings.clear_on_exit) { for (const r of store.settings.rooms) await net.room(r.id).clearAll().catch(console.error); for (const id of mail.rooms()) await net.room(id).clearAll().catch(console.error); last.leftover = []; last.leftovers = {}; }
  store.save(last);
  await passwords.done();
  await secret.clear().catch(log);
  for (const id of [...store.settings.rooms.map((r) => r.id), ...mail.rooms()]) await net.room(id).session.cookies.flushStore().catch(() => {});
  crash.done();
  if (!update.finish()) app.exit(0);
}

async function updateFilters() {
  say(tr('Henter nye filterlister …'), null, '', 0);
  const r = await filters.update(true);
  say(r.n ? tr('{0} av {1} filterlister er oppdatert.', r.n, r.of) : tr('Filterlistene kunne ikke oppdateres. De gamle brukes fortsatt.'));
}

async function clearData() {
  const id = store.room, where = store.settings.rooms.length > 1 ? tr(' i arbeidsområdet {0}', roomNow().name) : '';
  if (await ask(tr('Slett nettleserdata?'), tr('Dette sletter historikk, informasjonskapsler og hurtiglager{0}. Du blir logget ut av alle nettsteder{1}. Bokmerkene beholdes.', where, where && tr(' der')) + (mail.service(id) ? ` ${tr('E-postpanelet røres ikke.')}` : ''), { yes: tr('Slett'), no: tr('Avbryt'), sign: 'trash', warn: true })) { await net.room(id).clearAll(); say(tr('Nettleserdataene er slettet.')); }
}

async function savePage(t) {
  const name = (t.title || 'side').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 100);
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), name + '.html'), filters: [{ name: tr('Nettside'), extensions: ['html'] }] });
  if (r.filePath) await t.wc?.savePage(r.filePath, 'HTMLComplete').catch(() => say(tr('Siden kunne ikke lagres.')));
}

/** En fil i Nattugles egen programmappe, som lisensene. Den skal bare åpnes fra menyen, ikke av Windows eller en gammel økt. */
const ownFile = (url) => { try { return url.startsWith('file:') && !path.relative(MAC ? bundle() : path.dirname(process.execPath), fileURLToPath(url)).match(/^\.\.|^[a-z]:/i); } catch { return false; } };
const argUrls = (argv, from) => argv.slice(1).map((x) => (isWeb(x) ? x : /^-|^\.$/.test(x) ? '' : localFile(x, from))).filter((u) => u && !ownFile(u)).slice(0, 10);

const show = () => {
  if (win?.isMinimized()) win.restore();
  win?.show();
  win?.focus();
};

app.on('second-instance', (_, argv, from) => {
  show();
  argUrls(argv, from).forEach((u) => open(u, { room: base })); // aldri i inkognito, der de ville blitt borte
});
app.on('window-all-closed', () => {});
// Mac sender lenker og filer slik, også dem som starter Nattugle.
const sent = [];
for (const n of ['open-url', 'open-file']) app.on(n, (e, x) => {
  e.preventDefault();
  const u = n === 'open-url' ? (isWeb(x) ? x : '') : localFile(x);
  if (!u || ownFile(u)) return;
  if (!started) return void sent.push(u);
  show();
  open(u, { room: base });
});
app.on('activate', () => { if (win && !quitting) show(); }); // klikk på ikonet i Dock
let started = false;
app.on('before-quit', (e) => { if (!quitting && win) { e.preventDefault(); quit(); } });
// Noen nettsteder og rutere ber nettleseren selv om brukernavn og passord.
app.on('login', (e, wc, d, info, done) => {
  const t = tabs.find((x) => x.wc === wc), host = (u) => { try { return new URL(u).hostname; } catch { return ''; } };
  if (!t) return; // da avbryter motoren
  e.preventDefault();
  // Et bilde eller en ramme fra et annet nettsted får ikke be om passord, for det ser ut som om siden spør.
  if (!info.isProxy && !d.isMainFrame && host(d.url) !== host(t.url)) return done();
  t.ask({ host: `${info.host}${[80, 443].includes(info.port) ? '' : `:${info.port}`}`, realm: String(info.realm || '').slice(0, 120), proxy: info.isProxy, whole: d.isMainFrame, plain: !info.isProxy && d.url.startsWith('http:') }, done);
  if (t.id === active) { stack(); push(); ui.webContents.focus(); }
});

// Et nettsted kan be om et sertifikat som viser hvem brukeren er. Uten dette sender motoren det første den finner, uten å spørre.
const shownCerts = new Map(); // arbeidsområde og nettsted → svaret, til Nattugle lukkes
const forgetCerts = (room) => { for (const k of shownCerts.keys()) if (k.startsWith(`${room} `)) shownCerts.delete(k); };
app.on('select-client-certificate', async (e, wc, url, list, done) => {
  e.preventDefault();
  const t = tabOf(wc);
  let host = '';
  try { host = new URL(url.includes('://') ? url : `https://${url}`).host; } catch {}
  if (!t || !host || shut(t.room)) return done();
  const key = `${t.room} ${host}`;
  if (!shownCerts.has(key)) shownCerts.set(key, (async () => {
    for (const c of list.slice(0, 5)) {
      if (await ask(tr('Vise hvem du er?'), `${tr('{0} ber om et sertifikat fra {1}. Da får nettstedet vite navnet som står i det.', host, MAC ? tr('Mac-en') : tr('PC-en'))}\n\n${tr('Velg bare å vise det hvis du skal logge inn der med et sertifikat.')}`, { what: tr('{0} (fra {1})', c.subjectName, c.issuerName), yes: tr('Vis sertifikatet'), no: tr('Ikke vis'), sign: 'key' })) return c.fingerprint;
    }
    return '';
  })());
  const print = await shownCerts.get(key), c = print && list.find((x) => x.fingerprint === print);
  if (c) done(c); else done();
});

app.whenReady().then(async () => {
  const s = store.open(DIR, [path.join(LOCAL, 'Nattugle'), path.join(LOCAL, 'Vern')]);
  filters = require('./filters');
  update = require('./update')({ say });
  passwords = require('./passwords')(path.join(DIR, 'passord.dat'));
  ext = extensions.setup({
    dir: path.join(DIR, 'utvidelser'), win: () => win, rooms: () => store.settings.rooms.map((r) => r.id), session: (id) => net.room(id).session, tabs: (room) => (room === undefined ? tabs : tabsIn(room)),
    // En utvidelse som jobber i et låst område, skal ikke hente det frem.
    current, open: (url, o = {}) => open(url, { ...o, background: o.background || shut(o.room) }), activate: (id) => { if (!shut(tabs.find((t) => t.id === id)?.room)) activate(id); }, close: closeTab, ask, say: (text, ms) => say(text, null, '', ms), changed: push,
  });
  mail = require('./mail')({
    tab: { ...tabUi, key: mailKey, contextMenu: (t, p) => menus.page(t, p, { x: p.x + mailAt.x, y: p.y + mailAt.y, flip: p.x + mailAt.x }), place: (view, on) => { view.setVisible(on); win.contentView.addChildView(view, 0); stack(); layout(); } },
    session: (id) => net.room(id).session, clear: (id) => { forgetCerts(id); return net.room(id).clearAll(); }, room: () => mailRoom(), go: (id) => { if (mailRoom() !== id) goRoom(id); }, hidden: () => shut() || shut(mailRoom()) || full, shut, changed: push, layout: () => { stack(); layout(); },
    front: () => !win.isDestroyed() && win.isFocused(), show, open: (url, room) => open(url, { room, background: store.owner(room) !== mailRoom() }), focusPage, ask,
  }, TEST);
  net = require('./net').setup({
    mail, ownName, visitStore: ext.visitStore, request: ext.request, extensionOrigins: ext.origins,
    tabOf: (id) => tabs.find((t) => t.wc?.id === id) || mail.tabs().find((t) => t.wc?.id === id), tabs: tabsIn, ask, shut, dark, settingsChanged,
    changed: push, downloads: () => { push(); for (const t of tabs) if (t.url.startsWith(pageUrl('downloads'))) t.post({ t: 'downloads', list: net.downloads.list(t.room) }); },
    started: (x) => { if (x.item && x.room === store.room && !shut()) say(tr('Laster ned {0}', x.name), 'downloads', tr('Vis')); },
  });
  menus = require('./menus')({ ext, shut: () => shut(), traffic: showTraffic, menu: showMenu, color: (r) => r.color || op('theme', { dark: dark(), room: r.id }).accent, ui: () => ui.webContents, tabs: () => tabsIn(), current, act, goRoom, openSecret, endSecret, sendToRoom, open, go, close: closeTab, rest, canRest, idle: () => tabs.filter(canRest), free, activate, pin, addFavorite, set, memory, settingsChanged, updateFilters, clearData, savePage, checkUpdate: () => update.check(), report: () => open(reportUrl()), gpuOff: () => crash.gpuOff, useGpu: () => { crash.useGpu(); say(tr('Nattugle bruker skjermkortet fra neste gang den starter.')); }, licenses: () => open(pathToFileURL(app.isPackaged ? path.join(process.resourcesPath, 'lisenser', 'LICENSES.chromium.html') : path.join(path.dirname(process.execPath), 'LICENSES.chromium.html')).href), marks: (name, args) => { op(name, args); push(); } });
  createWindow();
  for (const n of ['lock-screen', 'suspend']) powerMonitor.on(n, lockAll);
  menuLine();
  applyTheme();
  layout();
  win.show();
  nativeTheme.on('updated', () => applyTheme());
  await passwords.start();
  // Filtrene må være på plass før den første nettsiden åpnes.
  if (!(await filters.start())) say(tr('Filtrene kunne ikke lastes. Annonser blokkeres ikke nå.'), null, '', 0);
  else if (store.trouble.length) say(store.trouble.join(' '), null, '', 0);

  const known = new Set(store.settings.rooms.map((r) => r.id)), old = (s.tabs || []).filter((p) => known.has(p.room || 0) && !ownFile(p.url || '') && !(p.url || '').startsWith(pageUrl('nytt')));
  if (known.has(s.room)) store.room = s.room; else store.room = store.settings.rooms[0].id;
  const keep = store.settings.restore ? old : old.filter((p) => p.pinned);
  for (const p of keep) { const t = new Tab(tabUi, p.url, p.title, p.room || 0); t.icon = p.icon || ''; if (p.pinned) t.keep(p.home || p.url); tabs.push(t); }
  for (const id of known) {
    const closedNow = old.filter((p) => (p.room || 0) === id && !keep.includes(p) && isWeb(p.url)).map((p) => new URL(p.url).origin);
    net.room(id).forgetLater([...((id ? s.leftovers?.[id] : s.leftover) || []), ...closedNow]);
  }
  applyTheme();
  await ext.start(store.room).catch(console.error);
  started = true;
  const urls = [...argUrls(process.argv, process.cwd()), ...sent], mine = tabsIn(), was = tabs[keep.indexOf((s.tabs || [])[s.active])];
  // Etter et krasj er det viktigere å si fra om det. Da kommer nyhetene neste gang.
  const updated = crash.told !== app.getVersion() && !crash.crashed && !crash.weak;
  // E-postpanelet vises én gang for alle som oppdaterer, også dem som har slått av nyhetene.
  const fresh = op('news', { from: crash.told }), untold = !store.settings.mail_told;
  const news = updated && store.settings.welcomed && (fresh || untold) ? pageUrl(`nytt?fra=${fresh ? crash.told : app.getVersion()}${untold ? '&epost' : ''}`) : '';
  if (news) op('mail_told');
  if (urls.length) { urls.forEach((u) => open(u)); if (news) open(news, { background: true }); }
  else if (news) {
    // Siden fra sist hviler til nyhetene lukkes, så det ikke lastes to sider på en gang.
    const back = store.settings.restore && mine.length ? (mine.includes(was) ? was : mine[0]) : new Tab(tabUi, home(), '', store.room);
    if (!tabs.includes(back)) tabs.push(back);
    lastIn.set(back.room, [back.id]);
    open(news);
  } else if (!store.settings.welcomed) open(pageUrl('welcome'));
  else if (crash.soon) open(pageUrl('start')); // siden fra sist kan være det som krasjer
  else if (store.settings.restore && mine.length) activate((mine.includes(was) ? was : mine[0]).id);
  else open(home());
  if (updated) crash.tell();
  if (crash.crashed || crash.weak) say(!crash.crashed ? tr('Skjermkortet sviktet sist, så Nattugle bruker det ikke nå.') : crash.gpuOff ? tr('Nattugle krasjet sist, og bruker derfor ikke skjermkortet nå.') : tr('Nattugle krasjet sist. Fanene dine er her fortsatt.'), () => open(reportUrl(crash.text)), tr('Meld fra'), 0);
  net.downloads.restore().then((n) => { if (n && !note) say(n === 1 ? tr('En nedlasting fortsetter der den slapp.') : tr('{0} nedlastinger fortsetter der de slapp.', n), 'downloads', tr('Vis')); }).catch(log);
  setInterval(tick, 10e3);
  setTimeout(() => filters.update(false).catch(console.error), 20e3);
  setInterval(() => filters.update(false).catch(console.error), 3600e3);
  setTimeout(() => ext.update().catch(console.error), 60e3);
  setInterval(() => ext.update().catch(console.error), 12 * 3600e3);
  update.start(crash.soon);
  mail.start();
  // Rett fra diskfilen eller Nedlastinger kan Nattugle verken oppdateres eller bli standardnettleser.
  if (MAC && app.isPackaged && !app.isInApplicationsFolder() && !process.env.NATTUGLE_DATA) ask(tr('Flytte Nattugle til Programmer?'), tr('Der kan den holde seg oppdatert og være standardnettleser. Den starter på nytt etterpå.'), { yes: tr('Flytt'), no: tr('Ikke nå'), sign: 'home' })
    .then((ok) => { if (ok && !app.moveToApplicationsFolder({ conflictHandler: () => true })) say(tr('Nattugle kunne ikke flyttes. Dra den til Programmer selv.')); }).catch(log);
  setTimeout(require('./shortcuts'), 5e3);
}).catch((e) => {
  // Uten dette ble Nattugle stående usynlig, og neste start gjorde ingenting.
  log(e);
  if (tabs.length && win?.isVisible()) return;
  dialog.showErrorBox(tr('Nattugle kunne ikke starte'), tr('{0}\n\nMer står i feil.log i mappen {1}.', e?.message || e, DIR));
  crash.done();
  app.exit(1);
});

if (TEST) globalThis.nattugle = { crash, secret, get mail() { return mail; }, set, machine: TEST, realMachine: saver.machine, get ext() { return ext; }, get passwords() { return passwords; }, settingsChanged, openSecret, endSecret, goRoom, addRoom, removeRoom, lockRoom, lockUnused, used, passwordNote: () => { const t = current(); t.login = { origin: originOf(t.url), user: 'hemmelig-ny', password: 'x', time: Date.now() }; offerPassword(t); }, sendToRoom, pin, tick, room: () => store.room, state: () => ({ win, ui, tabs, active, net }), act, open, go, op, activate, close: closeTab, settings: () => store.settings };
