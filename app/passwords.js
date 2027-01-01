'use strict';
const { tr } = require('./lang');
// Lagrede passord, hvert arbeidsområde for seg. Filen er kryptert med nøkkelen Windows har for brukeren (DPAPI, eller nøkkelringen på Mac),
// så en annen bruker eller en annen PC ikke kan lese den. Passordene er aldri med i innstillingene eller i loggen.
const crypto = require('node:crypto');
const fs = require('node:fs');
const electron = require('electron');
const mac = require('./mac');
const { SECRET } = require('./store'); // inkognito: der lagres ingenting

const safeStorage = mac.MAC ? mac.safeStorage() : electron.safeStorage;

const originOf = (u) => { try { const { origin, protocol } = new URL(u); return /^https?:$/.test(protocol) ? origin : ''; } catch { return ''; } };
/** En adresse brukeren har skrevet eller hentet fra en fil. Uten https:// foran menes det. */
const cleanOrigin = (u) => originOf(/^[a-z]+:\/\//i.test(u.trim()) ? u.trim() : `https://${u.trim()}`);

module.exports = (file) => {
  let data = { list: [], never: [] }; // list: { id, room, origin, user, password, time }, never: { room, origin }
  let ready = false, broken = false, writing = Promise.resolve();

  const save = () => {
    const text = JSON.stringify(data);
    // Skriver ved siden av og bytter navn, én gang om gangen, så en krasj aldri gir en halv fil.
    return (writing = writing.then(async () => { fs.writeFileSync(file + '.tmp', await safeStorage.encryptStringAsync(text), { mode: 0o600 }); fs.renameSync(file + '.tmp', file); }).catch((e) => console.error(tr('Passordene kunne ikke lagres:'), e.message)));
  };
  const find = (room, id) => data.list.find((x) => x.room === room && x.id === id);
  const usable = () => ready && !broken;

  return {
    async start() {
      ready = await safeStorage.isAsyncEncryptionAvailable().catch((e) => { console.error(tr('Nøkkelen til passordene:'), e.message); return false; });
      if (!ready || !fs.existsSync(file)) return;
      try {
        const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(fs.readFileSync(file));
        data = JSON.parse(result);
        if (shouldReEncrypt) save();
      } catch (e) {
        // Filen kan komme fra en annen PC eller en annen Windows-bruker. Den blir liggende, og ingenting skrives over den.
        broken = true;
        console.error(tr('Passordene kunne ikke leses:'), e.message);
      }
    },
    state: () => (broken ? 'broken' : ready ? 'ok' : 'off'),
    done: () => writing,

    /** Kontoene på nøyaktig dette opphavet, den sist brukte først. */
    match: (room, origin) => (usable() ? data.list.filter((x) => x.room === room && x.origin === origin).sort((a, b) => b.time - a.time) : []),
    /** Hva Nattugle skal spørre om etter en innlogging: 'new', 'update' eller ingenting. */
    question(room, origin, user, password) {
      if (room === SECRET || !usable() || !password || data.never.some((x) => x.room === room && x.origin === origin)) return '';
      const mine = data.list.filter((x) => x.room === room && x.origin === origin), same = mine.find((x) => x.user === user);
      if (same) return same.password === password ? '' : 'update';
      return !user && mine.some((x) => x.password === password) ? '' : 'new';
    },
    put(room, origin, user, password) {
      if (room === SECRET) return;
      if (!usable() || !origin || !password) return null;
      let x = data.list.find((y) => y.room === room && y.origin === origin && y.user === user);
      if (x) Object.assign(x, { password, time: Date.now() }); else data.list.push(x = { id: crypto.randomUUID(), room, origin, user, password, time: Date.now() });
      data.never = data.never.filter((y) => y.room !== room || y.origin !== origin);
      save();
      return x;
    },
    /** Endrer ett passord, også adressen og brukernavnet. */
    edit(room, id, url, user, password) {
      const x = find(room, id), origin = cleanOrigin(url);
      if (!usable() || !x || !origin || !password) return false;
      data.list = data.list.filter((y) => y === x || y.room !== room || y.origin !== origin || y.user !== user);
      Object.assign(x, { origin, user, password });
      save();
      return true;
    },
    used(room, id) { const x = find(room, id); if (x) { x.time = Date.now(); save(); } },
    get: find,
    remove(room, id) { data.list = data.list.filter((x) => x.room !== room || x.id !== id); save(); },
    never(room, origin, on = true) { if (room === SECRET) return; data.never = data.never.filter((x) => x.room !== room || x.origin !== origin); if (on) data.never.push({ room, origin }); if (usable()) save(); },
    removeRoom(room) { if (![...data.list, ...data.never].some((x) => x.room === room)) return; data.list = data.list.filter((x) => x.room !== room); data.never = data.never.filter((x) => x.room !== room); save(); },
    /** Tar inn en liste fra en annen nettleser. Det som er lagret fra før, blir ikke endret. */
    add(room, list) {
      if (room === SECRET) return 0;
      if (!usable()) return 0;
      let n = 0;
      for (const { url, user, password } of list.slice(0, 20000)) {
        const origin = cleanOrigin(String(url || '')), u = String(user || ''), p = String(password || '');
        if (!origin || !p || data.list.some((x) => x.room === room && x.origin === origin && x.user === u)) continue;
        data.list.push({ id: crypto.randomUUID(), room, origin, user: u, password: p, time: 0 });
        n++;
      }
      if (n) save();
      return n;
    },
    all: (room) => ({ state: broken ? 'broken' : ready ? 'ok' : 'off', list: data.list.filter((x) => x.room === room).map(({ id, origin, user }) => ({ id, origin, user })), never: data.never.filter((x) => x.room === room).map((x) => x.origin) }),
    csv(room) {
      const q = (s) => `"${s.replaceAll('"', '""')}"`;
      return ['name,url,username,password', ...data.list.filter((x) => x.room === room).map((x) => [new URL(x.origin).hostname, x.origin, x.user, x.password].map(q).join())].join('\r\n') + '\r\n';
    },
    /** Et sterkt passord uten tegn som er lette å forveksle. */
    strong() {
      const sets = ['abcdefghijkmnpqrstuvwxyz', 'ABCDEFGHJKLMNPQRSTUVWXYZ', '23456789', '-_.!'], all = sets.slice(0, 3).join(''), pick = (s) => s[crypto.randomInt(s.length)];
      const out = [...sets.map(pick), ...Array.from({ length: 14 }, () => pick(all))];
      for (let i = out.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
      return out.join('');
    },
  };
};
