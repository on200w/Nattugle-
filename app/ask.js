'use strict';
const { tr } = require('./lang');
// Spørsmål og beskjeder som må besvares. De tegnes av box.js i Nattugles egen stil, og vises én om gangen.

/** Så lenge etter at boksen kom frem, regnes ikke et ja. Da kan ingen lure brukeren til å klikke der den dukker opp. */
const CALM = 400;

/** `ui`: { active(): fanen som vises, changed(): kalles når en annen boks skal vises } */
module.exports = (ui) => {
  let list = [], nextId = 1, last = null;

  /** Boksen som vises nå. En boks uten fane gjelder hele vinduet og går foran. */
  const now = () => list.find((b) => b.tab === undefined) || list.find((b) => b.tab === ui.active()) || null;
  function changed() {
    const b = now();
    if (b === last) return;
    last = b;
    if (b) b.since = Date.now();
    ui.changed(b);
  }
  function add(o, first) {
    // Prøvene kan svare selv der boksen ikke er det som prøves.
    const given = process.env.NATTUGLE_TEST && globalThis.nattugle?.answer?.(o);
    if (typeof given === 'boolean') return Promise.resolve({ yes: given, mute: false });
    return new Promise((done) => { list[first ? 'unshift' : 'push']({ yes: tr('Ja'), no: tr('Nei'), ...o, n: nextId++, done }); changed(); });
  }

  return {
    now, changed,
    /** Boksen gjelder hele vinduet, så ingenting annet kan brukes før den er besvart. */
    modal: () => now()?.tab === undefined && !!now(),
    /** Det box.js trenger for å tegne den. */
    shown: () => { const b = now(); return b && { n: b.n, whole: b.tab === undefined, title: b.title, text: b.text, what: b.what, yes: b.yes, no: b.no, sign: b.sign, warn: !!b.warn, mute: !!b.mute, ready: !!b.ready }; },
    /**
     * Stiller et spørsmål. Svaret er sant bare når brukeren selv valgte ja. `o`: { yes, no, sign, warn, what, first }
     * `what` er det spørsmålet gjelder, som et filnavn, og `first` går foran dem som venter.
     */
    ask: (title, text, o = {}) => add({ title, text, ...o }, o.first).then((r) => r.yes),
    /** Som `ask`, men bare for én fane. Gir { yes, mute }. Forsvinner spørsmålet før det er besvart, kommer det ikke noe svar. */
    inTab: (tab, o) => add({ ...o, tab }),
    answer(m) {
      const b = now();
      if (!b || b.n !== m.n || (m.yes && b.no && Date.now() - b.since < CALM)) return;
      list = list.filter((x) => x !== b);
      b.done({ yes: !!m.yes, mute: !!m.mute });
      changed();
    },
    /** Svarer nei på alt som gjelder hele vinduet, når arbeidsområdet låses. */
    refuse() { const all = list.filter((b) => b.tab === undefined); list = list.filter((b) => b.tab !== undefined); for (const b of all) b.done({ yes: false, mute: false }); changed(); },
    /** Fjerner spørsmålene i en fane, når siden er borte. */
    drop(tab, kind) { list = list.filter((b) => b.tab !== tab || (kind && b.kind !== kind)); changed(); },
  };
};
