'use strict';
// Vinduet, fanene og handlingene. Vernet ligger i net.js, og alt som ikke er avhengig av Electron i src/ (Rust).
const fs = require('node:fs');
const path = require('node:path');
const { app, BaseWindow, WebContentsView, dialog, ipcMain, nativeTheme, protocol, screen, session, Menu } = require('electron');
const store = require('./store');
const { Tab, internal, isWeb, pageUrl } = require('./tab');

const { op } = store;
const TRIAL = app.getName() !== 'Nattugle'; // prøveversjon ved siden av den installerte Nattugle
const LOCAL = process.env.LOCALAPPDATA || app.getPath('appData');
const DIR = process.env.NATTUGLE_DATA || path.join(LOCAL, TRIAL ? 'Nattugle Chromium' : 'Nattugle');
fs.mkdirSync(DIR, { recursive: true });
app.setPath('userData', path.join(DIR, 'profil'));
app.setAppUserModelId(TRIAL ? 'no.nattugle.chromium' : 'no.nattugle');

// Hver tom reserveprosess koster rundt 50 MB. Ingenting skal sendes til Google eller andre fra motoren selv.
app.commandLine.appendSwitch('disable-features', 'SpareRendererForSitePerProcess,MediaRouter,OptimizationHints,Translate');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-domain-reliability');
app.commandLine.appendSwitch('no-pings');
protocol.registerSchemesAsPrivileged([
  { scheme: 'nattugle', privileges: { standard: true, secure: true } }, // nettleserens egne sider
  { scheme: 'nattugle-erstatning', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, bypassCSP: true } }, // ufarlige erstatninger for blokkerte skript
]);
// Samme navn som andre Chromium-nettlesere, både for nettsteder som avviser ukjente og for ikke å skille seg ut.
app.userAgentFallback = app.userAgentFallback.replace(/ (Electron|nattugle[^/ ]*)\/\S+/gi, '').replace(/Chrome\/(\d+)[\d.]+/, 'Chrome/$1.0.0.0');
Menu.setApplicationMenu(null);
// Ordbøkene følger med. Uten dem i profilen ville motoren hentet dem fra Google.
{
  const from = [path.join(__dirname, 'ordbok'), path.join(__dirname, '../assets/ordbok')].find((d) => fs.existsSync(d)), to = path.join(DIR, 'profil', 'Dictionaries');
  fs.mkdirSync(to, { recursive: true });
  for (const f of fs.readdirSync(from)) if (f.endsWith('.bdic') && !fs.existsSync(path.join(to, f))) fs.writeFileSync(path.join(to, f), fs.readFileSync(path.join(from, f)));
  app.on('session-created', (s) => s.setSpellCheckerDictionaryDownloadURL('https://ordbok.invalid/'));
}

// Feil skrives til feil.log i datamappen, og nettleseren fortsetter.
for (const e of ['uncaughtException', 'unhandledRejection']) process.on(e, (x) => {
  const text = `${new Date().toISOString()} ${x?.stack || x}\n`;
  console.error(text);
  try { fs.appendFileSync(path.join(DIR, 'feil.log'), text); } catch {}
});

if (!app.requestSingleInstanceLock()) app.exit(0);

let win, ui, net, menus, filters, update;
let tabs = [], active = 0, prev = 0;
const closed = [];
let inset = { left: 0, top: 84 }, raised = false, full = false, pageFull = false, recording = false, picking = 0, quitting = false, pushing = false, leftover = [];
let note = null;

const current = () => tabs.find((t) => t.id === active);
const dark = () => nativeTheme.shouldUseDarkColors;
const theme = () => op('theme', { dark: dark() });
const memory = () => Math.round(app.getAppMetrics().reduce((n, p) => n + (p.memory.privateBytes ?? p.memory.workingSetSize), 0) / 1024);

/** Et spørsmål der det trygge svaret er forvalgt. */
async function ask(title, text, { yes = 'Ja', no = 'Nei' } = {}) {
  const r = await dialog.showMessageBox(win, { type: 'warning', title: 'Nattugle', message: title, detail: text, buttons: [yes, no], defaultId: 1, cancelId: 1, noLink: true });
  return r.response === 0;
}

// ---- det som vises ----

function shownUrl(t) {
  if (!t || internal(t.url)) return '';
  return store.settings.full_url ? t.url : t.url.replace(/^https?:\/\/(www\.)?/, '').replace(/^([^/?#]+)\/$/, '$1');
}

/** Sender alt grensesnittet viser, samlet én gang per runde. */
function push() {
  if (pushing) return;
  pushing = true;
  setImmediate(() => {
    pushing = false;
    if (!ui || ui.webContents.isDestroyed()) return;
    const s = store.settings, t = current(), site = t && isWeb(t.url) ? op('site', { url: t.url }) : null, nav = t?.wc?.navigationHistory;
    ui.webContents.send('ui', {
      t: 'state', css: theme().css, full, active, note,
      tabs: tabs.map((x) => ({ id: x.id, label: x.label, icon: x.icon, loading: x.loading, audio: x.audio, muted: x.muted, pinned: x.pinned, own: internal(x.url) })),
      url: shownUrl(t), whole: t && !internal(t.url) ? t.url : '', web: !!site, plain: !!t?.url.startsWith('http://'), marked: !!site?.marked, off: !!site?.off, blocked: t?.blocked || 0, loading: !!t?.loading,
      back: !!nav?.canGoBack(), forward: !!nav?.canGoForward(), downloads: net.downloads.active(),
      marks: s.marks_bar === 'always' || (s.marks_bar === 'start' && t?.url.startsWith(pageUrl('start'))) ? op('marks').map((b) => b.title || op('site', { url: b.url }).site) : null,
      set: { density: s.density, side: s.side_tabs, side_width: s.side_width, tab_width: s.tab_width, toolbar: s.toolbar }, names: Object.fromEntries(op('buttons')), keys: op('keys'),
    });
  });
}

/** Sender innstillinger og farger til åpne egne sider. */
function tellPages() {
  for (const t of tabs) if (internal(t.url)) t.post({ t: 'theme', css: theme().css });
  for (const t of tabs) if (t.url.startsWith(pageUrl('settings'))) t.post({ t: 'state', settings: store.settings });
}

function layout() {
  if (!win || win.isDestroyed()) return;
  const [width, height] = win.getContentSize();
  ui.setBounds({ x: 0, y: 0, width, height });
  const v = current()?.view;
  if (v) v.setBounds(full ? { x: 0, y: 0, width, height } : { x: inset.left, y: inset.top, width: Math.max(0, width - inset.left), height: Math.max(0, height - inset.top) });
}

/** Legger grensesnittet øverst når forslagslisten skal ligge over siden, ellers siden øverst. */
function stack() {
  if (raised && !full) win.contentView.addChildView(ui);
  else if (current()?.view) win.contentView.addChildView(current().view);
}

function showActive() {
  for (const t of tabs) if (t.view) t.view.setVisible(t.id === active);
  stack();
  layout();
  push();
}

function applyTheme() {
  const s = store.settings;
  nativeTheme.themeSource = s.mode === 'light' || s.mode === 'dark' ? s.mode : 'system';
  const t = theme();
  win.setBackgroundColor(t.bar);
  try { win.setTitleBarOverlay({ color: s.side_tabs ? t.bar : t.strip, symbolColor: t.text, height: [34, 40, 46][s.density] }); } catch {}
  for (const x of tabs) x.view?.setBackgroundColor(t.bar);
  tellPages();
  push();
}

/** Etter at noe i innstillingene er endret et annet sted enn på innstillingssiden. */
function settingsChanged() { net.settingsChanged(); applyTheme(); }

function set(key, value) {
  if (!op('set', { key, value })) return tellPages();
  settingsChanged();
  if (key === 'lists_off' || key === 'my_filters') refilter();
}

async function refilter() {
  const ok = await filters.rebuild();
  for (const t of tabs) if (t.url.startsWith(pageUrl('settings'))) t.post({ t: 'filters', ok });
}

/** En kort beskjed over siden. */
let noteTimer;
function say(text, act = null, label = '', ms = 6000) {
  note = { text, act, label };
  clearTimeout(noteTimer);
  if (ms) noteTimer = setTimeout(() => { note = null; push(); }, ms);
  push();
}

// ---- faner ----

const tabUi = {
  theme, changed: push, close: (id) => closeTab(id), open: (url, o) => open(url, o), fullscreen: (on, page) => fullscreen(on, page), key: (e, i, t) => key(e, i, t),
  attach: (t) => { t.view.setVisible(t.id === active); win.contentView.addChildView(t.view, 0); if (t.id === active) showActive(); },
  detach: (t) => { if (!win.isDestroyed()) win.contentView.removeChildView(t.view); },
  navigated: (t) => { if (t.id === active) recording = false; },
  visited: (url) => net.visited(url),
  contextMenu: (t, p) => menus.page(t, p),
  found: (r) => ui.webContents.send('ui', { t: 'found', at: r.activeMatchOrdinal, of: r.matches }),
  leave: () => dialog.showMessageBoxSync(win, { type: 'question', title: 'Nattugle', message: 'Vil du forlate siden?', detail: 'Det du har skrevet, er kanskje ikke lagret.', buttons: ['Forlat siden', 'Bli'], defaultId: 1, cancelId: 1, noLink: true }) === 0,
  async icon(t, urls) {
    const page = t.url;
    for (const u of urls.slice(0, 3)) {
      try {
        if (!/^(https?|data):/.test(u)) continue;
        const r = await session.defaultSession.fetch(u, { credentials: 'omit', signal: AbortSignal.timeout(8000) });
        const type = r.headers.get('content-type')?.split(';')[0] || 'image/x-icon', b = Buffer.from(await r.arrayBuffer());
        if (!r.ok || !b.length || b.length > 200e3 || !type.startsWith('image/')) continue;
        if (t.url === page || new URL(t.url).origin === new URL(page).origin) { t.icon = `data:${type};base64,${b.toString('base64')}`; push(); }
        return;
      } catch {}
    }
  },
};

const home = () => (store.settings.home ? op('resolve', { q: store.settings.home }) : pageUrl('start'));

/** Åpner en ny fane. Med `webContents` har en side åpnet vinduet selv, og motoren laster adressen. */
function open(url, { opener = null, background = false, webContents = null, pinned = false, title = '' } = {}) {
  const t = new Tab(tabUi, url, title);
  t.pinned = pinned;
  const at = opener ? tabs.indexOf(opener) + 1 : tabs.length;
  tabs.splice(Math.max(at, tabs.filter((x) => x.pinned).length), 0, t);
  if (webContents) t.create(webContents);
  if (background) { if (!webContents) t.load(url); push(); } else activate(t.id);
  return t.wc;
}

function activate(id) {
  const t = tabs.find((x) => x.id === id);
  if (!t) return;
  const old = current();
  if (old && old !== t) { old.lastActive = Date.now(); prev = old.id; old.wc?.stopFindInPage('clearSelection'); }
  active = id;
  recording = false;
  t.lastActive = Date.now();
  t.wake();
  showActive();
  ui.webContents.send('ui', { t: 'switched' });
  if (t.url.startsWith(pageUrl('start'))) focusField(); else t.wc?.focus();
}

function closeTab(id) {
  if (quitting) return; // vinduet rives ned, og fanene med det
  const i = tabs.findIndex((t) => t.id === id);
  if (i < 0) return;
  const [t] = tabs.splice(i, 1);
  if (isWeb(t.url)) { closed.push({ url: t.url, title: t.title }); if (closed.length > 25) closed.shift(); }
  t.sleep(false);
  net.forgetLater([...t.origins]);
  if (!tabs.length) return win.close();
  if (active === id) activate((tabs.find((x) => x.id === prev) || tabs[Math.min(i, tabs.length - 1)]).id);
  push();
}

function step(d) {
  const i = tabs.findIndex((t) => t.id === active);
  activate(tabs[(i + d + tabs.length) % tabs.length].id);
}

function pin(t) {
  t.pinned = !t.pinned;
  tabs = [...tabs.filter((x) => x.pinned), ...tabs.filter((x) => !x.pinned)];
  push();
}

function moveTab(id, to) {
  const i = tabs.findIndex((t) => t.id === id);
  if (i < 0) return;
  const [t] = tabs.splice(i, 1), pins = tabs.filter((x) => x.pinned).length;
  tabs.splice(t.pinned ? Math.min(to, pins) : Math.max(to, pins), 0, t);
  push();
}

/** Går til en egen side, i en fane som alt viser den hvis det finnes en. */
function openPage(name) {
  const url = pageUrl(name), there = tabs.find((t) => t.url.split('#')[0] === url), t = current();
  if (there) return activate(there.id);
  if (t?.url.startsWith(pageUrl('start'))) { ui.webContents.send('ui', { t: 'left' }); t.load(url); t.wc.focus(); } else open(url, { opener: t });
}

function go(text) {
  const url = op('resolve', { q: text }), t = current();
  ui.webContents.send('ui', { t: 'left' });
  if (t) { t.load(url); t.wc.focus(); } else open(url);
  push();
}

const focusField = () => { if (full) return; ui.webContents.focus(); push(); setImmediate(() => ui.webContents.send('ui', { t: 'field' })); }; // etter `push`, så feltet kjenner den nye fanen

function fullscreen(on, page = false) {
  if (page) pageFull = on;
  full = on;
  win.setFullScreen(on);
  showActive();
}

function reload(hard) {
  const t = current();
  if (!t?.wc) return t?.wake();
  if (t.loading) t.wc.stop();
  else if (t.failed) t.load(t.url);
  else if (hard) t.wc.reloadIgnoringCache();
  else t.wc.reload();
}

function act(id) {
  const t = current(), wc = t?.wc, s = store.settings;
  const actions = {
    newtab: () => open(s.newtab_home ? home() : pageUrl('start')), close: () => closeTab(active), reopen: () => { const p = closed.pop(); if (p) open(p.url); },
    next: () => step(1), prev: () => step(-1), pin: () => t && pin(t), mute: () => t?.mute(!t.muted), address: focusField,
    back: () => wc?.navigationHistory.goBack(), forward: () => wc?.navigationHistory.goForward(), reload: () => reload(false), hardreload: () => reload(true), home: () => t?.load(home()),
    bookmark: () => { if (t && isWeb(t.url)) { op('mark', { url: t.url, title: t.title }); push(); } },
    marksbar: () => set('marks_bar', s.marks_bar === 'always' ? 'never' : 'always'), sidetabs: () => set('side_tabs', !s.side_tabs),
    history: () => openPage('history'), downloads: () => openPage('downloads'), settings: () => openPage('settings'),
    hide: () => { if (wc && isWeb(t.url)) { picking = t.id; wc.focus(); t.post({ t: 'picker', code: op('picker') }); } },
    shield: () => { if (t && isWeb(t.url)) { op('flip', { list: 'allow', url: t.url }); settingsChanged(); wc?.reload(); } },
    fullscreen: () => fullscreen(!full), find: () => { if (!full) { ui.webContents.focus(); ui.webContents.send('ui', { t: 'find' }); } }, print: () => wc?.print({}, () => {}),
    devtools: () => wc?.toggleDevTools(), zoomin: () => t?.zoom(1), zoomout: () => t?.zoom(-1), zoom0: () => t?.zoom(0),
  };
  actions[id]?.();
}

// ---- tastatur ----

const KEYS = { ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', Space: 'Space', Tab: 'Tab', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Comma: ',', Period: '.' };
const FIXED = { 'Ctrl+F': 'find', 'Ctrl+P': 'print', 'Ctrl+Shift+R': 'hardreload', 'Ctrl+F5': 'hardreload', F12: 'devtools', 'Ctrl+Shift+I': 'devtools' };

function combo(i) {
  const k = /^[a-z]$/i.test(i.key) ? i.key.toUpperCase() : /^Digit\d$/.test(i.code) ? i.code[5] : /^F\d+$/.test(i.key) ? i.key : KEYS[i.code];
  return k ? `${i.control ? 'Ctrl+' : ''}${i.alt ? 'Alt+' : ''}${i.shift ? 'Shift+' : ''}${k}` : '';
}

function key(e, i, t) {
  if (i.type !== 'keyDown') return;
  if (i.control && !i.alt && ['+', '=', '-', '0', 'Add', 'Subtract'].includes(i.key)) { e.preventDefault(); return act({ '-': 'zoomout', Subtract: 'zoomout', 0: 'zoom0' }[i.key] || 'zoomin'); }
  const c = combo(i);
  if (!c) { if (i.key === 'Escape' && full && !pageFull) { e.preventDefault(); fullscreen(false); } return; }
  if (recording && t?.id === active) { e.preventDefault(); return t.post({ t: 'key', key: c }); }
  const id = op('action', { combo: c }) || FIXED[c];
  if (id) { e.preventDefault(); return act(id); }
  const n = /^Ctrl\+([1-9])$/.exec(c)?.[1];
  if (n) { e.preventDefault(); const x = n === '9' ? tabs.at(-1) : tabs[n - 1]; if (x) activate(x.id); }
}

// ---- meldinger fra sidene og grensesnittet ----

ipcMain.on('script', (e, url) => {
  let code = '';
  // Rammen har ikke fått den nye adressen ennå, så den kommer fra preload.js, som siden ikke når.
  try { code = op('script', { url, top: e.senderFrame?.parent ? e.senderFrame.top.url : url }) || ''; } catch (x) { console.error(x); }
  e.returnValue = code; // sendes med en gang, så den kan bare settes én gang
});

ipcMain.on('page', (e, m) => {
  const f = e.senderFrame, t = tabs.find((x) => x.wc === e.sender);
  if (!t || !f || f.parent || !m) return; // bare hovedrammen får snakke med nettleseren
  const url = f.url;
  if (isWeb(url)) {
    if (m.t === 'css') { const css = op('css', { url, classes: m.classes, ids: m.ids }); if (css) t.post({ t: 'css', css }); }
    if (m.t === 'dirty') t.dirty = true;
    if (m.t === 'login') op('remember', { list: 'logins', site: op('site', { url }).root });
    if (m.t === 'pick') {
      const mine = picking === t.id;
      picking = 0;
      if (mine && op('rule', { url, sel: String(m.sel || '') })) { tellPages(); refilter(); }
    }
    if (m.t === 'unpick' && op('unrule', { url })) { tellPages(); refilter(); }
    return;
  }
  if (!internal(url)) return;
  if (url.startsWith(pageUrl('settings'))) {
    if (m.t === 'set') set(String(m.key), m.value);
    if (m.t === 'reset') { op('reset'); settingsChanged(); refilter(); }
    if (m.t === 'record') recording = !!m.on;
    if (m.t === 'image') {
      const b = /^data:image\/jpeg;base64,([\w+/=]+)$/.exec(m.data)?.[1];
      if (b) { fs.writeFileSync(store.file('background.jpg'), Buffer.from(b, 'base64')); set('start_image', true); }
    }
  }
  if (m.t === 'go') go(String(m.q || ''));
  if (m.t === 'home') t.load(pageUrl('start'));
  if (m.t === 'proceed') t.load(op('proceed', { page: url }));
  if (m.t === 'retry') t.load(t.url);
  if (m.t === 'clear-history') { op('clear_history'); t.load(pageUrl('history')); }
  if (url.startsWith(pageUrl('downloads'))) {
    if (m.t === 'downloads') t.post({ t: 'downloads', list: net.downloads.list() });
    if (m.t === 'download') net.downloads.act(m.id, m.act);
  }
});

ipcMain.handle('suggest', (e, typed, complete) => (e.sender === ui.webContents ? op('suggest', { typed, complete }) : null));
ipcMain.on('ui', (e, m) => {
  if (e.sender !== ui.webContents) return;
  const t = tabs.find((x) => x.id === m.id), at = { x: m.x, y: m.y };
  ({
    ready: push, inset: () => { inset = { left: m.left, top: m.top }; layout(); }, raise: () => { raised = m.on; stack(); },
    act: () => act(m.act), go: () => { if (m.new) open(op('resolve', { q: m.text })); else go(m.text); }, page: () => current()?.wc?.focus(),
    tab: () => activate(m.id), close: () => closeTab(m.id), move: () => moveTab(m.id, m.to), mute: () => t?.mute(!t.muted), width: () => set('side_width', Math.round(m.value)),
    mark: () => { const b = op('marks')[m.i]; if (b) { if (m.new) open(b.url, { background: true }); else go(b.url); } },
    find: () => { const wc = current()?.wc; if (!m.text) return wc?.stopFindInPage('clearSelection'); wc?.findInPage(m.text, { forward: !m.back, findNext: !m.next }); },
    note: () => { const a = note?.act; note = null; push(); if (m.go && a) (a === 'restart' ? (update.restart(), quit()) : act(a)); },
    'menu-main': () => menus.main(at), 'menu-shield': () => { if (current()) menus.shield(current(), at); }, 'menu-tab': () => t && menus.tab(t, at), 'menu-bar': () => menus.bar(at),
    'menu-mark': () => menus.mark(m.i, at), 'menu-marks': () => menus.marks(m.from || 0, at),
  })[m.t]?.();
});

// ---- oppstart og avslutning ----

const sessionNow = () => ({ tabs: tabs.map((t) => ({ url: t.url, title: t.title, pinned: t.pinned })), active: Math.max(0, tabs.findIndex((t) => t.id === active)), leftover: net.leftover() });

function saveWindow() {
  if (!win.isMinimized() && !win.isFullScreen()) { const b = win.getNormalBounds(); op('window', { value: [b.x, b.y, b.x + b.width, b.y + b.height, win.isMaximized()] }); }
}

function tick() {
  store.save(sessionNow());
  const minutes = store.settings.sleep_minutes, wait = minutes * 60e3;
  if (minutes) for (const t of tabs) if (t.id !== active && t.wc && !t.audio && !t.dirty && !t.loading && Date.now() - t.lastActive > wait) { t.sleep(); push(); }
}

function createWindow() {
  const w = store.settings.window, area = w && screen.getDisplayMatching({ x: w[0], y: w[1], width: w[2] - w[0], height: w[3] - w[1] }).workArea;
  // En skjerm kan være koblet fra siden sist.
  const seen = w && w[2] - w[0] > 300 && w[0] < area.x + area.width - 80 && w[2] > area.x + 80 && w[1] >= area.y - 20 && w[1] < area.y + area.height - 80;
  win = new BaseWindow({ ...(seen ? { x: w[0], y: w[1], width: w[2] - w[0], height: w[3] - w[1] } : { width: 1280, height: 860 }), minWidth: 420, minHeight: 320, show: false, title: 'Nattugle', icon: path.join(__dirname, 'nattugle.ico'), titleBarStyle: 'hidden', titleBarOverlay: { height: 40 } });
  ui = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'ui-preload.js'), sandbox: true, contextIsolation: true, transparent: true } });
  ui.setBackgroundColor('#00000000');
  win.contentView.addChildView(ui);
  ui.webContents.loadFile(path.join(__dirname, 'ui.html'));
  ui.webContents.on('will-navigate', (e) => e.preventDefault());
  ui.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  ui.webContents.on('before-input-event', (e, i) => key(e, i, null));
  ui.webContents.on('context-menu', (_, p) => { if (p.isEditable) menus.field(p); });
  if (seen && w[4]) win.maximize();
  win.on('resize', layout);
  for (const n of ['resized', 'moved', 'maximize', 'unmaximize']) win.on(n, saveWindow);
  win.on('leave-full-screen', () => { if (full) { full = pageFull = false; showActive(); } });
  win.on('focus', () => { if (!ui.webContents.isFocused()) current()?.wc?.focus(); });
  win.on('app-command', (_, c) => { if (c === 'browser-backward') act('back'); if (c === 'browser-forward') act('forward'); });
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); quit(); } });
}

async function quit() {
  if (quitting) return;
  if (net.downloads.active() && !(await ask('Vil du lukke Nattugle?', 'En nedlasting er ikke ferdig, og vil bli avbrutt.', { yes: 'Lukk', no: 'Avbryt' }))) { if (!tabs.length) open(pageUrl('start')); return; }
  quitting = true;
  saveWindow();
  const last = sessionNow();
  win.hide();
  if (store.settings.clear_on_exit) { await net.clearAll().catch(console.error); last.leftover = []; }
  store.save(last);
  await session.defaultSession.cookies.flushStore().catch(() => {});
  if (!update.finish()) app.exit(0);
}

async function updateFilters() {
  say('Henter nye filterlister …', null, '', 0);
  const r = await filters.update(true);
  say(r.n ? `${r.n} av ${r.of} filterlister er oppdatert.` : 'Filterlistene kunne ikke oppdateres. De gamle brukes fortsatt.');
}

async function clearData() {
  if (await ask('Slett nettleserdata?', 'Dette sletter historikk, informasjonskapsler og hurtiglager. Du blir logget ut av alle nettsteder. Bokmerkene beholdes.', { yes: 'Slett', no: 'Avbryt' })) { await net.clearAll(); say('Nettleserdataene er slettet.'); }
}

async function savePage(t) {
  const name = (t.title || 'side').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 100);
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), name + '.html'), filters: [{ name: 'Nettside', extensions: ['html'] }] });
  if (r.filePath) await t.wc?.savePage(r.filePath, 'HTMLComplete').catch(() => say('Siden kunne ikke lagres.'));
}

const argUrls = (argv) => argv.slice(1).filter((x) => isWeb(x)).slice(0, 10);

app.on('second-instance', (_, argv) => {
  if (win?.isMinimized()) win.restore();
  win?.show();
  win?.focus();
  argUrls(argv).forEach((u) => open(u));
});
app.on('window-all-closed', () => {});
app.on('before-quit', (e) => { if (!quitting && win) { e.preventDefault(); quit(); } });
// Innlogging som nettstedet ber nettleseren selv om, støttes ikke ennå. Da vises nettstedets egen feilside.

app.whenReady().then(async () => {
  const s = store.open(DIR, [path.join(LOCAL, 'Nattugle'), path.join(LOCAL, 'Vern')]);
  filters = require('./filters');
  update = require('./update')({ say });
  net = require('./net').setup({
    tabOf: (id) => tabs.find((t) => t.wc?.id === id), tabs: () => tabs, ask, dark, settingsChanged,
    changed: push, downloads: () => { push(); for (const t of tabs) if (t.url.startsWith(pageUrl('downloads'))) t.post({ t: 'downloads', list: net.downloads.list() }); },
    started: (x) => { if (x.item) say(`Laster ned ${x.name}`, 'downloads', 'Vis'); },
  });
  menus = require('./menus')({ win: () => win, ui: () => ui.webContents, tabs: () => tabs, current, act, open, go, close: closeTab, activate, pin, set, memory, settingsChanged, updateFilters, clearData, savePage, marks: (name, args) => { op(name, args); push(); } });
  session.defaultSession.setSpellCheckerLanguages(['nb-NO', 'en-US']);
  createWindow();
  applyTheme();
  layout();
  win.show();
  nativeTheme.on('updated', () => applyTheme());
  // Filtrene må være på plass før den første nettsiden åpnes.
  if (!(await filters.start())) say('Filtrene kunne ikke lastes. Annonser blokkeres ikke nå.', null, '', 0);

  const old = s.tabs || [];
  const keep = store.settings.restore ? old : old.filter((p) => p.pinned);
  for (const p of keep) { const t = new Tab(tabUi, p.url, p.title); t.pinned = !!p.pinned; tabs.push(t); }
  net.forgetLater([...(s.leftover || []), ...old.filter((p) => !keep.includes(p) && isWeb(p.url)).map((p) => new URL(p.url).origin)]);
  const urls = argUrls(process.argv);
  if (urls.length) urls.forEach((u) => open(u));
  else if (store.settings.restore && tabs.length) activate((tabs[s.active] || tabs[0]).id);
  else open(home());
  setInterval(tick, 10e3);
  setTimeout(() => filters.update(false).catch(console.error), 20e3);
  setInterval(() => filters.update(false).catch(console.error), 3600e3);
  update.start();
});

if (process.env.NATTUGLE_TEST && !app.isPackaged) globalThis.nattugle = { state: () => ({ win, ui, tabs, active, net }), act, open, go, op, activate, close: closeTab, settings: () => store.settings };
