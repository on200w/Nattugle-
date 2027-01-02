'use strict';
const { tr } = require('./lang');
// Menyene. `a` er handlingene i main.js.
const { app, clipboard } = require('electron');
const store = require('./store');
const { internal, isWeb } = require('./tab');
const { MAC } = require('./mac');

const { op } = store;
const line = { type: 'separator' };
const short = (s, n = 60) => { const t = s.replace(/&/g, '&&'); return [...t].length > n ? [...t].slice(0, n).join('') + '…' : t; };

module.exports = (a) => {
  /** Fast tast i en meny, skrevet slik systemet gjør det. */
  const keyed = (list) => list.map((x) => ({ ...x, ...(x.label && { label: x.label.replace(/\t((?:Ctrl|Alt)\+.+)$/, (_, k) => `\t${op('shown', { combo: k.replace(tr('Skift'), tr('Shift')) })}`) }), ...(x.submenu && { submenu: keyed(x.submenu) }) }));
  const show = MAC ? (list, ...x) => a.menu(keyed(list), ...x) : a.menu;
  /** Et menyvalg med hurtigtasten brukeren har valgt. */
  const act = (label, id, extra = {}) => ({ label: short(label) + (op('keys')[id] ? `\t${op('keys')[id]}` : ''), click: () => a.act(id), ...extra });
  /** Arbeidsområdene, hvert med sin farge. */
  const rooms = () => store.settings.rooms.map((r, i) => ({ label: short(r.name) + (i < 9 ? tr('\tAlt+{0}', i + 1) : ''), type: 'radio', checked: r.id === store.room, color: a.color(r), locked: r.shut, click: () => a.goRoom(r.id) }));
  const secret = () => (store.room === store.SECRET ? { label: tr('Lukk inkognito'), sign: 'secret', click: () => a.endSecret() } : act(tr('Åpne inkognito'), 'secret', { sign: 'secret' }));
  /** Lås nå, eller sett en lås på området som vises. */
  const lock = () => {
    const r = store.settings.rooms.find((x) => x.id === store.room);
    return !r || r.shut ? [] : [act(r.lock ? tr('Lås {0} nå', r.name) : tr('Sett PIN eller passord …'), 'lock', { sign: 'lock' })];
  };
  const check = (label, checked, click) => ({ label, type: 'checkbox', checked, click });
  /** Bokmerkene i en mappe, med mappene under som undermenyer. `from` hopper over de første løse. */
  const marks = (folder = '', from = 0, all = op('marks')) => {
    const inside = all.filter((b) => !folder || b.folder === folder || (b.folder || '').startsWith(folder + '/'));
    const names = [...new Set(inside.map((b) => b.folder || '').filter((f) => f !== folder).map((f) => f.slice(folder ? folder.length + 1 : 0).split('/')[0]))];
    const items = [
      ...names.map((n) => ({ label: short(n), submenu: marks(folder ? `${folder}/${n}` : n, 0, inside) })),
      ...inside.filter((b) => (b.folder || '') === folder).slice(from, from + 200).map((b) => ({ label: short(b.title || b.url), click: () => a.go(b.url) })),
    ];
    return items.length ? items : [{ label: tr('Ingen bokmerker ennå'), enabled: false }];
  };
  const others = (label, click) => {
    const list = store.settings.rooms.filter((r) => r.id !== store.room);
    return list.length ? [{ label, submenu: list.map((r) => ({ label: short(r.name), color: a.color(r), locked: r.shut, click: () => click(r.id) })) }] : [];
  };

  return {
    /** `folder` åpner én mappe, `from` alt som ikke fikk plass på linjen. */
    marks: ({ folder = '', from = 0 }, at) => show([...marks(folder, from), line, act(tr('Alle bokmerker'), 'bookmarks')], at),

    /** Valget av e-posttjeneste i et område som ikke har noen. Et valg åpner innloggingen med en gang. */
    mail: (at) => show([
      ...[['gmail', 'Gmail'], ['outlook', 'Outlook'], ['icloud', 'iCloud']].map(([id, label]) => ({ label, sign: 'mail', click: () => { a.set('mail', id); a.act('mail'); } })),
      { type: 'separator' },
      { label: tr('Ikke vis e-post her'), click: () => a.set('mail', '') },
    ], at),
    rooms: (at) => show([
      ...rooms(),
      ...(store.room === store.SECRET ? [{ label: tr('Inkognito'), type: 'radio', checked: true, color: '#b79bff', click: () => {} }] : []),
      line,
      secret(),
      ...lock(),
      act(tr('Nytt eller endre arbeidsområder …'), 'rooms'),
    ], at),

    mark: (i, at) => {
      const all = op('marks'), near = all.flatMap((b, n) => (b.folder ? [] : [n])), n = near.indexOf(i);
      show([
      { label: tr('Åpne i ny fane'), click: () => a.open(all[i].url) },
      ...others(tr('Åpne i arbeidsområde'), (room) => a.open(all[i].url, { room })),
      { label: tr('Legg til i favoritter'), click: () => a.addFavorite(all[i].url, all[i].title) },
      { label: tr('Flytt til venstre'), enabled: n > 0, click: () => a.marks('move_mark', { from: i, to: near[n - 1] }) },
      { label: tr('Flytt til høyre'), enabled: n + 1 < near.length, click: () => a.marks('move_mark', { from: i, to: near[n + 1] }) },
      line,
      { label: tr('Slett bokmerket'), click: () => a.marks('delete_mark', { i }) },
      ], at);
    },

    tab: (t, at) => {
      const side = store.settings.side_tabs;
      const close = (f) => a.tabs().filter((x, n) => !x.pinned && f(x, n)).forEach((x) => a.close(x.id));
      show([
        act(tr('Ny fane'), 'newtab'),
        { label: tr('Dupliser'), click: () => a.open(t.url, { opener: t }) },
        ...(t.pinned || isWeb(t.url) ? [{ label: t.pinned ? tr('Fjern fra favoritter') : tr('Legg til i favoritter'), click: () => a.pin(t) }] : []),
        { label: t.muted ? tr('Slå på lyden') : tr('Demp lyden'), click: () => t.mute(!t.muted) },
        ...(isWeb(t.url) ? others(tr('Flytt til arbeidsområde'), (room) => a.sendToRoom(t, room)) : []),
        line,
        { label: t.wc ? tr('Legg i dvale') : tr('Er i dvale'), enabled: a.canRest(t), click: () => a.rest([t]) },
        { label: tr('Legg alle andre i dvale'), enabled: a.tabs().some((x) => x !== t && a.canRest(x)), click: () => a.rest(a.tabs().filter((x) => x !== t)) },
        line,
        { label: tr('Lukk'), enabled: !t.pinned || !!t.wc, click: () => a.close(t.id) },
        { label: tr('Lukk alle andre'), click: () => { a.activate(t.id); close((x) => x !== t); } },
        { label: side ? tr('Lukk alle under') : tr('Lukk alle til høyre'), click: () => { const at = a.tabs().indexOf(t); close((_, n) => n > at); } },
        act(tr('Åpne lukket fane igjen'), 'reopen'),
        line,
        act(tr('Faner på siden'), 'sidetabs', { type: 'checkbox', checked: side }),
        ...(side ? [act(tr('Skjul fanene når de ikke brukes'), 'sidehide', { type: 'checkbox', checked: store.settings.side_hide })] : []),
      ], at);
    },

    bar: (at) => {
      const s = store.settings;
      show([
        ...op('buttons').filter(([id]) => id !== 'field' && id !== 'menu').map(([id, name]) => check(name, s.toolbar.includes(id), () => {
          const list = s.toolbar.filter((x) => x !== id);
          // Navigasjonsknapper hører hjemme før adressefeltet, resten foran menyen.
          if (!s.toolbar.includes(id)) list.splice(list.indexOf(['back', 'forward', 'reload', 'home'].includes(id) ? 'field' : 'menu'), 0, id);
          a.set('toolbar', list);
        })),
        line,
        act(tr('Bokmerkelinje'), 'marksbar', { type: 'checkbox', checked: s.marks_bar === 'always' }),
        act(tr('Faner på siden'), 'sidetabs', { type: 'checkbox', checked: s.side_tabs }),
        ...(s.side_tabs ? [act(tr('Skjul fanene når de ikke brukes'), 'sidehide', { type: 'checkbox', checked: s.side_hide })] : []),
        line,
        act(tr('Tilpass Nattugle …'), 'settings'),
      ], at);
    },

    /** Alle utvidelsene i området, fra puslespillbrikken i verktøylinjen. */
    extensions: (at) => {
      const t = a.current(), list = a.ext.buttons(t);
      show([
        ...(list.length ? list.map((x) => ({ label: short(x.name, 40), image: x.icon, sign: 'extensions', click: () => (x.active ? a.ext.click(x.id, t, { x: at.x, y: at.y - 36, w: 32, h: 32 }) : a.ext.openOptions(x.id)) })) : [{ label: tr('Ingen utvidelser ennå'), enabled: false }]),
        line,
        { label: tr('Finn utvidelser i Chrome Nettmarked'), click: () => a.open(a.ext.storeUrl()) },
        act(tr('Administrer utvidelser'), 'extensions'),
      ], at);
    },

    /** Høyreklikk på knappen til én utvidelse. */
    extension: (id, at) => {
      const x = a.ext.shown().find((y) => y.id === id);
      if (x) show([
        { label: short(x.name, 40), enabled: false }, line,
        { label: tr('Innstillinger for utvidelsen'), enabled: !!x.options, click: () => a.ext.openOptions(id) },
        { label: tr('Skjul knappen'), click: () => a.ext.pin(id, false) },
        { label: tr('Slå av'), click: () => a.ext.toggle(id, false) },
        { label: tr('Fjern …'), click: () => a.ext.askRemove(id) }, line,
        act(tr('Administrer utvidelser'), 'extensions'),
      ], at);
    },

    main: (at) => show(a.shut() ? [
      ...rooms(), line, secret(), line,
      { label: tr('Se etter ny versjon'), sign: 'update', click: () => a.checkUpdate() },
      { label: tr('Nattugle {0}, Chromium {1}', app.getVersion(), process.versions.chrome), enabled: false },
    ] : [
      // Bare det som brukes ofte, står her. Resten ligger ett trykk unna, samlet etter hva det gjelder.
      act(tr('Ny fane'), 'newtab', { sign: 'newtab' }),
      secret(),
      line,
      { label: tr('Arbeidsområder'), sign: 'rooms', submenu: [...rooms(), line, ...lock(), act(tr('Nytt eller endre …'), 'rooms')] },
      { label: tr('Bokmerker'), sign: 'marks', submenu: [...marks(), line, act(tr('Alle bokmerker'), 'bookmarks')] },
      { label: tr('Historikk'), sign: 'history', submenu: [
        act(tr('Vis historikken'), 'history', { sign: 'history' }),
        act(tr('Åpne lukket fane igjen'), 'reopen', { sign: 'reopen' }),
        line,
        { label: tr('Slett nettleserdata …'), sign: 'trash', click: () => a.clearData() },
      ] },
      act(tr('Nedlastinger'), 'downloads', { sign: 'downloads' }),
      act(tr('Passord'), 'passwords', { sign: 'key' }),
      act(tr('Utvidelser'), 'extensions', { sign: 'extensions' }),
      line,
      { label: tr('Denne siden'), sign: 'licenses', submenu: [
        { label: tr('Søk på siden\tCtrl+F'), sign: 'search', click: () => a.act('find') },
        { label: tr('Skriv ut …\tCtrl+P'), sign: 'print', click: () => a.act('print') },
        act(tr('Skjul et element på siden'), 'hide', { sign: 'hide' }),
        line,
        { label: tr('Zoom inn\tCtrl++'), sign: 'zoom', click: () => a.current()?.zoom(1) },
        { label: tr('Zoom ut\tCtrl+-'), sign: 'zoomout', click: () => a.current()?.zoom(-1) },
        { label: tr('Vanlig størrelse\tCtrl+0'), click: () => a.current()?.zoom(0) },
      ] },
      act(tr('Innstillinger'), 'settings', { sign: 'settings' }),
      ...(a.gpuOff() ? [{ label: tr('Bruk skjermkortet igjen'), sign: 'update', click: () => a.useGpu() }] : []),
      { label: tr('Om og hjelp'), sign: 'help', submenu: [
        act(tr('Nytt i Nattugle'), 'nytt', { sign: 'star' }),
        { label: tr('Meld feil eller send forslag'), sign: 'flag', click: () => a.report() },
        act(tr('Velkomstsiden'), 'welcome', { sign: 'home' }),
        line,
        { label: tr('Se etter ny versjon'), sign: 'update', click: () => a.checkUpdate() },
        { label: tr('Oppdater filterlistene nå'), sign: 'filters', click: () => a.updateFilters() },
        { label: tr('Frigjør minne nå\t{0} MB i bruk', a.memory()), sign: 'moon', enabled: a.idle().length > 0, click: () => a.free() },
        line,
        { label: tr('Lisenser'), sign: 'licenses', click: () => a.licenses() },
        { label: tr('Nattugle {0}, Chromium {1}', app.getVersion(), process.versions.chrome), enabled: false },
      ] },
    ], at),

    shield: (t, at) => {
      if (!isWeb(t.url)) return;
      const url = t.url, { site, root, off } = op('site', { url }), s = store.settings;
      const flip = (list, reload) => () => { op('flip', { list, url }); a.settingsChanged(); if (reload && t.wc) t.move(() => t.wc.reload()); };
      show([
        { label: off ? tr('Blokkering er av på {0}', site) : tr('{0} blokkert på denne siden', t.blocked), enabled: false },
        ...[...t.hosts].sort((x, y) => y[1] - x[1]).slice(0, 12).map(([h, n]) => ({ label: `${h}\t${n}`, enabled: s.geek_requests, click: () => a.traffic(t, h) })),
        ...(s.geek_requests && t.log.length ? [{ label: tr('Vis alt som er blokkert'), click: () => a.traffic(t) }] : []),
        line,
        act(off ? tr('Slå på blokkering på {0}', site) : tr('Slå av blokkering på {0}', site), 'shield'),
        ...(s.forget_sites ? [check(tr('Husk meg på {0}', root), s.keep.includes(root), flip('keep'))] : []),
        ...(s.fingerprint ? [check(tr('Gjør {0}-en vanskelig å kjenne igjen her', MAC ? 'Mac' : 'PC'), !s.fingerprint_off.includes(root), flip('fingerprint_off', true))] : []),
        line,
        act(tr('Skjul et element på siden'), 'hide'),
      ], at);
    },

    /** Høyreklikk på en nettside. */
    page: (t, p, at) => {
      const wc = t.wc, items = [], can = p.editFlags, nav = wc.navigationHistory, mail = store.isMail(t.room);
      const group = (...x) => { if (x.length) items.push(...(items.length ? [line] : []), ...x); };
      if (p.linkURL && !internal(p.linkURL)) {
        group(...(isWeb(p.linkURL) ? [{ label: tr('Åpne lenken i ny fane'), click: () => a.open(p.linkURL, { opener: t, background: true }) }, ...(t.room === store.SECRET ? [] : [{ label: tr('Åpne lenken i inkognito'), click: () => a.openSecret(p.linkURL) }]), ...others(tr('Åpne lenken i arbeidsområde'), (room) => a.open(p.linkURL, { room }))] : []),
          { label: tr('Kopier lenken'), click: () => clipboard.writeText(p.linkURL) },
          ...(isWeb(p.linkURL) ? [{ label: tr('Last ned det lenken peker til'), click: () => wc.downloadURL(p.linkURL) }] : []));
      }
      if (p.mediaType === 'image' && p.srcURL) {
        group(...(isWeb(p.srcURL) ? [{ label: tr('Åpne bildet i ny fane'), click: () => a.open(p.srcURL, { opener: t, background: true }) }] : []),
          { label: tr('Kopier bildet'), click: () => wc.copyImageAt(p.x, p.y) }, { label: tr('Lagre bildet'), click: () => wc.downloadURL(p.srcURL) });
      }
      if (p.misspelledWord) group(...(p.dictionarySuggestions.length ? p.dictionarySuggestions.map((w) => ({ label: w, click: () => wc.replaceMisspelling(w) })) : [{ label: tr('Ingen forslag'), enabled: false }]));
      if (p.isEditable) {
        group({ label: tr('Angre\tCtrl+Z'), enabled: can.canUndo, click: () => wc.undo() }, { label: tr('Klipp ut\tCtrl+X'), enabled: can.canCut, click: () => wc.cut() },
          { label: tr('Kopier\tCtrl+C'), enabled: can.canCopy, click: () => wc.copy() }, { label: tr('Lim inn\tCtrl+V'), enabled: can.canPaste, click: () => wc.paste() },
          { label: tr('Lim inn som ren tekst\tCtrl+Skift+V'), enabled: can.canPaste, click: () => wc.pasteAndMatchStyle() }, { label: tr('Merk alt\tCtrl+A'), click: () => wc.selectAll() });
      } else if (p.selectionText.trim()) {
        const q = p.selectionText.trim();
        group({ label: tr('Kopier\tCtrl+C'), click: () => wc.copy() }, { label: tr('Søk etter «{0}»', short(q, 30)), click: () => a.open(op('resolve', { q: `${q} ` }), { opener: t }) });
      }
      if (!items.length) {
        group({ label: tr('Tilbake'), enabled: nav.canGoBack(), click: () => (mail ? nav.goBack() : a.act('back')) }, { label: tr('Frem'), enabled: nav.canGoForward(), click: () => (mail ? nav.goForward() : a.act('forward')) }, mail ? { label: tr('Last på nytt'), click: () => wc.reload() } : act(tr('Last på nytt'), 'reload'));
        if (!internal(t.url) && !mail) group({ label: tr('Lagre siden …'), click: () => a.savePage(t) }, { label: tr('Skriv ut …'), click: () => a.act('print') });
      }
      // Det utvidelsene har lagt til for det brukeren klikket på
      const own = (x) => (x.type === 'separator' ? line : { label: short(x.label), enabled: x.enabled, checked: x.checked, ...(x.type === 'checkbox' || x.type === 'radio' ? { type: x.type } : {}), ...(x.icon && !x.icon.isEmpty() ? { image: x.icon.resize({ width: 32 }).toDataURL() } : {}), ...(x.submenu ? { submenu: x.submenu.items.map(own) } : { click: () => x.click() }) });
      if (!mail) group(...a.ext.menu(t, p).filter((x) => x.visible).map(own));
      if (!internal(t.url)) group(...(mail ? [] : [act(tr('Skjul et element på siden'), 'hide')]), { label: tr('Undersøk'), click: () => wc.inspectElement(p.x, p.y) });
      show(items, at);
    },

    /** Høyreklikk i adressefeltet. */
    field: (p) => {
      const wc = a.ui(), can = p.editFlags;
      show([
        { label: tr('Klipp ut'), enabled: can.canCut, click: () => wc.cut() }, { label: tr('Kopier'), enabled: can.canCopy, click: () => wc.copy() }, { label: tr('Lim inn'), enabled: can.canPaste, click: () => wc.paste() },
        { label: tr('Lim inn og gå'), enabled: can.canPaste, click: async () => a.go(await clipboard.readText()) }, { label: tr('Merk alt'), click: () => wc.selectAll() },
      ], { x: p.x, y: p.y, flip: p.x });
    },
  };
};
