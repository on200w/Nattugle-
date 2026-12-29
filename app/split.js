'use strict';
// Henter en stor fil i flere deler samtidig, der tjeneren tillater det. Sier den nei til flere tilkoblinger, blir det med dem den godtar.
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { execFile } = require('node:child_process');
const { session } = require('electron');

const MOST = 6; // tilkoblinger samtidig
const SMALLEST = 2e6; // byte som må være igjen til hver av dem når en del deles i to
const WORTH = 10e6; // mindre filer hentes på vanlig måte
const LOOK = 1000, LEFT = 4; // etter ett sekund: er det mer enn fire sekunder igjen?
const WAITS = [1, 2, 4, 8, 15, 30, 30, 30]; // sekunder mellom forsøkene når nettet er borte
const SILENT = 45000;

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
  /** `from`: { url, headers, total, etag, modified, file } */
  constructor(from) {
    super();
    Object.assign(this, from, { parts: [{ pos: 0, end: from.total, live: null }], limit: MOST, tries: 0, state: 'running', opening: false, taken: false, round: 0 });
    this.step();
  }

  get got() { return this.total - this.parts.reduce((n, p) => n + Math.max(0, p.end - p.pos), 0); }
  get live() { return this.parts.filter((p) => p.live).length; }

  async connect(from, to, stop) {
    const l = lane();
    try {
      const strong = this.etag && !this.etag.startsWith('W/') ? this.etag : this.modified;
      const res = await l.session.fetch(this.url, {
        headers: { ...this.headers, 'Accept-Encoding': 'identity', Range: `bytes=${from}-${to - 1}`, ...(strong && { 'If-Range': strong }) },
        cache: 'no-store', credentials: 'omit', redirect: 'error', signal: stop.signal, bypassCustomProtocolHandlers: true,
      });
      const h = res.headers, range = /^bytes (\d+)-\d+\/(\d+)$/.exec(h.get('content-range') || '');
      const same = range && +range[1] === from && +range[2] === this.total && !(this.etag && h.get('etag') && h.get('etag') !== this.etag);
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
      parent = this.parts.filter((p) => p.live).reduce((a, b) => (b.end - b.pos > a.end - a.pos ? b : a));
      if (parent.end - parent.pos < 2 * SMALLEST) return;
      part = { pos: parent.pos + Math.ceil((parent.end - parent.pos) / 2), end: parent.end, live: null };
    }
    this.opening = true;
    const stop = this.stop = new AbortController(), slow = setTimeout(() => stop.abort(), SILENT);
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
    part.live = link;
    if (!this.taken) { this.taken = true; this.emit('taken'); }
    this.pump(part, link);
    this.step();
  }

  async create() {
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
        timer = setTimeout(() => link.stop.abort(), SILENT);
        const { done, value } = await link.reader.read();
        clearTimeout(timer);
        if (done || part.live !== link) break;
        const n = Math.min(value.length, part.end - part.pos);
        part.busy = part.pos + n;
        for (let at = 0; at < n;) at += (await this.handle.write(value, at, n - at, part.pos + at)).bytesWritten;
        part.pos = part.busy;
        this.tries = 0;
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
    if (this.live) { this.limit = this.live; return; } // så mange godtar tjeneren
    this.limit = MOST;
    if (!this.taken || e.status === 200 || e.status === 416) return this.end('interrupted'); // går ikke med på deler, eller filen er endret
    const next = WAITS[this.tries++], wait = next && Math.max(next, e.wait || 0);
    if (!wait || wait > 60 || [401, 403, 404, 410].includes(e.status)) { this.pause(); this.stuck = true; return this.emit('stuck'); }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.step(), wait * 1000);
  }

  halt() {
    this.round++;
    clearTimeout(this.timer);
    this.stop?.abort();
    for (const p of this.parts) if (p.live) { const l = p.live; p.live = null; this.drop(l); }
  }
  pause() { if (this.state === 'running') { this.state = 'paused'; this.halt(); } }
  resume() {
    if (this.state !== 'paused') return;
    Object.assign(this, { state: 'running', stuck: false, tries: 0, limit: MOST });
    this.step();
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
  /** `sent(url)` gir hodene motoren ba om filen med, eller ingenting. `wanted()` sier om deling er slått på. */
  constructor(item, file, { sent, wanted }) {
    super();
    Object.assign(this, { item, file, sent, wanted, parts: null, own: false, marks: [], tries: 0, stuck: false });
    item.on('updated', (_, state) => {
      if (this.own || this.over) return;
      if (state === 'interrupted' && !item.isPaused()) this.again();
      this.tell();
    });
    this.gone = new Promise((ok) => item.once('done', (_, state) => { ok(); if (!this.own) { this.parts?.end('cancelled'); this.finish(state); } }));
    this.clock = setInterval(() => { if (this.own && !this.isPaused()) this.tell(); }, 500);
  }

  isPaused() { return this.own ? this.parts.state === 'paused' : this.stuck || this.item.isPaused(); }
  getReceivedBytes() { return this.own ? this.parts.got : this.last ?? this.item.getReceivedBytes(); }
  getTotalBytes() { return this.own ? this.parts.total : this.item.getTotalBytes(); }
  get isStuck() { return this.own ? !!this.parts.stuck : this.stuck; }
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
    this.look = setTimeout(() => this.split(got), LOOK);
  }

  split(before) {
    const { item } = this, url = item.getURL(), total = item.getTotalBytes(), got = item.getReceivedBytes();
    if (this.over || this.parts || item.isPaused() || !this.wanted() || total < WORTH || (total - got) / Math.max(1, got - before) * (LOOK / 1000) < LEFT) return;
    const headers = this.sent(url);
    if (!headers) return;
    const parts = this.parts = new Parts({ url, headers, total, etag: item.getETag(), modified: item.getLastModifiedTime(), file: this.file });
    parts.once('taken', () => { if (this.over) return; this.own = true; this.marks = []; item.cancel(); this.tell(); });
    parts.on('stuck', () => this.tell());
    parts.once('done', async (state) => {
      if (!this.own || this.parts !== parts) return; // tjeneren ville ikke, og den vanlige nedlastingen går som før
      await this.gone; // motoren sletter sin egen, halve fil
      if (state === 'completed') try { await fs.promises.rename(parts.temp, this.file); } catch { await fs.promises.rm(parts.temp, { force: true }).catch(() => {}); state = 'interrupted'; }
      this.finish(state);
    });
  }

  /** Nettet falt ut under en vanlig nedlasting. */
  again() {
    if (this.timer || this.stuck) return;
    const wait = WAITS[this.tries++];
    if (!wait) { this.stuck = true; return; }
    this.timer = setTimeout(() => { this.timer = null; if (!this.over && !this.own && !this.item.isPaused()) this.item.resume(); }, wait * 1000);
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
  }
  resume() {
    this.marks = [];
    if (this.own) return this.parts.resume();
    this.tries = 0;
    this.stuck = false;
    this.item.resume();
    this.begin();
  }
  cancel() { if (this.own) this.parts.end('cancelled'); else this.item.cancel(); }
  /** Når Nattugle lukkes med en gang. */
  tidy() { if (this.parts?.temp) { this.parts.halt(); try { fs.rmSync(this.parts.temp, { force: true }); } catch {} } }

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

module.exports = { Download };
