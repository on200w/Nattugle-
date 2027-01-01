'use strict';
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
  const keyed = (list) => list.map((x) => ({ ...x, ...(x.label && { label: x.label.replace(/\t((?:Ctrl|Alt)\+.+)$/, (_, k) => `\t${op('shown', { combo: k.replace('Skift', 'Shift') })}`) }), ...(x.submenu && { submenu: keyed(x.submenu) }) }));
  const show = MAC ? (list, ...x) => a.menu(keyed(list), ...x) : a.menu;
  /** Et menyvalg med hurtigtasten brukeren har valgt. */
  const act = (label, id, extra = {}) => ({ label: short(label) + (op('keys')[id] ? `\t${op('keys')[id]}` : ''), click: () => a.act(id), ...extra });
  /** Arbeidsområdene, hvert med sin farge. */
  const rooms = () => store.settings.rooms.map((r, i) => ({ label: short(r.name) + (i < 9 ? `\tAlt+${i + 1}` : ''), type: 'radio', checked: r.id === store.room, color: a.color(r), locked: r.shut, click: () => a.goRoom(r.id) }));
  const secret = () => (store.room === store.SECRET ? { label: 'Lukk inkognito', sign: 'secret', click: () => a.endSecret() } : act('Åpne inkognito', 'secret', { sign: 'secret' }));
  /** Lås nå, eller sett en lås på området som vises. */
  const lock = () => {
    const r = store.settings.rooms.find((x) => x.id === store.room);
    return !r || r.shut ? [] : [act(r.lock ? `Lås ${r.name} nå` : 'Sett PIN eller passord …', 'lock', { sign: 'lock' })];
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
    return items.length ? items : [{ label: 'Ingen bokmerker ennå', enabled: false }];
  };
  const others = (label, click) => {
    const list = store.settings.rooms.filter((r) => r.id !== store.room);
    return list.length ? [{ label, submenu: list.map((r) => ({ label: short(r.name), color: a.color(r), locked: r.shut, click: () => click(r.id) })) }] : [];
  };

  return {
    /** `folder` åpner én mappe, `from` alt som ikke fikk plass på linjen. */
    marks: ({ folder = '', from = 0 }, at) => show([...marks(folder, from), line, act('Alle bokmerker', 'bookmarks')], at),

    rooms: (at) => show([
      ...rooms(),
      ...(store.room === store.SECRET ? [{ label: 'Inkognito', type: 'radio', checked: true, color: '#b79bff', click: () => {} }] : []),
      line,
      secret(),
      ...lock(),
      act('Nytt eller endre arbeidsområder …', 'rooms'),
    ], at),

    mark: (i, at) => {
      const all = op('marks'), near = all.flatMap((b, n) => (b.folder ? [] : [n])), n = near.indexOf(i);
      show([
      { label: 'Åpne i ny fane', click: () => a.open(all[i].url) },
      ...others('Åpne i arbeidsområde', (room) => a.open(all[i].url, { room })),
      { label: 'Legg til i favoritter', click: () => a.addFavorite(all[i].url, all[i].title) },
      { label: 'Flytt til venstre', enabled: n > 0, click: () => a.marks('move_mark', { from: i, to: near[n - 1] }) },
      { label: 'Flytt til høyre', enabled: n + 1 < near.length, click: () => a.marks('move_mark', { from: i, to: near[n + 1] }) },
      line,
      { label: 'Slett bokmerket', click: () => a.marks('delete_mark', { i }) },
      ], at);
    },

    tab: (t, at) => {
      const side = store.settings.side_tabs;
      const close = (f) => a.tabs().filter((x, n) => !x.pinned && f(x, n)).forEach((x) => a.close(x.id));
      show([
        act('Ny fane', 'newtab'),
        { label: 'Dupliser', click: () => a.open(t.url, { opener: t }) },
        ...(t.pinned || isWeb(t.url) ? [{ label: t.pinned ? 'Fjern fra favoritter' : 'Legg til i favoritter', click: () => a.pin(t) }] : []),
        { label: t.muted ? 'Slå på lyden' : 'Demp lyden', click: () => t.mute(!t.muted) },
        ...(isWeb(t.url) ? others('Flytt til arbeidsområde', (room) => a.sendToRoom(t, room)) : []),
        line,
        { label: t.wc ? 'Legg i dvale' : 'Er i dvale', enabled: a.canRest(t), click: () => a.rest([t]) },
        { label: 'Legg alle andre i dvale', enabled: a.tabs().some((x) => x !== t && a.canRest(x)), click: () => a.rest(a.tabs().filter((x) => x !== t)) },
        line,
        { label: 'Lukk', enabled: !t.pinned || !!t.wc, click: () => a.close(t.id) },
        { label: 'Lukk alle andre', click: () => { a.activate(t.id); close((x) => x !== t); } },
        { label: side ? 'Lukk alle under' : 'Lukk alle til høyre', click: () => { const at = a.tabs().indexOf(t); close((_, n) => n > at); } },
        act('Åpne lukket fane igjen', 'reopen'),
        line,
        act('Faner på siden', 'sidetabs', { type: 'checkbox', checked: side }),
        ...(side ? [act('Skjul fanene når de ikke brukes', 'sidehide', { type: 'checkbox', checked: store.settings.side_hide })] : []),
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
        act('Bokmerkelinje', 'marksbar', { type: 'checkbox', checked: s.marks_bar === 'always' }),
        act('Faner på siden', 'sidetabs', { type: 'checkbox', checked: s.side_tabs }),
        ...(s.side_tabs ? [act('Skjul fanene når de ikke brukes', 'sidehide', { type: 'checkbox', checked: s.side_hide })] : []),
        line,
        act('Tilpass Nattugle …', 'settings'),
      ], at);
    },

    /** Alle utvidelsene i området, fra puslespillbrikken i verktøylinjen. */
    extensions: (at) => {
      const t = a.current(), list = a.ext.buttons(t);
      show([
        ...(list.length ? list.map((x) => ({ label: short(x.name, 40), image: x.icon, sign: 'extensions', click: () => (x.active ? a.ext.click(x.id, t, { x: at.x, y: at.y - 36, w: 32, h: 32 }) : a.ext.openOptions(x.id)) })) : [{ label: 'Ingen utvidelser ennå', enabled: false }]),
        line,
        { label: 'Finn utvidelser i Chrome Nettmarked', click: () => a.open(a.ext.storeUrl()) },
        act('Administrer utvidelser', 'extensions'),
      ], at);
    },

    /** Høyreklikk på knappen til én utvidelse. */
    extension: (id, at) => {
      const x = a.ext.shown().find((y) => y.id === id);
      if (x) show([
        { label: short(x.name, 40), enabled: false }, line,
        { label: 'Innstillinger for utvidelsen', enabled: !!x.options, click: () => a.ext.openOptions(id) },
        { label: 'Skjul knappen', click: () => a.ext.pin(id, false) },
        { label: 'Slå av', click: () => a.ext.toggle(id, false) },
        { label: 'Fjern …', click: () => a.ext.askRemove(id) }, line,
        act('Administrer utvidelser', 'extensions'),
      ], at);
    },

    main: (at) => show(a.shut() ? [
      ...rooms(), line, secret(), line,
      { label: 'Se etter ny versjon', sign: 'update', click: () => a.checkUpdate() },
      { label: `Nattugle ${app.getVersion()}, Chromium ${process.versions.chrome}`, enabled: false },
    ] : [
      // Bare det som brukes ofte, står her. Resten ligger ett trykk unna, samlet etter hva det gjelder.
      act('Ny fane', 'newtab', { sign: 'newtab' }),
      secret(),
      line,
      { label: 'Arbeidsområder', sign: 'rooms', submenu: [...rooms(), line, ...lock(), act('Nytt eller endre …', 'rooms')] },
      { label: 'Bokmerker', sign: 'marks', submenu: [...marks(), line, act('Alle bokmerker', 'bookmarks')] },
      { label: 'Historikk', sign: 'history', submenu: [
        act('Vis historikken', 'history', { sign: 'history' }),
        act('Åpne lukket fane igjen', 'reopen', { sign: 'reopen' }),
        line,
        { label: 'Slett nettleserdata …', sign: 'trash', click: () => a.clearData() },
      ] },
      act('Nedlastinger', 'downloads', { sign: 'downloads' }),
      act('Passord', 'passwords', { sign: 'key' }),
      act('Utvidelser', 'extensions', { sign: 'extensions' }),
      line,
      { label: 'Denne siden', sign: 'licenses', submenu: [
        { label: 'Søk på siden\tCtrl+F', sign: 'search', click: () => a.act('find') },
        { label: 'Skriv ut …\tCtrl+P', sign: 'print', click: () => a.act('print') },
        act('Skjul et element på siden', 'hide', { sign: 'hide' }),
        line,
        { label: 'Zoom inn\tCtrl++', sign: 'zoom', click: () => a.current()?.zoom(1) },
        { label: 'Zoom ut\tCtrl+-', sign: 'zoomout', click: () => a.current()?.zoom(-1) },
        { label: 'Vanlig størrelse\tCtrl+0', click: () => a.current()?.zoom(0) },
      ] },
      act('Innstillinger', 'settings', { sign: 'settings' }),
      ...(a.gpuOff() ? [{ label: 'Bruk skjermkortet igjen', sign: 'update', click: () => a.useGpu() }] : []),
      { label: 'Om og hjelp', sign: 'help', submenu: [
        act('Nytt i Nattugle', 'nytt', { sign: 'star' }),
        { label: 'Meld feil eller send forslag', sign: 'flag', click: () => a.report() },
        act('Velkomstsiden', 'welcome', { sign: 'home' }),
        line,
        { label: 'Se etter ny versjon', sign: 'update', click: () => a.checkUpdate() },
        { label: 'Oppdater filterlistene nå', sign: 'filters', click: () => a.updateFilters() },
        { label: `Frigjør minne nå\t${a.memory()} MB i bruk`, sign: 'moon', enabled: a.idle().length > 0, click: () => a.free() },
        line,
        { label: 'Lisenser', sign: 'licenses', click: () => a.licenses() },
        { label: `Nattugle ${app.getVersion()}, Chromium ${process.versions.chrome}`, enabled: false },
      ] },
    ], at),

    shield: (t, at) => {
      if (!isWeb(t.url)) return;
      const url = t.url, { site, root, off } = op('site', { url }), s = store.settings;
      const flip = (list, reload) => () => { op('flip', { list, url }); a.settingsChanged(); if (reload && t.wc) t.move(() => t.wc.reload()); };
      show([
        { label: off ? `Blokkering er av på ${site}` : `${t.blocked} blokkert på denne siden`, enabled: false },
        ...[...t.hosts].sort((x, y) => y[1] - x[1]).slice(0, 12).map(([h, n]) => ({ label: `${h}\t${n}`, enabled: false })),
        line,
        act(off ? `Slå på blokkering på ${site}` : `Slå av blokkering på ${site}`, 'shield'),
        ...(s.forget_sites ? [check(`Husk meg på ${root}`, s.keep.includes(root), flip('keep'))] : []),
        ...(s.fingerprint ? [check(`Gjør ${MAC ? 'Mac' : 'PC'}-en vanskelig å kjenne igjen her`, !s.fingerprint_off.includes(root), flip('fingerprint_off', true))] : []),
        line,
        act('Skjul et element på siden', 'hide'),
      ], at);
    },

    /** Høyreklikk på en nettside. */
    page: (t, p, at) => {
      const wc = t.wc, items = [], can = p.editFlags, nav = wc.navigationHistory, mail = t.room === store.MAIL;
      const group = (...x) => { if (x.length) items.push(...(items.length ? [line] : []), ...x); };
      if (p.linkURL && !internal(p.linkURL)) {
        group(...(isWeb(p.linkURL) ? [{ label: 'Åpne lenken i ny fane', click: () => a.open(p.linkURL, { opener: t, background: true }) }, ...(t.room === store.SECRET ? [] : [{ label: 'Åpne lenken i inkognito', click: () => a.openSecret(p.linkURL) }]), ...others('Åpne lenken i arbeidsområde', (room) => a.open(p.linkURL, { room }))] : []),
          { label: 'Kopier lenken', click: () => clipboard.writeText(p.linkURL) },
          ...(isWeb(p.linkURL) ? [{ label: 'Last ned det lenken peker til', click: () => wc.downloadURL(p.linkURL) }] : []));
      }
      if (p.mediaType === 'image' && p.srcURL) {
        group(...(isWeb(p.srcURL) ? [{ label: 'Åpne bildet i ny fane', click: () => a.open(p.srcURL, { opener: t, background: true }) }] : []),
          { label: 'Kopier bildet', click: () => wc.copyImageAt(p.x, p.y) }, { label: 'Lagre bildet', click: () => wc.downloadURL(p.srcURL) });
      }
      if (p.misspelledWord) group(...(p.dictionarySuggestions.length ? p.dictionarySuggestions.map((w) => ({ label: w, click: () => wc.replaceMisspelling(w) })) : [{ label: 'Ingen forslag', enabled: false }]));
      if (p.isEditable) {
        group({ label: 'Angre\tCtrl+Z', enabled: can.canUndo, click: () => wc.undo() }, { label: 'Klipp ut\tCtrl+X', enabled: can.canCut, click: () => wc.cut() },
          { label: 'Kopier\tCtrl+C', enabled: can.canCopy, click: () => wc.copy() }, { label: 'Lim inn\tCtrl+V', enabled: can.canPaste, click: () => wc.paste() },
          { label: 'Lim inn som ren tekst\tCtrl+Skift+V', enabled: can.canPaste, click: () => wc.pasteAndMatchStyle() }, { label: 'Merk alt\tCtrl+A', click: () => wc.selectAll() });
      } else if (p.selectionText.trim()) {
        const q = p.selectionText.trim();
        group({ label: 'Kopier\tCtrl+C', click: () => wc.copy() }, { label: `Søk etter «${short(q, 30)}»`, click: () => a.open(op('resolve', { q: `${q} ` }), { opener: t }) });
      }
      if (!items.length) {
        group({ label: 'Tilbake', enabled: nav.canGoBack(), click: () => (mail ? nav.goBack() : a.act('back')) }, { label: 'Frem', enabled: nav.canGoForward(), click: () => (mail ? nav.goForward() : a.act('forward')) }, mail ? { label: 'Last på nytt', click: () => wc.reload() } : act('Last på nytt', 'reload'));
        if (!internal(t.url) && !mail) group({ label: 'Lagre siden …', click: () => a.savePage(t) }, { label: 'Skriv ut …', click: () => a.act('print') });
      }
      // Det utvidelsene har lagt til for det brukeren klikket på
      const own = (x) => (x.type === 'separator' ? line : { label: short(x.label), enabled: x.enabled, checked: x.checked, ...(x.type === 'checkbox' || x.type === 'radio' ? { type: x.type } : {}), ...(x.icon && !x.icon.isEmpty() ? { image: x.icon.resize({ width: 32 }).toDataURL() } : {}), ...(x.submenu ? { submenu: x.submenu.items.map(own) } : { click: () => x.click() }) });
      if (!mail) group(...a.ext.menu(t, p).filter((x) => x.visible).map(own));
      if (!internal(t.url)) group(...(mail ? [] : [act('Skjul et element på siden', 'hide')]), { label: 'Undersøk', click: () => wc.inspectElement(p.x, p.y) });
      show(items, at);
    },

    /** Høyreklikk i adressefeltet. */
    field: (p) => {
      const wc = a.ui(), can = p.editFlags;
      show([
        { label: 'Klipp ut', enabled: can.canCut, click: () => wc.cut() }, { label: 'Kopier', enabled: can.canCopy, click: () => wc.copy() }, { label: 'Lim inn', enabled: can.canPaste, click: () => wc.paste() },
        { label: 'Lim inn og gå', enabled: can.canPaste, click: () => a.go(clipboard.readText()) }, { label: 'Merk alt', click: () => wc.selectAll() },
      ], { x: p.x, y: p.y, flip: p.x });
    },
  };
};
