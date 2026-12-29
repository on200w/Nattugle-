'use strict';
// PIN eller passord på et arbeidsområde. Bare en saltet, treg kontrollverdi (scrypt) lagres, og den ligger i kjernen.
// Låsen styrer hva Nattugle viser. Den krypterer ikke dataene på disken.
const { scrypt, randomBytes, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');
const { op } = require('./store');

const derive = (code, salt, N, r, p, n) => promisify(scrypt)(code.normalize('NFC'), salt, n, { N, r, p, maxmem: 256 * N * r });
const COST = [32768, 8, 1];
const FREE = 4; // så mange feil før det blir ventetid
const WAITS = [30, 60, 300, 900, 3600]; // sekunder, lenger for hvert feil forsøk

const get = (id) => op('lock_get', { id }) || { lock: '', tries: 0, tried: 0 };

/** Så mange millisekunder til neste forsøk. */
function wait(id) {
  const { tries, tried } = get(id), now = Date.now(), ms = tries > FREE ? 1000 * WAITS[Math.min(tries - FREE, WAITS.length) - 1] : 0;
  // Er klokken på maskinen stilt tilbake, begynner ventetiden på nytt i stedet for å vare til den er innhentet.
  if (ms && tried > now) op('lock_tried', { id, tries, time: now });
  return ms ? Math.max(0, Math.min(ms, tried + ms - now)) : 0;
}

/** `save` skriver til disken, så ventetiden også gjelder etter en omstart. */
module.exports = (save) => {
  let checking = false;
  return {
    wait,
    valid: (code) => typeof code === 'string' && [...code].length >= 4 && code.length <= 200,
    async make(code) {
      const salt = randomBytes(16);
      return [/^\d+$/.test(code) ? 'pin' : 'passord', 'scrypt', ...COST, salt.toString('base64'), (await derive(code, salt, ...COST, 32)).toString('base64')].join(' ');
    },
    /** Er koden riktig? Forsøket telles før det prøves, så det ikke hjelper å avslutte Nattugle underveis. */
    async check(id, code) {
      if (checking || wait(id) || typeof code !== 'string' || !code || code.length > 200) return false;
      const { lock, tries } = get(id), [, how, N, r, p, salt, want] = lock.split(' ');
      if (how !== 'scrypt') return false;
      checking = true;
      try {
        op('lock_tried', { id, tries: tries + 1, time: Date.now() });
        save();
        const right = Buffer.from(want, 'base64'), ok = right.length === 32 && timingSafeEqual(await derive(code, Buffer.from(salt, 'base64'), +N, +r, +p, 32), right);
        if (ok) { op('lock_tried', { id, tries: 0, time: 0 }); save(); }
        return ok;
      } finally { checking = false; }
    },
  };
};
