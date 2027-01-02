'use strict';
const { tr } = require('./lang');
// Én fane: siden i den og det som skal vises om den.
const path = require('node:path');
const { WebContentsView } = require('electron');
const store = require('./store');

const ORIGIN = 'nattugle://app/';
const internal = (u) => u.startsWith(ORIGIN);
const isWeb = (u) => /^https?:\/\//.test(u);
const originOf = (u) => { try { return new URL(u).origin; } catch { return ''; } };
/** Adressen uten brukernavn og passord. «https://banken.no@svindel.com» skal ikke se ut som banken, og passord skal ikke i historikken. */
const plainUrl = (u) => u.replace(/^(https?:\/\/)[^/?#]*@/i, '$1');
const originExt = (u) => u.split('/').slice(0, 3).join('/');
const pageUrl = (name) => ORIGIN + name;

const NAMES = { settings: 'Innstillinger', welcome: 'Velkommen', rooms: 'Arbeidsområder', bookmarks: 'Bokmerker', passwords: 'Passord', extensions: 'Utvidelser', history: 'Historikk', traffic: 'Blokkert på siden', downloads: 'Nedlastinger' };

const PREFS = {
  preload: path.join(__dirname, 'preload.js'),
  sandbox: true, contextIsolation: true, nodeIntegration: false, nodeIntegrationInSubFrames: true, // preload også i rammer
  webviewTag: false, plugins: true /* PDF-viseren */, autoplayPolicy: 'document-user-activation-required',
};

let nextId = 1, asked = 0;

class Tab {
  /** `ui` er vinduet: { attach, detach, changed, close, open, fullscreen, contextMenu, key, icon, theme } */
  constructor(ui, url, title = '', room = 0) {
    Object.assign(this, {
      ui, room, session: ui.session(room), id: nextId++, url, title, view: null, loading: false, audio: false, muted: false, pinned: false, home: '', homeIcon: '', crashed: false, given: false,
      auth: null, login: null, loginName: null, dirty: false, icon: '', lastActive: Date.now(), history: null, origins: new Set(), upgraded: '', request: 0, touched: 0, redo: null, leaving: 0, spoken: 0, quiet: false,
    });
    this.resetTraffic();
    this.track(url);
  }

  /** Spør kjernen på vegne av fanens arbeidsområde. */
  op(name, args) { return store.op(name, { room: this.room, ...args }); }

  get wc() { return this.view && !this.view.webContents.isDestroyed() ? this.view.webContents : null; }

  get label() {
    if (this.crashed) return tr('{0} (krasjet)', this.title || this.url);
    if (this.title) return this.title;
    return internal(this.url) ? tr(NAMES[this.url.slice(ORIGIN.length).split(/[?#]/)[0]] || 'Ny fane') : this.op('site', { url: this.url }).site || this.url;
  }

  /** En favoritt blir stående med samme adresse og ikon, også når siden i den er lukket. */
  keep(url = this.url, icon = this.icon) { this.pinned = true; this.home = url; this.homeIcon = icon; this.letter = [...this.op('site', { url }).site || '?'][0].toUpperCase(); }

  /** Lukker siden i en favoritt. Neste gang begynner den på adressen sin igjen. */
  goHome() {
    if (this.view && !this.wc) { this.ui.detach(this.view); this.view = null; } // siden lukket seg selv
    this.sleep(false);
    if (this.url === this.home) return;
    this.url = this.home;
    this.title = '';
    this.icon = this.homeIcon;
  }

  setIcon(data) {
    this.icon = data;
    if (this.pinned && originOf(this.url) === originOf(this.home)) this.homeIcon = data;
    this.ui.changed();
  }

  /** Viser spørsmålet om brukernavn og passord. Er det alt ett åpent, får det forrige nei. */
  ask(ask, done) { this.answer(); this.auth = { ask: { ...ask, n: ++asked }, done }; }

  /** Svarer på spørsmålet. Uten passord blir det avbrutt. */
  answer(user, password) {
    const { auth } = this;
    if (!auth) return;
    this.auth = null;
    if (typeof user === 'string') auth.done(user, String(password)); else auth.done();
    this.ui.authEnd();
    if (this.wc) this.wc.focus();
  }

  resetTraffic() { this.blocked = 0; this.hosts = new Map(); this.log = []; }

  count(host, request) {
    // Til listen over alt som er blokkert. Taket holder minnet nede på sider som spør uten stans.
    if (this.ui.geek() && this.log.length < 500) this.log.push({ host, ...request });
    this.blocked++;
    this.hosts.set(host, (this.hosts.get(host) || 0) + 1);
    this.ui.changed();
  }

  /** Husker hvilke nettsteder fanen har vært innom, så de kan glemmes når den lukkes. */
  track(url) { if (isWeb(url)) this.origins.add(originOf(url)); }

  post(m) { this.wc?.send('page', m); }

  load(url) {
    this.crashed = false;
    if (!this.wc) { this.url = url; this.history = null; }
    this.create(false);
    this.move(() => this.wc.loadURL(url).catch(() => {}));
  }

  /** Forlater siden. Stopper siden det for å spørre, og svaret er ja, gjøres det om igjen. */
  move(run) { this.redo = { run, time: Date.now() }; run(); }

  /** Siden vil spørre før den forlates. Det må avgjøres med en gang, så siden blir stående til brukeren har svart. */
  async leave(e, wc) {
    const at = Date.now(), { redo } = this;
    if (at < this.leaving) { this.leaving = 0; return e.preventDefault(); }
    if (!(await this.ui.leave(this)) || this.wc !== wc) return;
    this.leaving = Date.now() + 5000;
    if (redo && at - redo.time < 5000) redo.run();
    else for (const f of wc.mainFrame.framesInSubtree) try { f.send('leave', at); } catch {}
  }

  /** alert og confirm. Siden står stille til `done` er kalt. */
  async dialog({ frame, dialogType: kind, messageText: text }, done) {
    if (this.quiet || kind === 'prompt') return done(false, '');
    const origin = frame?.origin || originOf(this.url), host = /^https?:/.test(origin) ? new URL(origin).host : '';
    const r = await this.ui.speak(this, { kind: 'page', title: host ? tr('{0} sier', host) : tr('Siden sier'), text: String(text).slice(0, 4000), yes: 'OK', no: kind === 'alert' ? '' : tr('Avbryt'), ready: true, mute: this.spoken++ > 0 });
    this.quiet = r.mute;
    done(r.yes, '');
  }

  /** Åpner visningen igjen hvis fanen hviler. */
  wake() {
    if (this.wc) return;
    this.crashed = false;
    this.create(false);
    const h = this.history;
    this.history = null;
    if (h) this.wc.navigationHistory.restore(h).catch(() => {});
    else this.wc.loadURL(this.url).catch(() => {});
  }

  /** Lukker visningen og gir minnet tilbake. Fanen blir stående, med tilbake-historikken i behold. */
  sleep(keepHistory = true) {
    const wc = this.wc;
    if (!wc) return;
    this.answer();
    this.ui.unasked(this);
    const nav = wc.navigationHistory;
    this.history = keepHistory ? { entries: nav.getAllEntries(), index: nav.getActiveIndex() } : null;
    // Siden blir skjult i vinduet til den er helt lukket. Tas den ut før, krasjer motoren hvis siden har fokus.
    const view = this.view;
    view.setVisible(false);
    if (wc.isFocused()) this.ui.unfocus();
    wc.once('destroyed', () => this.ui.detach(view));
    this.view = null;
    this.loading = this.audio = this.dirty = false;
    wc.close();
  }

  /** Nettsider uten egen bakgrunn regner med hvitt, som i andre nettlesere. Bare Nattugles egne sider følger temaet. */
  paint() { this.view?.setBackgroundColor(internal(this.url) || this.failed ? this.ui.theme().bar : '#ffffff'); }

  /** `given` er et vindu en side har åpnet, som må beholde forbindelsen til den. */
  create(given) {
    if (this.wc) return this.wc;
    const view = given ? new WebContentsView({ webContents: given }) : new WebContentsView({ webPreferences: { ...PREFS, session: this.session } });
    this.view = view;
    this.given = !!given;
    this.paint();
    const wc = view.webContents;
    wc.setWebRTCIPHandlingPolicy('default_public_interface_only');
    wc.setAudioMuted(this.muted);
    this.ui.attach(this);

    const changed = () => this.ui.changed();
    const live = (f) => (...a) => { if (this.view === view) f(...a); };
    const on = (name, f) => wc.on(name, live(f));

    on('did-start-loading', () => { this.loading = true; changed(); });
    on('did-stop-loading', () => {
      this.loading = false;
      if (this.login && isWeb(this.url)) setTimeout(live(() => { if (this.login) wc.mainFrame.send('login', { t: 'look', origin: originOf(wc.getURL()) }); }), 600); // gikk innloggingen bra?
      changed();
    });
    on('did-start-navigation', (d) => {
      if (!d.isMainFrame || d.isSameDocument) return;
      this.answer(); // siden spørsmålet gjaldt, er på vei bort
      this.ui.unasked(this, 'leave');
      this.redo = null;
      this.spoken = this.leaving = 0;
      this.quiet = false;
      this.resetTraffic();
      this.dirty = wc.usesMedia = false;
      this.ui.navigated(this);
    });
    // En nettside skal aldri kunne åpne nettleserens egne sider.
    const guard = (d) => { if (internal(d.url) && !internal(wc.getURL())) d.preventDefault(); };
    on('will-navigate', guard);
    on('will-frame-navigate', guard);
    on('will-redirect', guard);

    on('did-navigate', (_, url) => {
      const before = originOf(this.url);
      // På en feilside er det adressen brukeren ville til, som gjelder.
      this.failed = url.startsWith(pageUrl('error?'));
      this.url = this.failed ? decodeURIComponent(url.split('&').slice(1).join('&')) : plainUrl(url);
      this.paint();
      this.title = ''; // den nye tittelen kommer i page-title-updated
      if (originOf(this.url) !== before) this.icon = '';
      if (!this.failed) this.visited();
      changed();
    });
    on('did-navigate-in-page', (_, url, main) => {
      if (!main) return;
      this.url = plainUrl(url);
      this.visited();
      changed();
    });
    on('page-title-updated', (_, title) => {
      this.title = title;
      if (isWeb(this.url) && !this.failed) this.op('retitle', { url: this.url, title });
      changed();
    });
    on('page-favicon-updated', (_, urls) => this.ui.icon(this, urls));
    on('did-fail-load', (_, code, name, url, main) => {
      if (!main || code === -3 || code === -20) return; // avbrutt, eller stoppet av Nattugle selv
      const host = this.op('site', { url }).host;
      if (url.startsWith('https:') && host === this.upgraded) {
        // Ikke noe svar over https: prøv den opprinnelige http-adressen. Aldri for banker og andre kjente merker, eller der brukeren
        // har et lagret passord, for da kan det være noen på nettverket som vil lese med.
        this.upgraded = '';
        if (!this.ui.strict(this, url) && this.op('http_ok', { host })) return this.load(url.replace('https:', 'http:'));
      }
      this.load(`${pageUrl('error')}?${encodeURIComponent(name)}&${encodeURIComponent(url)}`);
    });
    on('audio-state-changed', (e) => { this.audio = e.audible; changed(); });
    on('render-process-gone', (_, d) => {
      if (d.reason === 'clean-exit') return;
      this.sleep();
      this.crashed = true;
      changed();
    });
    on('close', () => this.ui.close(this.id));
    wc.on('destroyed', live(() => this.ui.close(this.id))); // siden lukket seg selv
    on('before-input-event', (e, input) => { this.touched = Date.now(); this.ui.key(e, input, this); });
    on('before-mouse-event', (e, m) => { if (m.type === 'mouseDown' || m.type === 'mouseUp') this.touched = Date.now(); });
    on('enter-html-full-screen', () => this.ui.fullscreen(true, true));
    on('leave-html-full-screen', () => this.ui.fullscreen(false, true));
    on('context-menu', (_, p) => this.ui.contextMenu(this, p));
    on('found-in-page', (_, r) => this.ui.found(r));
    on('zoom-changed', (_, dir) => this.zoom(dir === 'in' ? 1 : -1));
    on('will-prevent-unload', (e) => this.leave(e, wc));
    // Uten dette viser motoren meldinger fra siden i sin egen boks, uten å si hvem de er fra.
    if (wc.listenerCount('-run-dialog')) {
      wc.removeAllListeners('-run-dialog');
      wc.on('-run-dialog', (info, done) => { if (this.view === view) this.dialog(info, done); else done(false, ''); });
      on('-cancel-dialogs', () => this.ui.unasked(this, 'page'));
    }

    wc.setWindowOpenHandler((d) => {
      if (this.ui.popup) { this.ui.popup(d.url); return { action: 'deny' }; } // e-postpanelet har ikke faner
      const wanted = Date.now() - this.touched < 1500;
      const own = d.url.startsWith('chrome-extension://') && originExt(d.url) === originExt(wc.getURL()); // en utvidelse åpner sin egen side
      if (internal(d.url) || (d.url && d.url !== 'about:blank' && !isWeb(d.url) && !own)) return { action: 'deny' };
      if (store.settings.block_popups && !wanted) return { action: 'deny' };
      const background = d.disposition === 'background-tab';
      return {
        action: 'allow',
        overrideBrowserWindowOptions: { webPreferences: { ...PREFS, session: this.session } },
        // Siden som åpnet vinduet, kan skrive i det til den nye siden er kommet. Adressen vises derfor ikke før det.
        createWindow: (o) => this.ui.open('about:blank', { opener: this, background, webContents: o.webContents }),
      };
    });
    return wc;
  }

  visited() {
    if (!isWeb(this.url) || store.isMail(this.room)) return;
    this.track(this.url);
    this.ui.visited(this);
    this.op('visit', { url: this.url, title: '', time: Math.floor(Date.now() / 1000) });
  }

  zoom(step) {
    const wc = this.wc;
    if (wc) wc.setZoomLevel(step === 0 ? 0 : Math.max(-5, Math.min(6, wc.getZoomLevel() + step * 0.5)));
  }

  mute(on) { this.muted = on; this.wc?.setAudioMuted(on); this.ui.changed(); }
}

module.exports = { Tab, ORIGIN, internal, isWeb, originOf, pageUrl, plainUrl };
