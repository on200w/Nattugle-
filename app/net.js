'use strict';
const { tr } = require('./lang');
// Alt som skjer med trafikken: blokkering, informasjonskapsler, tillatelser, nedlastinger og glemming.
const fs = require('node:fs');
const path = require('node:path');
const { app, session, shell, systemPreferences } = require('electron');
const store = require('./store');
const { originOf, isWeb, pageUrl } = require('./tab');
const { MAC, PC, quarantine } = require('./mac');
const { Download } = require('./split');

const KINDS = { subFrame: 'subdocument', stylesheet: 'stylesheet', script: 'script', image: 'image', font: 'font', object: 'object', xhr: 'xmlhttprequest', ping: 'ping', cspReport: 'csp_report', media: 'media', webSocket: 'websocket' };
const URLS = { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] };
const STORE = 'https://chromewebstore.google.com';
const OWN_IMAGE = /^nattugle:\/\/app\/(nytt\/[a-z-]+|logo\/[a-p]{32}|background)$/;
const imageKey = crypto.randomUUID();
const hostOf = (u) => { try { return new URL(u).hostname; } catch { return ''; } };

/** `ui`: { tabOf(webContentsId), tabs(room), ask(title, text, opts), shut(room), mail, changed(), downloads(), started(x), settingsChanged(), dark() } */
function setup(ui) {
  /** Motoren følger ikke omdirigeringer til data-adresser, så erstatningene får egne, tilfeldige adresser. */
  const standIns = new Map();
  const standIn = (data) => {
    if (!standIns.has(data)) standIns.set(data, `nattugle-erstatning://${crypto.randomUUID()}/`);
    return standIns.get(data);
  };

  // ---- nedlastinger, felles liste ----

  const list = [];
  let nextId = 1;
  const free = (folder, name) => {
    const { name: base, ext } = path.parse(name);
    for (let i = 0; ; i++) {
      const f = path.join(folder, i ? `${base} (${i})${ext}` : name);
      if (!fs.existsSync(f) && !list.some((x) => x.file === f && x.item)) return f;
    }
  };
  // Vis navnet uten tegn som kan snu leseretningen, og uten tegn Windows ikke tillater.
  const clean = (n) => n.replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/[<>:"/\\|?*]/g, '_').replace(/[. ]+$/, '') || 'nedlasting';

  // Store nedlastinger fortsetter etter at Nattugle har vært lukket. Fra inkognito huskes ingenting, og heller ikke når alt skal slettes ved lukking.
  const FILE = 'nedlastinger.json', wanted = () => store.settings.split_downloads;
  const keeps = (x) => !x.waiting && !x.secret && !store.settings.clear_on_exit;
  const entry = (x, d) => d && { room: x.room, name: x.name, from: x.from, file: x.file, ...d };
  let saver = null, saving = Promise.resolve(), closing = false, last = '';
  const write = (all) => {
    const text = JSON.stringify(all), f = store.file(FILE);
    if (text === last || (text === '[]' && !fs.existsSync(f))) return;
    try { fs.writeFileSync(f + '.tmp', text, { flush: true }); fs.renameSync(f + '.tmp', f); last = text; } catch (e) { console.error(e); }
  };
  /** Hvert tiende sekund mens noe hentes, og når noe endres, så en krasj koster lite. */
  const save = () => {
    saving = saving.then(async () => {
      if (closing) return;
      const all = (await Promise.all(list.filter((x) => x.item && keeps(x)).map(async (x) => entry(x, await x.item.saved())))).filter(Boolean);
      if (closing) return;
      write(all);
      if (all.length && !saver) saver = setInterval(save, 10000);
      if (!all.length) { clearInterval(saver); saver = null; }
    }).catch(console.error);
  };
  const watch = (x) => { x.item.on('updated', () => ui.downloads()); x.item.on('save', save); if (x.item.own) save(); };
  /** Nedlastingen er slutt. */
  const settle = (x, state) => {
    Object.assign(x, { state, got: x.item.getReceivedBytes(), item: null });
    // Merker filen som hentet fra nettet, så systemet er forsiktig når den åpnes.
    if (state === 'completed' && process.platform === 'win32') fs.writeFile(`${x.file}:Zone.Identifier`, `[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=${isWeb(x.url) && !x.secret ? x.url.replace(/[\r\n]/g, '') : 'about:internet'}\r\n`, () => {});
    if (state === 'completed' && MAC) quarantine(x.file);
    save();
    ui.downloads();
  };

  const downloads = {
    list: (room) => list.filter((x) => x.room === room).map((x) => (x.item ? { id: x.id, name: x.name, from: x.from, state: 'progressing', waiting: x.waiting, paused: x.item.isPaused(), problem: x.item.problem, speed: x.item.speed, parts: x.item.count, got: x.item.getReceivedBytes(), total: x.item.getTotalBytes() } : { id: x.id, name: x.name, from: x.from, state: x.state, got: x.got })),
    active: (room) => list.filter((x) => x.item && (room === undefined || x.room === room)).length,
    /** Så mange går tapt hvis Nattugle lukkes nå. */
    lost: () => list.filter((x) => x.item && !(keeps(x) && x.item.lasting)).length,
    /** Når Nattugle lukkes: det som kan fortsette neste gang, huskes. Resten slettes. */
    async close() {
      closing = true;
      clearInterval(saver);
      await saving;
      const kept = await Promise.all(list.filter((x) => x.item).map(async (x) => entry(x, await x.item.park(keeps(x)))));
      for (const x of list) if (x.hold) try { fs.rmSync(x.hold, { force: true }); } catch {}
      write(kept.filter(Boolean));
    },
    /** Fortsetter nedlastingene fra forrige gang. Gir antallet i arbeidsområder som ikke er låst. */
    async restore() {
      let old = [];
      try { old = JSON.parse(fs.readFileSync(store.file(FILE), 'utf8')); } catch {}
      if (!Array.isArray(old)) return 0;
      let n = 0;
      for (const o of old.reverse()) {
        try {
          if (!path.isAbsolute(o.temp) || !o.temp.endsWith('.nattugle') || !isWeb(o.url)) continue;
          if (!store.settings.rooms.some((r) => r.id === o.room)) { fs.rmSync(o.temp, { force: true }); continue; }
          if (!fs.existsSync(o.temp) || !o.left.length || !o.left.every(([a, b]) => a >= 0 && a < b && b <= o.total)) continue;
          const ses = room(o.room).session, headers = { ...o.headers, 'User-Agent': ui.ownName(o.url) || ses.getUserAgent() };
          if (store.settings.gpc) Object.assign(headers, { 'Sec-GPC': '1', DNT: '1' });
          if (o.cookie) { const c = (await ses.cookies.get({ url: o.url })).map((k) => `${k.name}=${k.value}`).join('; '); if (c) headers.Cookie = c; }
          const x = { id: nextId++, room: o.room, item: null, name: o.name, from: o.from, file: fs.existsSync(o.file) ? free(path.dirname(o.file), path.basename(o.file)) : o.file, hold: '', url: o.url };
          x.item = new Download(null, x.file, { sent: headers, wanted, saved: { url: o.url, total: o.total, etag: o.etag, modified: o.modified, temp: o.temp, left: o.left, paused: o.paused } });
          list.unshift(x);
          x.item.once('done', (state) => settle(x, state));
          watch(x);
          if (!o.paused && !ui.shut(o.room)) n++;
        } catch (e) { console.error(e); }
      }
      ui.downloads();
      return n;
    },
    act(room, id, what) {
      const x = list.find((y) => y.id === id && y.room === room);
      if (!x) return;
      if (what === 'cancel') x.item?.cancel();
      else if (x.item && !x.waiting && (what === 'pause' || what === 'resume')) { x.item[what](); ui.downloads(); }
      else if (x.state === 'completed' && what === 'show') shell.showItemInFolder(x.file);
      else if (x.state === 'completed' && what === 'open') shell.openPath(x.file);
    },
  };

  const CSP = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:; form-action 'none'; frame-ancestors 'none'";

  /** Et arbeidsområde har sin egen økt, så innlogginger og lagrede data aldri deles med de andre. */
  function prepare(ses, room) {
    const op = (name, args) => store.op(name, { room, ...args }), mine = store.isMail(room); // e-posten til et område
    ses.setSpellCheckerLanguages(['nb-NO', 'en-US']);

    // ---- blokkering ----

    ses.protocol.handle('nattugle-erstatning', (req) => {
      const data = [...standIns].find(([, u]) => u === req.url)?.[0];
      if (!data) return new Response('', { status: 404 });
      const [, type, body] = /^data:([^;,]*)[^,]*,(.*)$/s.exec(data);
      return new Response(Buffer.from(body, 'base64'), { headers: { 'Content-Type': type, 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } });
    });

    /** Siden forespørselen hører til. Service workers har ingen fane, så der brukes avsenderen. */
    const topOf = (d) => { try { const u = d.frame?.top?.url; if (u && isWeb(u)) return u; } catch {} return d.referrer || ''; };

    ses.webRequest.onBeforeRequest(URLS, (d, answer) => {
      const done = (r) => { answer(r); if (!r.cancel && !r.redirectURL) try { ui.request(room, d); } catch (e) { console.error(e); } };
      try {
        const tab = d.webContentsId ? ui.tabOf(d.webContentsId) : null;
        if (d.resourceType === 'mainFrame') {
          if (!tab) return done({});
          if (originOf(d.url) === STORE) ui.visitStore(ses);
          if (tab.request !== d.id) { tab.request = d.id; tab.upgraded = ''; }
          const r = op('nav', { url: d.url, form: !!d.uploadData?.length, upgraded: d.url.startsWith('http:') ? tab.upgraded : '' });
          if (r.page) { setImmediate(() => tab.load(r.page)); return done({ cancel: true }); }
          if (r.to) { if (r.upgraded) tab.upgraded = r.upgraded; return done({ redirectURL: r.to }); }
          return done({});
        }
        if (mine && ui.mail.skip(room, d.resourceType)) return done({ cancel: true });
        const top = topOf(d);
        let source = top;
        if (d.resourceType !== 'subFrame') { try { if (isWeb(d.frame?.url || '')) source = d.frame.url; } catch {} }
        const r = op('check', { url: d.url, top, source, kind: KINDS[d.resourceType] || 'other', method: d.method });
        if (r === null) return done({});
        tab?.count(hostOf(d.url), { url: d.url.slice(0, 2000), source: source.slice(0, 500), type: d.resourceType, method: d.method, time: Date.now(), replaced: typeof r === 'string' });
        if (typeof r === 'string') return done({ redirectURL: standIn(r) });
        if (d.resourceType === 'subFrame' || d.resourceType === 'image') tab?.post({ t: 'gone', url: d.url });
        return done({ cancel: true });
      } catch (e) { console.error(e); return done({}); }
    });

    // ---- informasjonskapsler fra nettsteder brukeren aldri har åpnet ----

    let known = new Map();
    const foreign = (d) => {
      if (d.resourceType === 'mainFrame' || (mine && ui.mail.family(d.url))) return false;
      const top = topOf(d);
      if (!top) return false;
      const key = hostOf(d.url) + ' ' + hostOf(top);
      if (!known.has(key)) known.set(key, op('foreign', { url: d.url, top }));
      return known.get(key);
    };
    const drop = (headers, name) => { for (const k of Object.keys(headers)) if (k.toLowerCase() === name) delete headers[k]; };
    // Kapsler merket «Partitioned» gjelder bare under nettstedet de ble satt på, så de kan ikke følge noen mellom nettsteder.
    // Claude viser dokumentene sine i en ramme som ikke virker uten. Bare nøyaktig det tjeneren satte der, sendes tilbake.
    const parted = new Map(); // «fremmed nettsted + nettstedet i fanen» → { navn: verdi }
    const siteOf = (url) => op('site', { url }).root;
    const partOf = (d) => `${siteOf(d.url)} ${siteOf(topOf(d))}`;
    const pairOf = (text) => { const i = text.indexOf('='); return i < 1 ? null : [text.slice(0, i).trim(), text.slice(i + 1).trim()]; };
    const ownPart = (header) => /;\s*partitioned\s*(;|$)/i.test(header) && /;\s*secure\s*(;|$)/i.test(header);

    ses.webRequest.onBeforeSendHeaders(URLS, (d, done) => {
      const h = d.requestHeaders;
      if (store.settings.gpc) { h['Sec-GPC'] = '1'; h.DNT = '1'; }
      const cookie = Object.keys(h).find((k) => k.toLowerCase() === 'cookie');
      if (cookie && foreign(d)) {
        const mayGo = parted.get(partOf(d)), left = mayGo ? h[cookie].split(';').map((x) => x.trim()).filter((x) => { const p = pairOf(x); return p && mayGo.get(p[0]) === p[1]; }) : [];
        if (left.length) h[cookie] = left.join('; '); else delete h[cookie];
      }
      const own = ui.ownName(d.url);
      // Uten fane er det Nattugle selv som spør om antall uleste.
      const from = mine && !d.webContentsId && ui.mail.origin(d.url);
      if (from) { drop(h, 'origin'); drop(h, 'referer'); h.Origin = from; h.Referer = `${from}/`; }
      if (own) { drop(h, 'user-agent'); h['User-Agent'] = own; }
      done({ requestHeaders: h });
    });
    // Det motoren sendte da den ba om filen, sendes likt med når en stor fil hentes i flere deler.
    const sent = new Map(), SAME = ['user-agent', 'cookie', 'referer', 'authorization', 'accept', 'accept-language', 'dnt', 'sec-gpc'];
    ses.webRequest.onSendHeaders(URLS, (d) => {
      if (mine) ui.mail.seen(room, d);
      if (!['mainFrame', 'subFrame', 'other'].includes(d.resourceType)) return;
      sent.delete(d.url);
      sent.set(d.url, d.method === 'GET' && { headers: Object.fromEntries(Object.entries(d.requestHeaders).filter(([k]) => SAME.includes(k.toLowerCase()))) });
      if (sent.size > 20) sent.delete(sent.keys().next().value);
    });
    ses.webRequest.onHeadersReceived(URLS, (d, done) => {
      const h = d.responseHeaders, asked = sent.get(d.url);
      if (asked && h) asked.ranges = Object.entries(h).some(([k, v]) => k.toLowerCase() === 'accept-ranges' && /bytes/i.test(v));
      if (!h || !Object.keys(h).some((k) => k.toLowerCase() === 'set-cookie') || !foreign(d)) return done({});
      const set = Object.entries(h).filter(([k]) => k.toLowerCase() === 'set-cookie').flatMap(([, v]) => v).filter((x) => ownPart(x) && pairOf(x.split(';')[0]));
      drop(h, 'set-cookie');
      if (set.length) {
        const part = partOf(d), values = parted.get(part) || new Map();
        for (const [name, value] of set.map((x) => pairOf(x.split(';')[0]))) values.set(name, value);
        parted.set(part, values);
        h['Set-Cookie'] = set;
      }
      done({ responseHeaders: h });
    });

    // ---- tillatelser ----

    const FREE = new Set(['fullscreen', 'pointerLock', 'clipboard-sanitized-write', 'speaker-selection']);
    const NAMES = { media: tr('kameraet eller mikrofonen'), geolocation: tr('posisjonen din'), 'clipboard-read': tr('det du har kopiert'), midi: tr('musikkutstyr (MIDI)'), midiSysex: tr('musikkutstyr (MIDI)'), notifications: tr('varsler') };
    const answers = new Map(); // til Nattugle lukkes
    const media = (d) => { const t = d?.mediaTypes || []; return t.length === 1 ? tr(t[0] === 'video' ? 'kameraet' : 'mikrofonen') : t.length ? tr('kameraet og mikrofonen') : NAMES.media; };

    /** macOS spør i tillegg selv, én gang for hele Nattugle. */
    const allowed = async (d) => { for (const t of d?.mediaTypes || []) if (!(await systemPreferences.askForMediaAccess(t === 'video' ? 'camera' : 'microphone'))) return false; return true; };
    ses.setPermissionRequestHandler(async (wc, kind, done, d) => {
      try {
        if (FREE.has(kind)) return done(true);
        const from = hostOf(d.requestingUrl || wc?.getURL() || '');
        if (ui.shut(room)) return done(false); // et låst område får ikke spørre om noe
        if (kind === 'openExternal') {
          const scheme = (d.externalURL || '').split(':')[0];
          // Disse har vært brukt til å kjøre kommandoer, eller til å få maskinen til å logge inn hos en fremmed tjener.
          if (!/^[a-z][a-z0-9+.-]*$/i.test(scheme) || /^(ms-msdt|search-ms|search|ms-officecmd|file|shell|ms-appinstaller|applescript|x-man-page|ssh|telnet|smb|afp|nfs|cifs|ftp|help|javascript|vbscript|data)$/i.test(scheme)) return done(false);
          return done(await ui.ask(tr('Åpne et annet program?'), tr('{0} vil åpne et program på {1} som håndterer «{2}:»-lenker.', from, tr(PC), scheme), { yes: tr('Åpne'), no: tr('Avbryt'), sign: 'reopen' }));
        }
        if (!NAMES[kind] || (kind === 'notifications' && !store.settings.notifications)) return done(false);
        const what = kind === 'media' ? media(d) : NAMES[kind], key = `${from} ${kind} ${what}`;
        if (!answers.has(key)) answers.set(key, await ui.ask(tr('Tillate {0}?', what), kind === 'notifications' ? tr('{0} vil sende deg varsler.', from) : tr('{0} vil bruke {1}. Svaret gjelder til du lukker Nattugle.', from, what), { yes: tr('Tillat'), no: tr('Ikke tillat'), sign: 'shield' }));
        if (kind === 'media' && answers.get(key) && wc) wc.usesMedia = true; // en samtale kan være stille, men skal ikke brytes
        done(answers.get(key) && (kind !== 'media' || !MAC || await allowed(d)));
      } catch { done(false); }
    });
    ses.setPermissionCheckHandler((_, kind, origin) => FREE.has(kind) || !(kind === 'notifications' && ui.shut(room)) && [...answers].some(([k, v]) => v && k.startsWith(`${hostOf(origin)} ${kind} `)));

    // ---- nedlastinger ----

    ses.on('will-download', async (e, native, wc) => {
      if (ui.shut(room)) return e.preventDefault(); // en side som ikke vises, skal ikke hente filer
      // Én handling fra brukeren gir tre filer uten videre. Vil siden hente flere, blir brukeren spurt én gang.
      const tab = wc && !wc.isDestroyed() ? ui.tabOf(wc.id) : null;
      if (tab && tab.burst?.since !== tab.touched) tab.burst = { since: tab.touched, count: 0, answer: null, no: false };
      const burst = tab?.burst, many = !!burst && ++burst.count > 3;
      if (many && (burst.no || burst.count > 50)) return e.preventDefault();
      const raw = native.getFilename(), name = clean(raw), url = native.getURL();
      const from = hostOf(url) || hostOf(wc && !wc.isDestroyed() ? wc.getURL() : '');
      // Et vedlegg vises i området e-posten hører til, eller i inkognito når brukeren er der. Det kan ikke fortsette etter omstart, for innloggingen hører til panelet.
      const x = { id: nextId++, room: mine && store.room === store.SECRET ? store.room : store.owner(room), item: null, name, from, file: free(app.getPath('downloads'), name), hold: '', url, secret: room === store.SECRET || mine };
      const scam = op('is_scam', { url }) || (wc && !wc.isDestroyed() && op('is_scam', { url: wc.getURL() })), risk = op('file_risk', { name: raw });
      const risky = scam || (risk !== 'none' && store.settings.check_downloads), wary = risky || many;
      // En liten fil rekker å bli ferdig før brukeren har svart. Til da har den et navn Windows ikke kjører.
      const hold = wary ? `${x.file}.venter` : x.file, answered = Promise.withResolvers();
      if (!wary) answered.resolve(true);
      if (wary) x.hold = hold;
      native.setSavePath(hold);
      const known = sent.get(url), item = x.item = new Download(native, hold, { sent: known?.headers, ranges: known?.ranges, wanted });
      x.waiting = !!wary;
      list.unshift(x);
      const tell = () => ui.downloads();
      watch(x);
      item.once('done', async (state) => {
        const got = item.getReceivedBytes(), still = { isPaused: () => true, park: async () => null, saved: async () => null, count: 0, speed: 0, getReceivedBytes: () => got, getTotalBytes: () => got, cancel() {} };
        if (wary) {
          x.item = still;
          if (!(await answered.promise)) state = 'cancelled';
          try { if (state === 'completed') fs.renameSync(hold, x.file); else fs.rmSync(hold, { force: true }); } catch { state = 'interrupted'; }
        }
        settle(x, state);
      });
      if (wary) {
        item.pause();
        const why = scam ? tr('Siden den kommer fra, står på en liste over svindel og skadelig programvare.')
          : risk === 'disguised' ? tr('Navnet får filen til å se ut som noe annet enn et program. Det er et vanlig triks for å lure folk.')
            : tr('Dette er en programfil. Den kan gjøre endringer på {0} når du åpner den. Last den bare ned hvis du kjenner avsenderen.', tr(PC));
        let ok = true;
        if (many) {
          burst.answer ||= ui.ask(tr('Laste ned flere filer?'), tr('{0} vil laste ned flere filer på en gang.', hostOf(wc.getURL()) || from), { yes: tr('Last ned'), no: tr('Avbryt'), sign: 'downloads' });
          ok = await burst.answer;
          if (!ok) burst.no = true;
        }
        if (ok && risky) ok = await ui.ask(tr('Vil du laste ned filen?'), tr('Fra {0}\n\n{1}', from, why), { what: name, yes: tr('Last ned likevel'), no: tr('Avbryt'), sign: 'downloads', warn: true });
        answered.resolve(ok);
        x.waiting = false;
        // Er den alt ferdig, er det ingenting å fortsette eller avbryte.
        if (x.item === item && !ok) item.cancel();
        if (!ok) return tell();
      }
      // Den samme filen står alt halvferdig, med en lenke som ikke virker lenger eller på pause: fortsett den med den nye lenken.
      const half = x.item === item && !mine && known && list.find((y) => y !== x && y.room === room && y.name === name && y.item?.own && !y.item.count && y.item.getTotalBytes() === native.getTotalBytes());
      if (half) {
        item.pause();
        if (await half.item.renew({ url, headers: known.headers, etag: native.getETag(), modified: native.getLastModifiedTime() })) {
          Object.assign(half, { from, url });
          if (x.item === item) item.cancel();
          list.splice(list.indexOf(x), 1);
          ui.started(half);
          return tell();
        }
      }
      if (x.item === item) { if (item.isPaused()) item.resume(); else item.begin(); }
      ui.started(x);
      tell();
    });

    // ---- glemme nettsteder ----

    const root = (url) => op('site', { url }).root;
    let leftover = [], timer = null;

    function forgetLater(origins = []) {
      if (room === store.SECRET || !store.settings.forget_sites || !(origins.length || leftover.length)) return; // inkognito slettes samlet
      leftover.push(...origins);
      clearTimeout(timer);
      timer = setTimeout(forgetNow, 1500);
    }

    /** Sletter det lukkede nettsteder har lagret, og kapsler fra nettsteder brukeren aldri har åpnet. */
    async function forgetNow() {
      const openSites = () => new Set(ui.tabs(room).flatMap((t) => [...t.origins, t.url]).map(root));
      let open = openSites();
      let gone = leftover.map((o) => [root(o), o]).filter(([site]) => site && !open.has(site) && !store.settings.keep.includes(site));
      leftover = [];
      for (const site of new Set(gone.map((g) => g[0]))) {
        if (!store.settings.logins.includes(site) || store.settings.not_keep.includes(site)) continue;
        // Spørsmålet nevner nettstedet, så er området låst, venter det til brukeren har låst opp.
        const later = () => { if (!ui.shut(room)) return false; const wait = gone.filter((g) => g[0] === site); leftover.push(...wait.map((g) => g[1])); gone = gone.filter((g) => g[0] !== site); return true; };
        if (later()) continue;
        const keep = await ui.ask(tr('Husk innloggingen?'), tr('Du har logget inn på {0}. Vil du fortsatt være innlogget neste gang?\n\nSvarer du nei, glemmer Nattugle nettstedet hver gang du lukker det.', site), { yes: tr('Husk meg'), no: tr('Glem'), sign: 'key' });
        if (!keep && later()) continue; // låsen svarte, ikke brukeren
        op('remember', { list: keep ? 'keep' : 'not_keep', site });
        ui.settingsChanged();
      }
      // Brukeren kan ha åpnet nettstedet igjen mens spørsmålet sto der.
      open = openSites();
      gone = gone.filter(([site]) => !store.settings.keep.includes(site) && !open.has(site));
      if (!gone.length) return;
      const s = store.settings, sites = new Set(gone.map((g) => g[0]));
      const stay = new Set([...open, ...s.keep, ...s.logins.filter((x) => !s.not_keep.includes(x))]);
      const visited = new Set(op('visited_sites'));
      // Rammene på sidene som fortsatt er åpne, beholder kapslene sine.
      for (const part of parted.keys()) { const [site, top] = part.split(' '); if (open.has(top)) stay.add(site); else parted.delete(part); }
      for (const c of await ses.cookies.get({})) {
        const host = c.domain.replace(/^\./, ''), url = `${c.secure ? 'https' : 'http'}://${host}${c.path}`, site = root(url);
        if (sites.has(site) || (!stay.has(site) && !visited.has(site))) await ses.cookies.remove(url, c.name).catch(() => {});
      }
      // Dette kan ta noen sekunder. Kapslene er tatt først, så et nettsted som åpnes igjen imens, beholder de nye.
      await ses.clearData({ dataTypes: ['cache', 'fileSystems', 'indexedDB', 'localStorage', 'serviceWorkers', 'webSQL', 'backgroundFetch'], origins: [...new Set(gone.map((g) => g[1]))] });
    }

    async function clearAll() {
      op('clear_history');
      known.clear();
      parted.clear();
      // Utvidelsene beholder innstillingene sine, som i andre nettlesere.
      const excludeOrigins = ui.extensionOrigins();
      if (excludeOrigins.length) await ses.clearData({ excludeOrigins });
      else { await ses.clearStorageData(); await ses.clearData(); }
      await ses.clearCache();
      await ses.clearAuthCache();
    }

    // ---- nettleserens egne sider ----

    ses.protocol.handle('nattugle', (req) => {
      // Bildene har en adresse bare Nattugles egne sider får vite, og sidene kan bare åpnes som sider.
      const [address, given] = req.url.split('?');
      if (OWN_IMAGE.test(address) ? given !== imageKey : !(req.headers.get('accept') || '').includes('text/html')) return new Response('', { status: 404 });
      if (address === pageUrl('background')) {
        try { return new Response(fs.readFileSync(store.file('background.jpg')), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' } }); } catch { return new Response('', { status: 404 }); }
      }
      const logo = /^nattugle:\/\/app\/logo\/([a-p]{32})$/.exec(address)?.[1];
      if (logo) {
        try { return new Response(fs.readFileSync(path.join(__dirname, 'logoer', `${logo}.png`)), { headers: { 'Content-Type': 'image/png' } }); } catch { return new Response('', { status: 404 }); }
      }
      const image = /^nattugle:\/\/app\/nytt\/([a-z-]+)$/.exec(address)?.[1];
      if (image) {
        try { return new Response(fs.readFileSync(path.join(__dirname, 'nytt', `${image}.webp`)), { headers: { 'Content-Type': 'image/webp' } }); } catch { return new Response('', { status: 404 }); }
      }
      const html = op('page', { url: req.url, dark: ui.dark() });
      return new Response(html?.replaceAll('__BILDE__', imageKey) ?? '', { status: html ? 200 : 404, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Content-Security-Policy': CSP } });
    });

    return {
      session: ses, forgetLater, clearAll,
      leftover: () => leftover,
      /** Et nytt nettsted er besøkt, så svarene om fremmede kapsler kan være utdatert. */
      visited: (url) => { const h = hostOf(url); if (!known.seen?.has(h)) { const seen = known.seen || new Set(); seen.add(h); known = new Map(); known.seen = seen; } },
      settingsChanged: () => { known = new Map(); },
    };
  }

  const rooms = new Map();
  let secrets = 0; // hver gang får sin egen økt, som bare finnes i minnet
  /** Trafikken i et arbeidsområde: { session, forgetLater, clearAll, leftover, visited, settingsChanged } */
  const room = (id) => {
    if (!rooms.has(id)) rooms.set(id, prepare(id === store.SECRET ? session.fromPartition(`inkognito-${++secrets}`) : store.isMail(id) ? session.fromPartition(ui.mail.partition(id)) : id ? session.fromPartition(`persist:rom-${id}`) : session.defaultSession, id));
    return rooms.get(id);
  };
  /** Sletter alt fra inkognito. Nedlastinger som pågår, fortsetter i området `to`. */
  function endSecret(to) {
    const r = rooms.get(store.SECRET);
    rooms.delete(store.SECRET);
    for (let i = list.length; i--;) if (list[i].room === store.SECRET) { if (list[i].item) list[i].room = to; else list.splice(i, 1); }
    if (r) r.clearAll().catch(console.error); else store.op('clear_history', { room: store.SECRET });
  }
  return { downloads, room, endSecret, settingsChanged: () => { for (const r of rooms.values()) r.settingsChanged(); } };
}

module.exports = { setup, hostOf, KINDS };
