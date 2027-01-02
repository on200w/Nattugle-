'use strict';
const WORDS = window.app.words();
const tr = (s, ...a) => String(WORDS[s] ?? s).replace(/\{(\d)\}/g, (all, i) => (i < a.length ? a[i] : all));
// Den faste teksten i ui.html.
for (const e of document.querySelectorAll('body *')) {
  for (const a of ['aria-label', 'placeholder', 'title']) if (e.hasAttribute(a)) e.setAttribute(a, tr(e.getAttribute(a)));
  for (const n of e.childNodes) if (n.nodeType === 3 && n.nodeValue.trim()) n.nodeValue = n.nodeValue.replace(n.nodeValue.trim(), tr(n.nodeValue.trim()));
}
if (Object.keys(WORDS).length) document.documentElement.lang = 'en';
const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const { send, suggest } = window.app;
const PATHS = {
  mail: '<rect x="2" y="3.5" width="12" height="9" rx="1.8"/><path d="m2.6 5 5.4 4 5.4-4"/>',
  back: '<path d="M13 8H3m4.5-4.5L3 8l4.5 4.5"/>', forward: '<path d="M3 8h10M8.5 3.5 13 8l-4.5 4.5"/>', reload: '<path d="M13 8a5 5 0 1 1-1.5-3.6M13 2v3h-3"/>',
  stop: '<path d="m4 4 8 8M12 4l-8 8"/>', home: '<path d="M2.5 7.5 8 3l5.5 4.5M4 6.5V13h8V6.5"/>', shield: '<path d="M8 1.8 13 3.5V8c0 3-2.2 5.2-5 6.3C5.2 13.2 3 11 3 8V3.5Z" fill="currentColor"/>',
  hide: '<path d="M2 8s2.2-4 6-4 6 4 6 4-2.2 4-6 4-6-4-6-4ZM3 13 13 3"/>', marks: '<path d="M4.5 2.5h7v11L8 10.8l-3.5 2.7Z"/>', history: '<circle cx="8" cy="8" r="5.5"/><path d="M8 5v3.2l2 1.3"/>',
  downloads: '<path d="M8 2.5v7.5M4.8 7 8 10l3.2-3M3 13.5h10"/>', newtab: '<path d="M8 3v10M3 8h10"/>', settings: '<path d="M2.5 5h6M11.5 5h2M2.5 11h2M7.5 11h6"/><circle cx="10" cy="5" r="1.5"/><circle cx="6" cy="11" r="1.5"/>',
  menu: '<path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11"/>', star: '<path d="m8 2 1.8 3.9 4.2.5-3.1 2.9.8 4.2L8 11.4l-3.7 2.1.8-4.2L2 6.4l4.2-.5Z"/>', page: '<path d="M4 2h5l3 3v9H4ZM9 2v3h3"/>',
  search: '<circle cx="7" cy="7" r="4"/><path d="m10 10 3.5 3.5"/>', clock: '<circle cx="8" cy="8" r="5.5"/><path d="M8 5v3.2l2 1.3"/>', secret: '<path d="M1.8 6.2c4-1.4 8.4-1.4 12.4 0-.2 3.8-2 5.6-4 5.6-1.2 0-1.5-1.4-2.2-1.4s-1 1.4-2.2 1.4c-2 0-3.8-1.8-4-5.6Z"/><path d="M4.6 8h1.8M9.6 8h1.8"/>', moon: '<path d="M13 9.6A5.5 5.5 0 0 1 6.4 3 5.5 5.5 0 1 0 13 9.6Z"/>', sound: '<path d="M2.5 6v4h2.5l3 2.5v-9L5 6ZM10.5 5.5a3.5 3.5 0 0 1 0 5"/>', muted: '<path d="M2.5 6v4h2.5l3 2.5v-9L5 6ZM10.5 6.2l3.5 3.6M14 6.2l-3.5 3.6"/>',
  check: '<path d="m3.5 8.5 3 3 6-7"/>', right: '<path d="m6 4 4 4-4 4"/>', rooms: '<rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1.2"/><rect x="9" y="2.5" width="4.5" height="4.5" rx="1.2"/><rect x="2.5" y="9" width="4.5" height="4.5" rx="1.2"/><rect x="9" y="9" width="4.5" height="4.5" rx="1.2"/>',
  reopen: '<path d="M3 6.5h6.5a3.5 3.5 0 0 1 0 7H6M5.8 3.5 3 6.5l2.8 3"/>', print: '<path d="M4.5 6V2.5h7V6M4.5 11.5h-2V6h11v5.5h-2M4.5 9.5h7v4h-7Z"/>', zoom: '<circle cx="7" cy="7" r="4"/><path d="m10 10 3.5 3.5M7 5.4v3.2M5.4 7h3.2"/>',
  filters: '<path d="M8 1.8 13 3.5V8c0 3-2.2 5.2-5 6.3C5.2 13.2 3 11 3 8V3.5Z"/>', trash: '<path d="M3 4.5h10M6.5 4.5v-2h3v2M4.5 4.5l.6 9h5.8l.6-9"/>', update: '<path d="M8 13V4M4.5 7.5 8 4l3.5 3.5M3 2h10"/>',
  lock: '<rect x="3.5" y="7" width="9" height="6.5" rx="1.6"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/>',
  key: '<circle cx="5.2" cy="10.8" r="2.8"/><path d="m7.3 8.7 6-6M11 5l2 2M9.2 6.8l1.4 1.4"/>', extensions: '<path d="M6 3.8a1.6 1.6 0 0 1 3.2 0v.7h2.6a.7.7 0 0 1 .7.7v2.4h-.6a1.6 1.6 0 0 0 0 3.2h.6v2a.7.7 0 0 1-.7.7H3.7a.7.7 0 0 1-.7-.7v-2.4h.6a1.5 1.5 0 0 0 0-3H3V5.200a.7.7 0 0 1 .7-.7H6Z"/>',
  tuck: '<rect x="2.5" y="3" width="11" height="10" rx="2"/><path d="M6.5 3v10"/>',
  licenses: '<path d="M4 1.8h5.5L12.5 5v9.2H4ZM9.2 2v3.2h3.1M6 8h4.5M6 10.8h4.5"/>',
  help: '<circle cx="8" cy="8" r="5.8"/><path d="M6.3 6.5a1.75 1.75 0 1 1 2.6 1.5c-.6.35-.9.7-.9 1.3M8 11.3v.1"/>', zoomout: '<circle cx="7" cy="7" r="4"/><path d="m10 10 3.5 3.5M5.3 7h3.4"/>',
  flag: '<path d="M4 14V2.5h7.5L10 5.5l1.5 3H4"/>',
  folder: '<path d="M2 4.5h4.5L8 6h6v7H2Z"/>', up: '<path d="m4 10 4-4 4 4"/>', down: '<path d="m4 6 4 4 4-4"/>', more: '<path d="m4 4 4 4-4 4M8.5 4l4 4-4 4"/>',
};
const icon = (n) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 16 16'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = PATHS[n]; return s; };
const below = (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.bottom + 4 }; };

let S = null;

// ---- faner ----

const tabs = new Map();
function makeTab(id) {
  const fav = el('span', { className: 'fav' }), name = el('span', { className: 'name' }), sound = el('button', { className: 'sound', tabIndex: -1 }), x = el('button', { className: 'x', tabIndex: -1 }, icon('stop'));
  const e = el('div', { className: 'tab', tabIndex: 0 }, fav, name, el('span', { className: 'moon' }, icon('moon')), sound, x);
  e.setAttribute('role', 'tab');
  x.setAttribute('aria-label', tr('Lukk fanen'));
  for (const b of [x, sound]) b.onpointerdown = (ev) => ev.stopPropagation();
  x.onclick = (ev) => { ev.stopPropagation(); send('close', { id }); };
  sound.onclick = (ev) => { ev.stopPropagation(); send('mute', { id }); };
  e.onkeydown = (ev) => { if (ev.key === 'Enter' || ev.key === ' ') send('tab', { id }); if (ev.key === 'Delete') send('close', { id }); };
  e.onauxclick = (ev) => { if (ev.button === 1) send('close', { id }); };
  e.oncontextmenu = (ev) => { ev.preventDefault(); ev.stopPropagation(); send('menu-tab', { id, x: ev.clientX, y: ev.clientY }); };
  e.onpointerdown = (ev) => {
    if (ev.button) return;
    send('tab', { id });
    const from = [ev.clientX, ev.clientY];
    let on = false, into = false;
    e.setPointerCapture(ev.pointerId);
    e.onpointermove = (m) => {
      if (!on && Math.hypot(m.clientX - from[0], m.clientY - from[1]) < 8) return;
      on = true;
      e.classList.add('moving');
      const area = $('#favs').getBoundingClientRect(), now = S.tabs.find((t) => t.id === id);
      into = S.set.side && now && !now.own && (now.pinned ? m.clientY > area.bottom + 12 : m.clientY >= area.top && m.clientY <= area.bottom);
      $('#favs').classList.toggle('drop', into && !now.pinned);
      const over = [...tabs].find(([k, t]) => { const r = t.e.getBoundingClientRect(); return k !== id && S.tabs.find((t) => t.id === k)?.pinned === now?.pinned && (S.set.side && now?.pinned ? m.clientX > r.left && m.clientX < r.right && m.clientY > r.top && m.clientY < r.bottom : S.set.side ? m.clientY > r.top + r.height / 4 && m.clientY < r.bottom - r.height / 4 : m.clientX > r.left + r.width / 4 && m.clientX < r.right - r.width / 4); });
      if (over) send('move', { id, to: S.tabs.findIndex((t) => t.id === over[0]) });
    };
    e.onpointerup = e.onpointercancel = () => { e.onpointermove = null; e.classList.remove('moving'); $('#favs').classList.remove('drop'); if (into) send('pin', { id }); };
  };
  return { e, fav, name, sound, shown: '' };
}

const addFav = el('button', { id: 'addfav', title: tr('Gjør siden du er på til favoritt i dette arbeidsområdet'), onclick: () => send('act', { act: 'pin' }) }, icon('star'), el('span', { textContent: tr('Legg til favoritt') }));
addFav.setAttribute('aria-label', tr('Legg til favoritt'));

function drawTabs() {
  const favs = $('#favs'), count = S.set.side ? S.tabs.filter((x) => x.pinned).length : 0;
  favs.hidden = !S.set.side;
  addFav.classList.toggle('alone', !count);
  addFav.hidden = $('#new').disabled = !!S.lock;
  if (addFav.parentNode !== favs) favs.append(addFav);
  for (const [id, t] of tabs) if (!S.tabs.some((x) => x.id === id)) { t.e.remove(); tabs.delete(id); }
  S.tabs.forEach((x, i) => {
    if (!tabs.has(x.id)) tabs.set(x.id, makeTab(x.id));
    const t = tabs.get(x.id);
    const box = i < count ? favs : $('#tabs'), at = i < count ? i : i - count;
    if (box.children[at] !== t.e) box.insertBefore(t.e, box.children[at] || null);
    const title = x.awake ? x.label : tr('{0}\nI dvale. Lastes på nytt når du åpner den.', x.label);
    if (t.name.textContent !== x.label) t.name.textContent = x.label;
    if (t.e.title !== title) t.e.title = title;
    t.e.setAttribute('aria-selected', x.id === S.active);
    t.e.classList.toggle('pinned', x.pinned);
    t.e.classList.toggle('resting', !x.awake);
    const show = x.loading ? 'spin' : x.icon || (x.pinned ? `bokstav ${x.letter}` : x.own ? 'own' : 'page');
    if (t.shown !== show) {
      t.shown = show;
      t.fav.className = 'fav' + (show === 'spin' ? ' spin' : show === 'own' ? ' own' : show.startsWith('bokstav ') ? ' letter' : '');
      t.fav.replaceChildren(...(show === 'spin' ? [] : show.startsWith('bokstav ') ? [show.slice(8)] : show.startsWith('data:') ? [el('img', { src: show, className: 'fav', alt: '', onerror: () => { t.fav.replaceChildren(icon('page')); } })] : [icon(show === 'own' ? 'shield' : 'page')]));
    }
    t.sound.hidden = !(x.audio || x.muted);
    if (!t.sound.hidden) { t.sound.replaceChildren(icon(x.muted ? 'muted' : 'sound')); t.sound.setAttribute('aria-label', x.muted ? tr('Slå på lyden') : tr('Demp lyden')); t.sound.title = t.sound.getAttribute('aria-label'); }
  });
  tight();
  if (S.set.side) tabs.get(S.active)?.e.scrollIntoView({ block: 'nearest' });
}

// ---- arbeidsområder ----

let roomsShown = '';
function drawRooms() {
  const key = JSON.stringify([S.rooms, S.room, S.set.side, S.set.tuck, S.keys.sidehide]);
  if (key === roomsShown) return;
  roomsShown = key;
  const menu = (e) => { e.preventDefault(); e.stopPropagation(); send('menu-rooms', { x: e.clientX, y: e.clientY }); };
  const now = S.rooms.find((r) => r.id === S.room), dot = el('i');
  dot.style.background = now.color;
  const name = el('button', { className: 'room', title: tr('{0}. Klikk for å bytte arbeidsområde.', now.name), oncontextmenu: menu }, dot, el('span', { textContent: now.name }));
  name.setAttribute('aria-label', tr('Arbeidsområde: {0}', now.name));
  name.setAttribute('aria-current', 'true');
  name.onclick = () => send('menu-rooms', { ...below(name), w: Math.min(name.offsetWidth, 280) });
  const hide = el('button', { className: 'tool tuckbtn', title: (S.set.tuck ? tr('Vis fanene hele tiden') : tr('Skjul fanene når de ikke brukes')) + (S.keys.sidehide ? ` (${S.keys.sidehide})` : ''), onclick: () => send('act', { act: 'sidehide' }) }, icon('tuck'));
  hide.setAttribute('aria-label', tr('Skjul fanene når de ikke brukes'));
  hide.setAttribute('aria-pressed', !!S.set.tuck);
  $('#rooms').replaceChildren(name, ...(S.set.side ? [hide] : []));
  // Med faner på siden er det plass til en prikk for hvert område nederst.
  $('#dots').hidden = !S.set.side;
  $('#dots').replaceChildren(...S.rooms.map((r) => {
    const b = el('button', { className: 'dotbtn' + (r.shut ? ' shut' : ''), title: r.name + (r.shut ? tr(' (låst)') : ''), onclick: () => send('room', { id: r.id }), oncontextmenu: menu }, r.shut ? icon('lock') : el('i'));
    b.firstChild.style[r.shut ? 'color' : 'background'] = r.color;
    b.setAttribute('aria-label', (r.id === S.room ? tr('{0}, vises nå', r.name) : tr('Bytt til {0}', r.name)) + (r.shut ? tr(', låst') : ''));
    if (r.id === S.room) b.setAttribute('aria-current', 'true');
    return b;
  }), ...(now.shut ? [] : [(() => { const b = el('button', { className: 'dotbtn add', title: tr('Nytt arbeidsområde'), onclick: () => send('newroom') }, icon('newtab')); b.setAttribute('aria-label', b.title); return b; })()]));
}
let wheeled = 0;
for (const id of ['#rooms', '#dots']) $(id).onwheel = (e) => { if (S.rooms.length > 1 && Date.now() - wheeled > 250) { wheeled = Date.now(); send('act', { act: e.deltaY > 0 ? 'nextroom' : 'prevroom' }); } };

// ---- innlogging som nettstedet ber nettleseren om ----

let authShown = 0;
function drawAuth() {
  const a = S.auth, box = $('#auth'), key = a ? `${a.id} ${a.n}` : 0;
  if (key === authShown) return;
  authShown = key;
  box.hidden = !a;
  $('#authpass').value = $('#authuser').value = '';
  if (!a) return;
  $('#authtext').textContent = tr('{0}{1} ber om brukernavn og passord.{2}', a.proxy ? tr('Mellomtjeneren ') : '', a.host, a.realm ? tr(' Tjeneren kaller det «{0}».', a.realm) : '');
  $('#authplain').hidden = !a.plain;
  box.classList.toggle('whole', a.whole); // siden som sto der før, skal ikke se ut som den som spør
  $('#authuser').focus();
}
$('#auth form').onsubmit = (e) => { e.preventDefault(); send('auth', { id: S.auth.id, user: $('#authuser').value, password: $('#authpass').value }); };
$('#authno').onclick = () => send('auth', { id: S.auth.id });
$('#auth').onkeydown = (e) => { if (e.key === 'Escape') send('auth', { id: S.auth.id }); };

// ---- låst arbeidsområde ----

const code = $('#lockcode');
let lockShown = 0, lockOpens = 0, lockTimer = 0;
$('#locksign').append(icon('lock'));
function drawLock() {
  const l = S.lock, box = $('#lock');
  clearInterval(lockTimer);
  box.hidden = !l;
  // Det som er skrevet, tømmes når området byttes og etter et feil forsøk.
  if (!l || l.id !== lockShown || (l.wrong && !l.busy && code.disabled)) code.value = '';
  lockShown = l?.id ?? -1;
  if (!l) return;
  $('#lockname').textContent = tr('{0} er låst', l.name);
  $('#locktext').textContent = l.pin ? tr('Skriv PIN-en for å åpne området.') : tr('Skriv passordet for å åpne området.');
  $('#lockforgot').textContent = l.pin ? tr('Glemt PIN-en?') : tr('Glemt passordet?');
  code.inputMode = l.pin ? 'numeric' : 'text';
  lockOpens = Date.now() + l.wait;
  const again = () => {
    const s = l.busy ? 0 : Math.ceil((lockOpens - Date.now()) / 1000), off = l.busy || s > 0, was = code.disabled;
    code.disabled = $('#lock .go').disabled = off;
    $('#lockerror').textContent = s > 0 ? tr('Feil for mange ganger. Prøv igjen om {0}.', s < 90 ? tr('{0} sekunder', s) : tr('{0} minutter', Math.ceil(s / 60))) : l.wrong && !l.busy ? (l.pin ? tr('Feil PIN. Prøv igjen.') : tr('Feil passord. Prøv igjen.')) : '';
    if (s <= 0) clearInterval(lockTimer);
    if (was && !off && !S.box) code.focus();
  };
  if (l.wait) lockTimer = setInterval(again, 500);
  again();
}
$('#lock form').onsubmit = (e) => { e.preventDefault(); if (code.value) send('unlock', { code: code.value }); };
$('#lockforgot').onclick = () => send('forgot');

const tight = () => { const t = [...$('#tabs').children].find((e) => !e.classList.contains('pinned')); $('#tabs').classList.toggle('tight', !!t && !S?.set.side && t.offsetWidth < 90); };

// ---- verktøylinjen ----

const input = el('input', { id: 'address', type: 'text', autocomplete: 'off', spellcheck: false, placeholder: tr('Søk eller skriv en adresse') });
input.setAttribute('aria-label', tr('Adresse'));
input.setAttribute('role', 'combobox');
input.setAttribute('aria-controls', 'rows');
const plain = el('span', { className: 'plain', textContent: tr('Ikke kryptert'), title: tr('Andre på nettverket kan lese det du sender til denne siden.') });
const star = el('button', { className: 'tool star', onclick: () => send('act', { act: 'bookmark' }) }, icon('star'));
const keyed = el('button', { className: 'tool keyed', title: tr('Lagrede passord for denne siden'), onclick: () => send('keyed', below(keyed)) }, icon('key'));
keyed.setAttribute('aria-label', keyed.title);
const get = el('button', { className: 'get', textContent: tr('Legg til i Nattugle'), onclick: () => send('store', { id: S.store }) });
const field = el('div', { id: 'field' }, plain, input, get, keyed, star);
const pins = el('div', { id: 'exts' });
const buttons = {};
let order = '';

function drawBar() {
  const list = S.set.toolbar.join();
  if (order !== list) {
    order = list;
    const focused = document.activeElement === input;
    const all = S.set.toolbar.map((id) => {
      if (id === 'field') return field;
      const b = (buttons[id] = el('button', { className: 'tool' + (id === 'shield' ? ' shield' : '') }, icon(id)));
      b.onclick = () => (['menu', 'shield', 'marks', 'extensions'].includes(id) ? send('menu-' + ({ menu: 'main' }[id] || id), below(b)) : send('act', { act: id }));
      if (id === 'shield') b.append(el('span'));
      return b;
    }), at = all.indexOf(field);
    // Knappene foran adressefeltet er så brede som sidefeltet, så adressefeltet følger kanten til fanene.
    $('#bar').replaceChildren(el('div', { id: 'lead' }, ...all.slice(0, at)), ...all.slice(at));
    pins.remove();
    (buttons.extensions?.isConnected ? buttons.extensions : buttons.menu).before(mailBtn, pins);
    if (focused) input.focus();
  }
  for (const id of S.set.toolbar) {
    const b = buttons[id];
    if (id === 'field' || !b) continue;
    const name = id === 'reload' && S.loading ? tr('Stopp') : S.names[id];
    b.title = name + (S.keys[id] ? ` (${S.keys[id]})` : '');
    b.setAttribute('aria-label', name);
  }
  const on = (id, f) => { if (buttons[id]) f(buttons[id]); };
  on('back', (b) => (b.disabled = !S.back));
  on('forward', (b) => (b.disabled = !S.forward));
  on('hide', (b) => (b.disabled = !S.web));
  on('downloads', (b) => b.classList.toggle('dot', S.downloads > 0));
  on('reload', (b) => b.replaceChildren(icon(S.loading ? 'stop' : 'reload')));
  on('shield', (b) => {
    b.disabled = !S.web;
    b.classList.toggle('off', S.off);
    b.querySelector('span').textContent = S.web ? (S.off ? tr('Av') : S.blocked) : '';
    b.title = S.off ? tr('Blokkering er av her') : tr('{0} blokkert på denne siden', S.blocked);
    b.setAttribute('aria-label', b.title);
  });
  for (const id in buttons) if (S.lock && id !== 'menu') buttons[id].disabled = true; else if (!['back', 'forward', 'hide', 'shield'].includes(id)) buttons[id].disabled = false;
  input.disabled = !!S.lock;
  plain.hidden = !S.plain;
  keyed.hidden = !S.keyed;
  get.hidden = !S.store;
  drawExts();
  star.hidden = !S.web;
  star.classList.toggle('on', S.marked);
  star.title = S.marked ? tr('Fjern bokmerket') : tr('Lagre som bokmerke');
  star.setAttribute('aria-label', star.title);
  star.setAttribute('aria-pressed', S.marked);
  if (document.activeElement !== input || !document.hasFocus()) input.value = S.url;
}

// ---- e-post ----

const mailBtn = el('button', { className: 'tool mail', hidden: true, onclick: () => (S.mail?.choose ? send('menu-mail', below(mailBtn)) : send('act', { act: 'mail' })) }, icon('mail'), el('span', { className: 'badge' }));
function drawMail() {
  const m = S.mail, badge = mailBtn.querySelector('.badge'), box = $('#mail');
  mailBtn.hidden = !m;
  box.hidden = !m?.open;
  document.body.classList.toggle('mailed', !!m?.open);
  if (!m) return;
  const title = m.out ? tr('{0}: logg inn for å få varsler', m.name) : m.failed ? tr('{0}: får ikke sjekket e-posten nå', m.name) : m.unread ? tr('{0}: {1} uleste', m.name, m.unread) : m.name;
  mailBtn.title = title + (S.keys.mail ? ` (${S.keys.mail})` : '');
  mailBtn.setAttribute('aria-label', title);
  mailBtn.setAttribute('aria-pressed', m.open);
  badge.hidden = !m.unread;
  badge.textContent = m.unread > 99 ? '99+' : m.unread || '';
  document.body.style.setProperty('--mailw', m.width + 'px');
  $('#mail b').textContent = m.name;
  for (const [id, text] of [['#mailagain', tr('Last på nytt')], ['#mailclose', tr('Lukk e-posten')]]) { $(id).title = text; $(id).setAttribute('aria-label', text); }
  $('#mail').classList.toggle('busy', m.loading);
}
$('#mailagain').append(icon('reload')); $('#mailclose').append(icon('stop'));
$('#mailagain').onclick = () => send('mail-reload');
$('#mailclose').onclick = () => send('act', { act: 'mail' });
$('#mailgrip').onpointerdown = (e) => {
  const g = $('#mailgrip'), right = $('#mail').getBoundingClientRect().right;
  let w = 0;
  g.setPointerCapture(e.pointerId);
  g.onpointermove = (m) => { w = Math.max(320, Math.min(1400, right - m.clientX)); document.body.style.setProperty('--mailw', w + 'px'); };
  g.onpointerup = g.onpointercancel = () => { g.onpointermove = null; if (w) send('mail-width', { value: w }); };
};

/** Knappene til utvidelsene brukeren har festet. */
let extsShown = '';
function drawExts() {
  const list = S.exts.filter((x) => x.pinned && x.active), key = JSON.stringify(list);
  if (key === extsShown) return;
  extsShown = key;
  pins.replaceChildren(...list.map((x) => {
    const b = el('button', { className: 'tool ext', title: x.title }, x.icon ? el('img', { src: x.icon, alt: '' }) : icon('extensions'));
    b.setAttribute('aria-label', x.title);
    if (x.badge) { const n = el('span', { className: 'badge', textContent: x.badge }); if (x.color) n.style.background = x.color; b.append(n); }
    b.onclick = () => { const r = b.getBoundingClientRect(); send('ext', { id: x.id, x: r.x, y: r.y, w: r.width, h: r.height }); };
    b.oncontextmenu = (e) => { e.preventDefault(); e.stopPropagation(); send('menu-ext', { id: x.id, ...below(b) }); };
    return b;
  }));
}

let marksShown = '';
function drawMarks() {
  const key = JSON.stringify(S.marks);
  const box = $('#marks');
  box.hidden = !S.marks?.length;
  if (key === marksShown && !box.hidden) return;
  marksShown = key;
  if (box.hidden) return box.replaceChildren();
  const all = S.marks.map(({ i, name, folder }) => (folder ? (() => {
    const b = el('button', { className: 'mark folder', title: name, onclick: () => send('menu-marks', { folder, ...below(b) }) }, icon('folder'), el('span', { textContent: name }));
    return b;
  })() : el('button', {
    className: 'mark', textContent: name, title: name, onclick: (e) => send('mark', { i, new: e.ctrlKey }), onauxclick: (e) => { if (e.button === 1) send('mark', { i, new: true }); },
    oncontextmenu: (e) => { e.preventDefault(); e.stopPropagation(); send('menu-mark', { i, x: e.clientX, y: e.clientY }); },
  })));
  box.replaceChildren(...all);
  // Det som ikke får plass, legges i en meny.
  const room = box.clientWidth - 48;
  const from = all.findIndex((e) => e.offsetLeft + Math.min(e.scrollWidth, 170) - box.offsetLeft > room);
  if (from > 0) {
    all.slice(from).forEach((e) => e.remove());
    const more = el('button', { className: 'mark more', title: tr('Flere bokmerker'), onclick: () => send('menu-marks', { from: S.marks.slice(0, from).filter((m) => !m.folder).length, ...below(more) }) }, icon('more'));
    more.setAttribute('aria-label', more.title);
    box.append(more);
  }
}

// ---- adressefeltet ----

let rows = [], picked = 0, asked = 0, lifted = false;
/** Forslagene og de skjulte fanene ligger over nettsiden. */
function lift() { const on = !$('#rows').hidden || document.body.classList.contains('peek'); if (on !== lifted) send('raise', { on: lifted = on }); }
function closeRows() { asked++; if ($('#rows').hidden) return; $('#rows').hidden = true; rows = []; lift(); }
function drawRows() {
  const box = $('#rows'), r = field.getBoundingClientRect();
  const was = box.hidden;
  box.hidden = !rows.length;
  if (was !== box.hidden) lift();
  Object.assign(box.style, { left: r.left + 'px', width: r.width + 'px', top: r.bottom + 4 + 'px' });
  box.replaceChildren(...rows.map((x, i) => {
    const li = el('li', { onpointerdown: (e) => { e.preventDefault(); pick(x.go, e.button === 1); }, onpointermove: () => { if (picked !== i) { picked = i; mark(); } } }, icon(x.icon), el('b', { textContent: x.text }), el('span', { textContent: x.side }));
    li.setAttribute('role', 'option');
    return li;
  }));
  mark();
}
const mark = () => [...$('#rows').children].forEach((e, i) => e.setAttribute('aria-selected', i === picked));
function pick(text, fresh) { closeRows(); input.blur(); send('go', { text, new: fresh }); }
async function typed(e) {
  const n = ++asked, text = input.value, end = input.selectionStart === text.length && input.selectionEnd === text.length;
  const r = await suggest(text, end && e?.inputType === 'insertText');
  if (n !== asked || !r || document.activeElement !== input) return;
  if (r.full && input.value === text) { input.value = r.full; input.setSelectionRange(text.length, r.full.length); }
  rows = r.rows; picked = 0;
  drawRows();
}
input.oninput = typed;
input.onfocus = () => { input.value = S?.whole || ''; input.select(); };
let fresh = false;
input.onmousedown = () => { fresh = document.activeElement !== input; };
input.onmouseup = (e) => { if (fresh && input.selectionStart === input.selectionEnd) { e.preventDefault(); input.select(); } fresh = false; };
input.onblur = () => { closeRows(); if (S) input.value = S.url; };
input.onkeydown = (e) => {
  if (e.key === 'Enter') { e.preventDefault(); if (input.value.trim()) pick(input.value, e.altKey); }
  if (e.key === 'Escape') { e.preventDefault(); if (!$('#rows').hidden) return closeRows(); input.blur(); send('page'); }
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && rows.length) {
    e.preventDefault();
    picked = (picked + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
    input.value = rows[picked].go;
    mark();
  }
};

// ---- søk på siden ----

const needle = $('#needle');
let searched = '';
function look(back = false) { const text = needle.value; if (!text) $('#hits').textContent = ''; send('find', { text, back, next: text === searched }); searched = text; }
function closeFind() { $('#find').hidden = true; searched = ''; $('#hits').textContent = ''; send('find', { text: '' }); }
needle.oninput = () => look();
needle.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); look(e.shiftKey); } if (e.key === 'Escape') { closeFind(); send('page'); } };
$('#findprev').append(icon('up')); $('#findnext').append(icon('down')); $('#findclose').append(icon('stop')); $('#note .x').append(icon('stop')); $('#new').append(icon('newtab'), el('span', { textContent: tr('Ny fane') }));
$('#findprev').onclick = () => look(true);
$('#findnext').onclick = () => look();
$('#findclose').onclick = () => { closeFind(); send('page'); };
$('#new').onclick = () => send('act', { act: 'newtab' });
$('#note .x').onclick = () => send('note');
$('#note .go').onclick = () => send('note', { go: true });
$('#note .other').onclick = () => send('note', { other: true });

for (const id of ['#strip', '#bar']) $(id).oncontextmenu = (e) => { if (e.target === input) return; e.preventDefault(); send('menu-bar', { x: e.clientX, y: e.clientY }); };
$('#strip').onauxclick = (e) => { if (e.button === 1 && e.target.className === 'drag') send('act', { act: 'newtab' }); };

$('#grip').onpointerdown = (e) => {
  const g = $('#grip');
  g.setPointerCapture(e.pointerId);
  let w = S.set.side_width;
  g.onpointermove = (m) => { w = Math.max(56, Math.min(400, m.clientX)); document.body.style.setProperty('--side', w + 'px'); };
  g.onpointerup = g.onpointercancel = () => { g.onpointermove = null; send('width', { value: w }); };
};

// ---- faner som er skjult til musepekeren er ved kanten ----

const EDGE = 8; // like bred som stripen i ui.css
let peeking = 0, nextPeek = null, mouse = { x: -1, y: -1 };
function peek(on, wait = 0) {
  if (nextPeek === on) return;
  clearTimeout(peeking);
  nextPeek = on;
  peeking = setTimeout(() => { nextPeek = null; document.body.classList.toggle('peek', on && !!S?.set.tuck); lift(); }, wait);
}
function follow(e) {
  if (!S?.set.tuck) return;
  mouse = { x: e.clientX, y: e.clientY };
  const open = document.body.classList.contains('peek'), r = $('#strip').getBoundingClientRect(), below = mouse.y >= r.top;
  // Mens noe dras eller en meny er åpen, blir fanene stående.
  if (e.buttons || Menus.shown()) return;
  if (!open) { if (below && mouse.x < EDGE) peek(true, 80); else if (nextPeek) { clearTimeout(peeking); nextPeek = null; } }
  else if (below && mouse.x < r.width + 12) { if (nextPeek === false) { clearTimeout(peeking); nextPeek = null; } }
  else peek(false, 200);
}
addEventListener('pointermove', follow);
addEventListener('pointerdown', (e) => { if (document.body.classList.contains('peek') && !Menus.shown() && !e.target.closest('#strip,#grip,#menus')) peek(false); }, true);
// Også når musen går ut av vinduet eller over på nettsiden.
document.documentElement.addEventListener('pointerleave', (e) => {
  if (e.buttons || !S?.set.tuck) return;
  if (document.body.classList.contains('peek')) { if (!Menus.shown()) peek(false, 500); } else if (nextPeek) { clearTimeout(peeking); nextPeek = null; }
});

// ---- vindusknapper ----

const SIGNS = { min: '<path d="M0 5.5h10"/>', max: '<path d="M.5.5h9v9h-9Z"/>', restore: '<path d="M.5 2.5h7v7h-7ZM2.5 2.5v-2h7v7h-2"/>', shut: '<path d="m0 0 10 10M10 0 0 10"/>' };
const wins = [...document.querySelectorAll('#wins button')], cool = () => wins.forEach((b) => b.classList.remove('hot'));
function winSign(b, name) {
  if (b.dataset.sign === name) return;
  b.dataset.sign = name;
  b.innerHTML = `<svg viewBox="0 0 10 10" aria-hidden="true">${SIGNS[name]}</svg>`;
}
for (const b of wins) {
  winSign(b, b.id);
  b.onpointerenter = b.onpointermove = () => { if (!b.classList.contains('hot')) { cool(); b.classList.add('hot'); } };
  b.onpointerleave = cool;
  b.onpointerdown = () => Menus.close(true);
  b.onmousedown = (e) => e.preventDefault(); // skriver brukeren i adressefeltet, skal det beholde fokus
  b.onclick = () => { cool(); send('win', { act: b.id, typing: document.activeElement !== document.body }); };
}

// ---- fra nettleseren ----

window.app.on((m) => {
  if (m.t === 'field') { input.focus(); input.select(); }
  if (m.t === 'find') { $('#find').hidden = false; needle.focus(); needle.select(); }
  if (m.t === 'found') $('#hits').textContent = m.of ? tr('{0} av {1}', m.at, m.of) : needle.value ? tr('Ingen treff') : '';
  if (m.t === 'left') input.blur();
  if (m.t === 'cool') cool();
  if (m.t === 'menu') { if (m.items) Menus.open(m); else Menus.close(); }
  if (m.t === 'boxfocus') Box.focus();
  if (m.t === 'lockfocus' && S?.lock) code.focus();
  if (m.t === 'menukey') Menus.key(m.key);
  if (m.t === 'switched') { if (!$('#find').hidden) closeFind(); input.blur(); }
  if (m.t !== 'state') return;
  S = m;
  const b = document.body, over = m.set.tuck && b.classList.contains('tuck') && b.classList.contains('peek'); // et trykk på knappen skjuler fanene med en gang, selv om musen står der
  document.documentElement.style.cssText = m.css;
  b.className = `d${m.set.density}${m.set.side ? ' side' : ''}${m.set.frame ? ' frame' : ''}${m.full ? ' full' : ''}${m.set.tuck ? ' tuck' : ''}${over ? ' peek' : ''}${m.front ? '' : ' away'}${m.mac ? ' mac' : ''}${m.lights ? ' lights' : ''}`;
  const big = $('#max');
  winSign(big, m.max ? 'restore' : 'max');
  big.title = m.max ? tr('Gjenopprett') : tr('Maksimer');
  big.setAttribute('aria-label', big.title);
  b.style.setProperty('--side', m.set.side_width + 'px');
  b.style.setProperty('--tab', m.set.tab_width + 'px');
  $('#grip').hidden = !m.set.side;
  $('#note').hidden = !m.note;
  if (m.note) { $('#note span').textContent = m.note.text; $('#note .go').textContent = m.note.label; $('#note .go').hidden = !m.note.label; $('#note .other').textContent = m.note.other || ''; $('#note .other').hidden = !m.note.other; }
  $('#new').title = tr('Ny fane') + (m.keys.newtab ? ` (${m.keys.newtab})` : '');
  drawRooms(); drawTabs(); drawBar(); drawMarks(); drawAuth(); drawLock(); drawMail(); Box.draw(m.box); lift();
});
// Når siden får fokus, skal feltet vise hvor brukeren faktisk er.
addEventListener('blur', () => input.blur());
let was = '', mailWas = '';
const sizes = new ResizeObserver(() => {
  const r = $('#page').getBoundingClientRect(), gap = Math.round(innerHeight - r.bottom), right = Math.round(innerWidth - r.right), now = `${r.left} ${r.top} ${gap} ${right}`;
  if (now !== was && r.width) { was = now; send('inset', { left: Math.round(r.left), top: Math.round(r.top), gap, right }); }
  const q = $('#mailpage').getBoundingClientRect(), at = [q.left, q.top, q.width, q.height].map(Math.round), next = at.join();
  if (q.width && next !== mailWas) { mailWas = next; send('mail-inset', { x: at[0], y: at[1], w: at[2], h: at[3] }); }
  tight();
});
sizes.observe($('#page')); sizes.observe($('#mailpage'));
addEventListener('resize', () => { marksShown = ''; if (S) drawMarks(); });
send('ready');
