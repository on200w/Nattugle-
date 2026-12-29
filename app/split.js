'use strict';
// Henter en stor fil i flere deler samtidig, der tjeneren tillater det. Sier den nei til flere tilkoblinger, blir det med dem den godtar.
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { execFile } = require('node:child_process');
const { session } = require('electron');

/**
 * Tallene følger Free Download Manager 3.9, den siste med åpen kildekode (GPL 3): ti deler, minst 300 kB i hver, den første nye
 * etter 1,2 sekunder, og den største delen deles i to hver gang det er plass til en til. Koden er skrevet på nytt her.
 */
const T = {
  most: 10, smallest: 300 * 1024, look: 1200, silent: 60000,
  spare: 2, // sekunder en del må ha igjen for å bli delt. FDM bruker 20, men da deles ikke filer som er ferdige på et halvt minutt
  worth: 5e6, left: 3, // under 5 MB eller tre sekunder igjen: det lønner seg ikke å begynne på nytt med deler
  waits: [1, 2, 4], wait: 5, often: 20, seldom: 60, // sekunder mellom forsøkene når nettet er borte: tjue tette, så ett i minuttet
  dead: 4, // så mange nei på rad før lenken regnes som utløpt
  probe: 60, // sekunder før det prøves med en del til etter et nei, det dobbelte for hvert nei, høyst ti minutter
  sample: 65536,
};
const pauseFor = (n) => T.waits[n] ?? (n < T.often ? T.wait : T.seldom);
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

class Refused extends Error { constructor(text, status, wait = 0) { super(text); Object.assign(this, { status, wait }); } }

/**
 * Hver tilkobling har sin egen økt i minnet. I én økt ville motoren sendt alt gjennom samme tilkobling (HTTP/2).
 * Øktene lagrer ingenting: kapsler sendes med for hånd, og svar på dem forkastes.
 */
const lanes = [];
function lane() {
  let l = lanes.find((x) => !x.busy);
  if (!l) lanes.push(l = { session: session.fromPartition(`del-${lanes.length}`, { cache: false }) });
  l.busy = true;
  return l;
}
const release = (l) => { l.session.closeAllConnections().catch(() => {}).finally(() => { l.busy = false; }); };

/** Filen i deler. Hendelser: taken (tjeneren går med på deler), done(state). */
class Parts extends EventEmitter {
  /** `from`: { url, headers, total, etag, modified, file, most(), og for en som fortsetter: temp, left: [[fra, til]], paused } */
  constructor(from) {
    super();
    const { left, paused, ...rest } = from;
    Object.assign(this, rest, { parts: (left || [[0, from.total]]).map(([pos, end]) => ({ pos, end, live: null })), limit: from.most(), tries: 0, no: 0, refusals: 0, problem: '', state: paused ? 'paused' : 'running', opening: false, taken: !!left, round: 0 });
    this.step();
  }

  get got() { return this.total - this.parts.reduce((n, p) => n + Math.max(0, p.end - p.pos), 0); }
  get live() { return this.parts.filter((p) => p.live).length; }

  /** `at` er adressen det spørres på, vanligvis den nedlastingen har. */
  async connect(from, to, stop, at = this) {
    const l = lane();
    try {
      const strong = at.etag && !at.etag.startsWith('W/') ? at.etag : at.modified;
      const res = await l.session.fetch(at.url, {
        headers: { ...at.headers, 'Accept-Encoding': 'identity', Range: `bytes=${from}-${to - 1}`, ...(strong && { 'If-Range': strong }) },
        cache: 'no-store', credentials: 'omit', redirect: 'error', signal: stop.signal, bypassCustomProtocolHandlers: true,
      });
      const h = res.headers, range = /^bytes (\d+)-\d+\/(\d+)$/.exec(h.get('content-range') || '');
      const same = range && +range[1] === from && +range[2] === this.total && !(at.etag && h.get('etag') && h.get('etag') !== at.etag);
      if (res.status !== 206 || !same || /gzip|br|deflate|zstd/.test(h.get('content-encoding') || '')) {
        stop.abort();
        throw new Refused(`svarte ${res.status}`, res.status === 206 ? 200 : res.status, Number(h.get('retry-after')) || 0);
      }
      return { reader: res.body.getReader(), stop, lane: l };
    } catch (e) { release(l); throw e; }
  }

  /** Åpner én tilkobling om gangen, til tjeneren sier nei eller det ikke er mer å dele. */
  async step() {
    if (this.state !== 'running' || this.opening) return;
    this.parts = this.parts.filter((p) => p.live || p.busy !== undefined || p.pos < p.end);
    if (!this.parts.length) return this.finish();
    const { live, round } = this;
    if (live >= this.limit) return;
    let part = this.parts.find((p) => !p.live && p.busy === undefined), parent = null;
    if (!part) {
      if (!live) return; // den siste skrivingen fra før pausen er ikke ferdig ennå
      // Det delen rekker å hente mens den nye kobler seg til, holdes utenfor.
      const ahead = (p) => p.pos + Math.round(this.speedOf(p) * T.spare);
      parent = this.parts.filter((p) => p.live).reduce((a, b) => (b.end - ahead(b) > a.end - ahead(a) ? b : a));
      const at = ahead(parent), half = Math.ceil((parent.end - at) / 2);
      if (half < T.smallest) return;
      part = { pos: at + half, end: parent.end, live: null };
    }
    this.opening = true;
    const stop = this.stop = new AbortController(), slow = setTimeout(() => stop.abort(), T.silent);
    let link, error;
    try {
      if (!this.handle) await this.create();
      link = await this.connect(part.pos, part.end, stop);
    } catch (e) { error = e; }
    clearTimeout(slow);
    this.opening = false;
    if (this.state !== 'running' || round !== this.round) { if (link) this.drop(link); this.closed(); return this.step(); }
    if (error) return this.failed(error);
    if (parent) {
      // Rakk den andre tilkoblingen forbi imens, trengs ikke denne.
      if (parent.end !== part.end || (parent.busy ?? parent.pos) > part.pos) { this.drop(link); return this.step(); }
      parent.end = part.pos;
      this.parts.push(part);
    }
    Object.assign(part, { live: link, since: Date.now(), began: part.pos });
    if (!this.taken) { this.taken = true; this.emit('taken'); }
    this.pump(part, link);
    this.step();
  }

  /** Byte i sekundet siden delen koblet seg til. */
  speedOf(p) { const t = Date.now() - p.since; return t > 500 ? (p.pos - p.began) / t * 1000 : 0; }

  async create() {
    if (this.temp) { this.handle = await fs.promises.open(this.temp, 'r+'); return; }
    for (let i = 0; ; i++) {
      const name = `${this.file}${i ? ` (${i})` : ''}.nattugle`;
      try { this.handle = await fs.promises.open(name, 'wx'); this.temp = name; break; } catch (e) { if (e.code !== 'EEXIST') throw e; }
    }
    // Uten dette fyller Windows alt foran den bakerste delen med nuller før den får skrives.
    if (process.platform === 'win32') await new Promise((ok) => execFile(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'fsutil.exe'), ['sparse', 'setflag', this.temp], { windowsHide: true, timeout: 5000 }, ok));
  }

  drop(link) { link.stop.abort(); link.reader.cancel().catch(() => {}); release(link.lane); }

  async pump(part, link) {
    let error = null, timer;
    try {
      while (part.pos < part.end) {
        timer = setTimeout(() => link.stop.abort(), T.silent);
        const { done, value } = await link.reader.read();
        clearTimeout(timer);
        if (done || part.live !== link) break;
        const n = Math.min(value.length, part.end - part.pos);
        part.busy = part.pos + n;
        for (let at = 0; at < n;) at += (await this.handle.write(value, at, n - at, part.pos + at)).bytesWritten;
        part.pos = part.busy;
        this.tries = this.no = 0;
        this.problem = '';
      }
    } catch (e) { error = e; }
    clearTimeout(timer);
    delete part.busy;
    if (part.live !== link) { this.closed(); return this.step(); } // satt på pause eller avbrutt
    part.live = null;
    this.drop(link);
    if (error?.code && /^E[A-Z]+$/.test(error.code) && error.syscall === 'write') return this.end('interrupted'); // for eksempel full disk
    if (part.pos < part.end && !this.live) return this.failed(error || new Error('brutt'));
    this.step();
  }

  failed(e) {
    if (e.code === 'ENOSPC' || (e.syscall && !this.handle)) return this.end('interrupted');
    if (this.live) {
      // Så mange godtar tjeneren nå. Prøv en til senere, for et brudd skal ikke gjøre resten av en lang nedlasting tregere.
      this.limit = this.live;
      clearTimeout(this.again);
      this.again = setTimeout(() => { this.limit = Math.min(this.most(), this.limit + 1); this.step(); }, Math.min(600, Math.max(T.probe * 2 ** this.refusals++, e.wait || 0)) * 1000);
      return;
    }
    this.limit = this.most();
    if (!this.taken) return this.end('interrupted'); // går ikke med på deler
    // Et nei kan være at tjeneren ikke har sluppet de gamle tilkoblingene ennå. Kommer det flere på rad, er lenken utløpt eller filen byttet ut.
    if ([200, 401, 403, 404, 410, 416].includes(e.status) || /redirect/i.test(e.message)) this.no++;
    if (this.no >= T.dead) { this.pause(); this.problem = 'lenke'; return this.emit('stuck'); }
    this.problem = 'nett';
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.step(), Math.max(pauseFor(this.tries++), Math.min(3600, e.wait || 0)) * 1000);
    this.emit('stuck');
  }

  halt() {
    this.round++;
    clearTimeout(this.timer);
    clearTimeout(this.again);
    this.stop?.abort();
    for (const p of this.parts) if (p.live) { const l = p.live; p.live = null; this.drop(l); }
  }
  pause() { if (this.state === 'running') { this.state = 'paused'; this.halt(); } }
  resume() {
    if (this.state !== 'paused') return;
    Object.assign(this, { state: 'running', problem: '', tries: 0, no: 0, refusals: 0, limit: this.most() });
    this.step();
  }

  /** Det som gjenstår, bare med det som sikkert er på disken. */
  async left() {
    const left = this.parts.filter((p) => p.pos < p.end).map((p) => [p.pos, p.end]);
    await this.handle?.datasync();
    return left;
  }

  /** Legger nedlastingen fra seg når Nattugle lukkes. */
  async park() {
    this.pause();
    for (let i = 0; i < 300 && (this.opening || this.parts.some((p) => p.busy !== undefined)); i++) await sleep(10);
    const left = await this.left();
    await this.handle?.close();
    this.handle = null;
    return left;
  }

  /** Fortsetter fra en ny adresse, hvis det som alt er hentet, er likt der. */
  async renew(at) {
    const was = this.state;
    this.pause();
    for (let i = 0; i < 300 && (this.opening || this.parts.some((p) => p.busy !== undefined)); i++) await sleep(10);
    const stop = new AbortController(), slow = setTimeout(() => stop.abort(), 15000);
    let same = false;
    try {
      if (!this.handle) await this.create();
      const done = this.parts.map((p) => [Math.max(0, ...this.parts.filter((x) => x !== p && x.end <= p.pos).map((x) => x.end)), p.pos]).sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0];
      const n = Math.min(T.sample, done[1] - done[0]), from = done[1] - n;
      if (n > 0) {
        const link = await this.connect(from, done[1], stop, at), got = [];
        for (let size = 0; size < n;) { const { done: end, value } = await link.reader.read(); if (end) break; got.push(value); size += value.length; }
        this.drop(link);
        const here = Buffer.alloc(n);
        await this.handle.read(here, 0, n, from);
        same = here.equals(Buffer.concat(got).subarray(0, n));
      }
    } catch {}
    clearTimeout(slow);
    if (same) Object.assign(this, at);
    if (this.state === 'paused' && (same || was === 'running')) this.resume();
    return same;
  }

  finish() { this.end('completed'); }
  /** Avslutter én gang. Alt annet enn en ferdig fil slettes. */
  async end(state) {
    if (this.ended) return;
    this.ended = true;
    this.state = state;
    this.halt();
    this.result = state;
    this.closed();
  }
  /** Filen lukkes først når ingen skriver til den. */
  async closed() {
    if (!this.result || this.opening || this.parts.some((p) => p.busy !== undefined) || this.shut) return;
    this.shut = true;
    try {
      await this.handle?.close();
      if (this.result !== 'completed' && this.temp) await fs.promises.rm(this.temp, { force: true });
    } catch { if (this.result === 'completed') this.result = 'interrupted'; }
    this.emit('done', this.result);
  }
}

/** En nedlasting med samme grensesnitt som motorens egen. Den begynner alltid som en vanlig, og bytter til deler hvis det lønner seg. */
class Download extends EventEmitter {
  /**
   * `sent` er hodene motoren ba om filen med, eller ingenting. `wanted()` sier om deling er slått på.
   * Med `saved` fortsetter en nedlasting fra forrige gang, og da er `item` null.
   */
  constructor(item, file, { sent, ranges, wanted, saved }) {
    super();
    Object.assign(this, { item, file, sent, ranges, wanted, parts: null, own: false, marks: [], tries: 0 });
    this.clock = setInterval(() => { if (this.own && !this.isPaused()) this.tell(); }, 500);
    if (saved) {
      this.gone = Promise.resolve();
      this.own = true;
      this.parts = this.follow(new Parts({ ...saved, headers: sent, file, most: () => this.most }));
      return;
    }
    item.on('updated', (_, state) => {
      if (this.own || this.over) return;
      if (state === 'interrupted' && !item.isPaused()) this.again(); else if (state === 'progressing') this.tries = 0;
      this.tell();
    });
    this.gone = new Promise((ok) => item.once('done', (_, state) => { ok(); if (!this.own) { this.parts?.end('cancelled'); this.finish(state); } }));
  }

  get most() { return this.wanted() ? T.most : 1; }
  isPaused() { return this.own ? this.parts.state === 'paused' : this.item.isPaused(); }
  getReceivedBytes() { return this.own ? this.parts.got : this.last ?? this.item.getReceivedBytes(); }
  getTotalBytes() { return this.own ? this.parts.total : this.item.getTotalBytes(); }
  /** 'nett' når forbindelsen er borte og det prøves igjen, 'lenke' når nettstedet ikke godtar adressen lenger. */
  get problem() { return this.own ? this.parts.problem : this.timer ? 'nett' : ''; }
  get count() { return this.own ? this.parts.live : 1; }

  /** Byte i sekundet, målt over de siste sekundene. */
  get speed() {
    const [a, b] = [this.marks[0], this.marks.at(-1)];
    return a && b.at - a.at > 800 && !this.isPaused() ? Math.max(0, (b.got - a.got) / (b.at - a.at) * 1000) : 0;
  }
  mark() {
    const at = Date.now();
    this.marks.push({ at, got: this.getReceivedBytes() });
    while (at - this.marks[0].at > 5000) this.marks.shift();
  }
  tell() { this.mark(); this.emit('updated'); }

  /** Kalles når nedlastingen får gå, altså etter et eventuelt spørsmål. */
  begin() {
    if (this.over || this.look) return;
    const got = this.item.getReceivedBytes();
    this.look = setTimeout(() => this.split(got), T.look);
  }

  split(before) {
    const { item } = this, total = item.getTotalBytes(), got = item.getReceivedBytes();
    if (this.over || this.parts || item.isPaused() || !this.wanted() || !this.sent || total < T.worth || (total - got) / Math.max(1, got - before) * (T.look / 1000) < T.left) return;
    this.parts = this.follow(new Parts({ url: item.getURL(), headers: this.sent, total, etag: item.getETag(), modified: item.getLastModifiedTime(), file: this.file, most: () => this.most }));
  }

  follow(parts) {
    parts.once('taken', () => { if (this.over) return; this.own = true; this.marks = []; this.item.cancel(); this.tell(); this.emit('save'); });
    parts.on('stuck', () => { this.tell(); this.emit('save'); });
    parts.once('done', async (state) => {
      if (!this.own || this.parts !== parts) return; // tjeneren ville ikke, og den vanlige nedlastingen går som før
      await this.gone; // motoren sletter sin egen, halve fil
      if (state === 'completed') try { await fs.promises.rename(parts.temp, this.file); } catch { await fs.promises.rm(parts.temp, { force: true }).catch(() => {}); state = 'interrupted'; }
      this.finish(state);
    });
    return parts;
  }

  /** Nettet falt ut under en vanlig nedlasting. */
  again() {
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; if (!this.over && !this.own && !this.item.isPaused()) this.item.resume(); }, pauseFor(this.tries++) * 1000);
  }

  pause() {
    this.marks = [];
    if (this.own) this.parts.pause();
    else {
      if (this.parts && !this.parts.ended) { this.parts.end('cancelled'); this.parts = null; }
      clearTimeout(this.timer);
      clearTimeout(this.look);
      this.timer = this.look = null;
      this.item.pause();
    }
    this.emit('save');
  }
  resume() {
    this.marks = [];
    if (this.own) { this.parts.resume(); return this.emit('save'); }
    this.tries = 0;
    this.item.resume();
    this.begin();
  }
  cancel() { if (this.own) this.parts.end('cancelled'); else this.item.cancel(); }

  /** Kan nedlastingen fortsette neste gang Nattugle åpnes? */
  get lasting() { return !this.over && (this.own || (!!this.sent && this.ranges && this.item.getTotalBytes() > 0)); }

  data(left, from = this.parts) {
    const { url, headers, total, etag, modified, temp, state, problem } = from;
    // Kapsler og innlogging lagres ikke her. Kapslene hentes fra arbeidsområdet når nedlastingen fortsetter.
    const keep = Object.fromEntries(Object.entries(headers).filter(([k]) => /^(referer|accept)$/i.test(k)));
    return { url, headers: keep, cookie: Object.keys(headers).some((k) => /^cookie$/i.test(k)), total, etag, modified, temp, left, paused: state === 'paused' && !problem };
  }
  /** Det som må huskes for å fortsette etter en krasj. */
  async saved() {
    if (!this.own || this.over || !this.parts.temp || this.parts.ended) return null;
    const left = await this.parts.left();
    return this.over || this.parts.ended || !left.length ? null : this.data(left);
  }

  /** Når Nattugle lukkes. Gir det som må huskes, eller sletter den halve filen. */
  async park(keep) {
    clearInterval(this.clock);
    clearTimeout(this.look);
    clearTimeout(this.timer);
    if (this.over) return null;
    if (this.own && keep) { const { state } = this.parts, left = await this.parts.park(), d = this.data(left); this.over = true; return left.length ? { ...d, paused: state === 'paused' && d.paused } : null; }
    let link = null;
    if (!this.own && keep && this.lasting) {
      // Motoren sletter filen sin når den avbrytes. Et ekstra navn på den samme filen blir stående.
      const { item } = this, paused = item.isPaused(), got = item.getReceivedBytes(), temp = `${this.file}.${Date.now().toString(36)}.nattugle`;
      item.pause();
      try {
        fs.linkSync(this.file, temp);
        const pos = Math.min(got, fs.statSync(temp).size), total = item.getTotalBytes();
        this.parts?.end('cancelled');
        const parts = { url: item.getURL(), headers: this.sent, total, etag: item.getETag(), modified: item.getLastModifiedTime(), temp, state: paused ? 'paused' : 'running', problem: '' };
        this.parts = null;
        link = this.data([[pos, total]], parts);
      } catch (e) { console.error(e); }
    }
    this.cancel();
    await Promise.race([this.own ? new Promise((ok) => this.once('done', ok)) : this.gone, sleep(3000)]);
    return link;
  }

  /** Bruker en ny lenke til den samme filen. `at`: { url, headers, etag, modified } */
  async renew(at) { const ok = await this.parts.renew(at); if (ok) { this.marks = []; this.tell(); this.emit('save'); } return ok; }

  finish(state) {
    if (this.over) return;
    this.last = this.own ? this.parts.got : this.item.getReceivedBytes();
    this.over = true;
    clearInterval(this.clock);
    clearTimeout(this.look);
    clearTimeout(this.timer);
    this.emit('done', state);
  }
}

module.exports = { Download, T };
