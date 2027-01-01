'use strict';
// E-postpanelet: én tjeneste, med sin egen innlogging, ved siden av fanen. Siden lever bare mens panelet er åpent.
const { Notification } = require('electron');
const store = require('./store');
const { Tab, isWeb } = require('./tab');
const check = require('./mail-check');
const { tr } = require('./lang');

const SERVICES = {
  gmail: { name: 'Gmail', home: 'https://mail.google.com/mail/u/0/', login: 'https://mail.google.com/mail/u/0/', own: /(^|\.)mail\.google\.com$/ },
  outlook: { name: 'Outlook', home: 'https://outlook.live.com/mail/0/', login: 'https://outlook.live.com/mail/0/?prompt=select_account', own: /^outlook\.(live\.com|office\.com|office365\.com|cloud\.microsoft)$/ },
  icloud: { name: 'iCloud', home: 'https://www.icloud.com/mail/', login: 'https://www.icloud.com/mail/', own: /(^|\.)icloud\.com$/ },
};
/** Det tjenestene selv bruker til innlogging og innhold. Her virker informasjonskapslene på tvers, ellers ikke. */
const FAMILY = /(^|\.)(google\.com|gstatic\.com|googleusercontent\.com|live\.com|live\.net|microsoft\.com|microsoftonline\.com|office\.com|office\.net|office365\.com|cloud\.microsoft|msauth\.net|msftauth\.net|icloud\.com|apple\.com)$/;
const EVERY = 120e3, SLOWEST = 30 * 60e3;
/** Så lenge lever siden etter at panelet er lukket, så et utkast rekker å bli lagret og et nytt trykk går fort. */
const LINGER = 60e3;
/** Så lenge får Outlook på å lage et nytt bevis i bakgrunnen, og så ofte prøves det når det ikke går. */
const RENEW = 45e3;
const hostOf = (u) => { try { return new URL(u).hostname; } catch { return ''; } };

/** `ui`: { tab: det en fane trenger av vinduet, session(), clear(), hidden(): skal panelet være skjult nå, changed(), layout(), show(), front(), open(url), focusPage(), ask(title, text, o) } */
module.exports = (ui, test) => {
  let tab = null, open = false, light = false, focused = false, unread = null, state = 'new', given = null, waiting = null;
  let timer = null, closing = null, wait = EVERY, renewAfter = 0, busy = null, clearing = null, round = 0, note = null;
  const service = () => SERVICES[store.settings.mail];

  const mine = {
    ...ui.tab,
    session: () => ui.session(), changed: ui.changed, icon: async () => {}, visited() {}, navigated() {}, found() {}, authEnd() {}, unasked() {}, fullscreen() {}, leave: async () => true,
    close: () => { open = false; drop(); refresh(); },
    speak: async (_, o) => ({ yes: await ui.ask(o.title, o.text, { yes: o.yes, no: o.no, sign: 'mail' }), mute: false }),
    attach: (t) => { ui.tab.place(t.view, shown()); watch(t.wc); },
    /** Lenker i e-post åpnes i en vanlig fane. Vinduer fra tjenesten selv, som et vedlegg, åpnes i panelet. */
    popup: (url) => {
      if (!isWeb(url)) return;
      if (service()?.own.test(hostOf(url))) tab?.wc?.loadURL(url).catch(() => {}); else ui.open(url);
    },
  };

  const shown = () => open && !!service() && !ui.hidden();

  function watch(wc) {
    wc.on('focus', () => { focused = true; });
    wc.on('blur', () => setImmediate(() => { if (ui.front()) focused = false; }));
    // Uten innlogging sender Microsoft brukeren til en reklameside. Da vises innloggingen i stedet, men ikke om og om igjen hvis
    // også den ender der: sidene deres endrer seg, og da ville panelet lastet i en evig løkke.
    let sent = 0;
    const lost = (url) => {
      if (store.settings.mail !== 'outlook' || hostOf(url) !== 'www.microsoft.com' || light || Date.now() - sent < 30e3) return false;
      sent = Date.now();
      setImmediate(() => { if (!wc.isDestroyed()) wc.loadURL(SERVICES.outlook.login).catch(() => {}); });
      return true;
    };
    wc.on('will-navigate', (e) => { if (e.isMainFrame && lost(e.url)) e.preventDefault(); });
    wc.on('did-navigate', (_, url) => {
      lost(url);
      // Ferdig innlogget: finn antallet med en gang, ikke ved neste runde.
      if (state !== 'ok' && service()?.own.test(hostOf(url))) soon(5e3);
      if (!light || !waiting || service()?.own.test(hostOf(url))) return;
      // Innloggingen er gått ut, hvis den ikke går av seg selv.
      if (/^(login|account)\./.test(hostOf(url))) setTimeout(() => waiting?.(false), 8e3); else waiting(false);
    });
  }

  function wake() {
    clearTimeout(closing);
    const s = service();
    if (light) { light = false; if (tab) { const old = tab; tab = null; old.sleep(false); } waiting?.(false); } // den stille siden mangler bilder
    if (!tab) tab = new Tab(mine, s.home, '', store.MAIL);
    tab.wake();
  }

  /** Lukker siden. Da blir bare antallet igjen. */
  function drop() {
    clearTimeout(closing);
    const old = tab;
    tab = null;
    light = focused = false;
    old?.sleep(false);
    if (old?.view) ui.tab.detach(old.view); // siden lukket seg selv
    ui.changed();
  }

  function refresh() {
    if (tab?.view) tab.view.setVisible(shown());
    ui.layout();
    ui.changed();
  }

  function toggle(on = !open) {
    if (!service()) return false;
    if (clearing) { if (on) { const n = round; clearing.then(() => { if (n === round) toggle(true); }); } return true; } // en ny innlogging må ikke slettes med den gamle
    if (on === open && (!on || tab)) return true;
    open = on;
    if (on) {
      if (ui.hidden()) { open = false; return true; }
      wake();
      refresh();
      tab.wc?.focus();
      note?.close();
    } else {
      const had = focused;
      focused = false;
      refresh();
      if (had) ui.focusPage();
      clearTimeout(closing);
      closing = setTimeout(drop, test?.linger ?? LINGER);
      soon(3e3);
    }
    return true;
  }

  // ---- antall uleste ----

  function soon(ms) { clearTimeout(timer); if (service()) timer = setTimeout(run, ms); }

  /** Åpner Outlook usynlig og uten bilder til den har laget et nytt bevis, og lukker den igjen. */
  async function renew() {
    if (tab || Date.now() < renewAfter) return false;
    renewAfter = Date.now() + SLOWEST;
    light = true;
    tab = new Tab(mine, SERVICES.outlook.home, '', store.MAIL);
    const mineNow = tab;
    tab.muted = true;
    const got = await new Promise((done) => { waiting = done; const t = setTimeout(() => done(false), RENEW); t.unref?.(); tab.wake(); });
    waiting = null;
    const out = !got && tab === mineNow && !SERVICES.outlook.own.test(hostOf(mineNow.wc?.getURL() || ''));
    if (tab === mineNow && light) drop();
    if (got) renewAfter = 0; else if (out) state = 'out';
    return got;
  }

  async function look() {
    const which = store.settings.mail;
    if (which !== 'outlook') return check[which](ui.session());
    let r = await check.outlook(ui.session(), given);
    if (r.state !== 'stale') return r;
    given = null;
    // Mens panelet er åpent, kommer beviset av seg selv. Er brukeren logget ut, hjelper det ikke å prøve igjen.
    if (tab || state === 'out' || !(await renew())) return { state: state === 'out' ? 'out' : 'waiting' };
    r = await check.outlook(ui.session(), given);
    return r.state === 'stale' ? { state: 'error' } : r;
  }

  async function once() {
    const n = round;
    let r;
    try { r = await look(); } catch { r = { state: 'error' }; }
    if (n !== round || !service()) return; // tjenesten ble byttet imens
    if (r.state === 'ok') {
      const more = unread !== null && r.unread > unread;
      ({ unread } = r);
      state = 'ok';
      wait = EVERY;
      if (more && !(shown() && ui.front())) tell();
    } else {
      // Et svar som uteblir, endrer ikke tallet før det har vart en stund.
      if (r.state === 'out') { unread = null; state = state === 'new' ? 'new' : 'out'; } else if (r.state === 'error') { wait = Math.min(wait * 2, SLOWEST); if (state === 'new' || wait === SLOWEST) { unread = null; state = 'error'; } }
    }
    ui.changed();
  }

  const run = () => (busy ??= once().finally(() => { busy = null; soon(wait); }));

  function tell() {
    if (!store.settings.mail_notify) return;
    test?.told.push(unread);
    // Windows lar den som varsler, skrive om snarveien i Start-menyen. En prøve ville pekt den til utviklingsutgaven.
    if ((test && process.platform === 'win32') || !Notification.isSupported()) return;
    note?.close();
    note = new Notification({ title: tr('Ny e-post'), body: unread === 1 ? tr('1 ulest i {0}', service().name) : tr('{0} uleste i {1}', unread, service().name) });
    note.on('click', () => { ui.show(); toggle(true); });
    note.show();
  }

  /** Glemmer alt om kontoen, også det siden har lagret. */
  function forget() {
    round++;
    open = false;
    clearTimeout(timer);
    note?.close();
    waiting?.(false);
    drop();
    unread = given = null; state = 'new'; wait = EVERY; renewAfter = 0;
    refresh();
    const mineNow = clearing = ui.clear().catch(console.error).then(() => { if (clearing === mineNow) clearing = null; });
    return mineNow;
  }

  return {
    SERVICES, toggle, refresh, run, shown,
    get wc() { return tab?.wc || null; }, get tab() { return tab; }, get view() { return tab?.view || null; }, get focused() { return focused && shown(); },
    /** Det grensesnittet viser. Uten valgt tjeneste er det ingenting. */
    state: () => { const s = service(); return s ? { name: s.name, open: shown(), unread, out: state === 'out' || state === 'new', failed: state === 'error', loading: !!tab?.loading, width: store.settings.mail_width } : null; },
    reload: () => { if (tab?.wc) tab.move(() => tab.wc.reload()); else if (open) { wake(); refresh(); } },
    home: () => { const s = service(); if (s) tab?.load(state === 'ok' ? s.home : s.login); },
    start: () => soon(test ? 1e9 : 8e3),
    /** Ny tjeneste. Innloggingen til den forrige slettes, så det alltid bare er én. */
    chosen: (before) => (before === store.settings.mail ? null : forget()),
    logout: forget,
    stop() { clearTimeout(timer); clearTimeout(closing); round++; },

    // Det net.js trenger
    origin: check.origin,
    family: (url) => FAMILY.test(hostOf(url)),
    /** Mens beviset hentes i bakgrunnen, lastes ikke bilder, skrifter eller lyd. */
    skip: (kind) => light && ['image', 'font', 'media'].includes(kind),
    seen: (d) => {
      if (store.settings.mail !== 'outlook') return;
      const p = check.proof(d);
      if (!p) return;
      const first = !given;
      given = p;
      if (state === 'out') state = 'new';
      if (waiting) waiting(true); else if (first) soon(2e3);
    },
  };
};
