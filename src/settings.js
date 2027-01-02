const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
let S = DATA.settings;
const set = (key, value) => { S[key] = value; send({ t: 'set', key, value }); draw(); };
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

$('#presets').append(...presetButtons((base, accent) => { S.base = base; send({ t: 'set', key: 'base', value: base }); set('accent', accent); }));
const ICONS = {
  utseende: '<circle cx="8" cy="8" r="5.8"/><path d="M8 2.2a5.8 5.8 0 0 1 0 11.6Z" fill="currentColor"/>', faner: '<rect x="2" y="3" width="12" height="10" rx="2"/><path d="M6.5 3v10M2 6h4.5M2 9h4.5"/>',
  verktoylinje: '<path d="M2.5 5h6M11.5 5h2M2.5 11h2M7.5 11h6"/><circle cx="10" cy="5" r="1.5"/><circle cx="6" cy="11" r="1.5"/>', start: '<circle cx="7" cy="7" r="4.2"/><path d="m10.2 10.2 3.3 3.3"/>',
  epost: '<rect x="2" y="3.5" width="12" height="9" rx="1.8"/><path d="m2.6 5 5.4 4 5.4-4"/>',
  nedlastinger: '<path d="M8 2.5v7.5M4.8 7 8 10.2 11.2 7M3 13.2h10"/>',
  blokkering: '<path d="M8 1.8 13 3.5V8c0 3-2.2 5.2-5 6.3C5.2 13.2 3 11 3 8V3.5Z"/>', svindel: '<path d="M8 2.5 14 13H2ZM8 6.5v3M8 11.2v.1"/>', personvern: '<rect x="3" y="7" width="10" height="6.5" rx="1.6"/><path d="M5.2 7V5a2.8 2.8 0 0 1 5.6 0v2"/>',
  geek: '<rect x="1.8" y="3" width="12.4" height="10" rx="1.8"/><path d="m4.5 6 2 2-2 2M8.5 10.5h3"/>',
  hurtigtaster: '<rect x="1.8" y="4" width="12.4" height="8" rx="1.8"/><path d="M4.5 7h.1M7 7h.1M9.5 7h.1M11.7 7h.1M5.5 9.6h5"/>', nullstill: '<path d="M3 8a5 5 0 1 0 1.5-3.6M3 2v3h3"/>',
};
for (const s of $$('section')) {
  const a = el('a', { href: '#' + s.id });
  a.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden=true>${ICONS[s.id]}</svg>`;
  a.append($('h2', s).textContent);
  $('#nav').append(a);
  // Valgene i hvert kapittel ligger samlet på et kort, med overskriften og en eventuell forklaring over.
  s.append(el('div', { className: 'card' }, ...[...s.children].filter((e) => !e.matches('h2, p'))));
}

$('#geekshow').onclick = () => send({ t: 'geek' });
function geek(groups) {
  $('#geekinfo').hidden = false;
  $('#geekinfo').replaceChildren(...groups.map(([title, rows]) => el('div', {}, el('b', { textContent: title }), el('table', { className: 'geek' }, ...rows.map(([a, b]) => el('tr', {}, el('td', { textContent: a }), el('td', { textContent: b })))))));
}

$('#mailout').onclick = () => send({ t: 'mail-out' });

const parse = (k, v) => (typeof S[k] === 'boolean' ? v === 'true' : typeof S[k] === 'number' ? +v : v);
$$('[data-seg]').forEach((g) => $$('button', g).forEach((b) => (b.onclick = () => set(g.dataset.seg, parse(g.dataset.seg, b.value)))));
$$('[data-bool]').forEach((i) => (i.onchange = () => set(i.dataset.bool, i.checked)));
$$('[data-num]').forEach((i) => (i.onchange = () => set(i.dataset.num, +i.value)));
$$('[data-range]').forEach((i) => (i.oninput = () => set(i.dataset.range, +i.value)));
$$('[data-color]').forEach((i) => (i.oninput = () => set(i.dataset.color, i.value)));
$$('[data-reset]').forEach((i) => (i.onclick = () => set(i.dataset.reset, '')));
$$('[data-text]').forEach((i) => (i.onchange = () => set(i.dataset.text, i.value.trim())));

DATA.search.forEach((n, i) => $('#search').append(el('option', { value: i, textContent: n })));
$('#search').append(el('option', { value: DATA.search.length, textContent: tr('Egen …') }));
let custom = S.search === DATA.search.length;
$('#search').onchange = (e) => { custom = +e.target.value === DATA.search.length; if (!custom || S.search_custom.startsWith('https://')) set('search', +e.target.value); else draw(); };
$('[data-text=search_custom]').onchange = (e) => {
  set('search_custom', e.target.value.trim());
  const ok = S.search_custom.startsWith('https://');
  e.target.setCustomValidity(ok ? '' : tr('Adressen må starte med https://')); e.target.reportValidity();
  if (ok) set('search', DATA.search.length);
};

// Verktøylinjen
const fixed = ['field', 'menu'];
let drag = null;
function tools() {
  const ul = $('#tools'), on = S.toolbar, off = DATA.buttons.map((b) => b[0]).filter((b) => !on.includes(b));
  const focus = document.activeElement?.dataset?.f;
  ul.replaceChildren(...[...on, ...off].map((id) => {
    const i = on.indexOf(id), name = DATA.buttons.find((b) => b[0] === id)[1];
    const li = el('li', { draggable: i >= 0, className: i < 0 ? 'off' : '' });
    const move = (d) => { const t = [...on]; t.splice(i, 1); t.splice(i + d, 0, id); set('toolbar', t); };
    const arrow = (d, text, label, ok) => { const b = el('button', { className: 'plain sq', textContent: text, disabled: !ok, onclick: () => move(d) }); b.setAttribute('aria-label', `${label}: ${name}`); b.dataset.f = id + d; return b; };
    const box = el('input', { type: 'checkbox', checked: i >= 0, disabled: fixed.includes(id), onchange: () => set('toolbar', i >= 0 ? on.filter((x) => x !== id) : [...on.slice(0, on.indexOf('menu') < 0 ? on.length : on.indexOf('menu')), id, ...on.slice(on.indexOf('menu') < 0 ? on.length : on.indexOf('menu'))]) });
    box.setAttribute('aria-label', tr('Vis ') + name); box.dataset.f = id;
    li.append(el('span', { className: 'grip', textContent: i >= 0 ? '⠿' : '' }), el('span', { className: 'name', textContent: name }), arrow(-1, '↑', tr('Flytt mot venstre'), i > 0), arrow(1, '↓', tr('Flytt mot høyre'), i >= 0 && i < on.length - 1), box);
    li.ondragstart = (e) => { drag = id; e.dataTransfer.effectAllowed = 'move'; li.classList.add('drag'); };
    li.ondragend = () => { drag = null; tools(); };
    li.ondragover = (e) => { if (drag && i >= 0) e.preventDefault(); };
    li.ondrop = (e) => { e.preventDefault(); if (!drag || drag === id) return; const t = on.filter((x) => x !== drag); t.splice(on.indexOf(drag) < i ? t.indexOf(id) + 1 : t.indexOf(id), 0, drag); drag = null; set('toolbar', t); };
    return li;
  }));
  if (focus) $(`[data-f="${focus}"]`)?.focus();
}

// Filterlister
for (const [file, name, about] of DATA.lists) {
  const box = el('input', { type: 'checkbox', checked: !S.lists_off.includes(file) });
  box.onchange = () => set('lists_off', box.checked ? S.lists_off.filter((x) => x !== file) : [...S.lists_off, file]);
  $('#lists').append(el('label', { className: 'row' }, el('div', {}, el('b', { textContent: name }), el('small', { textContent: about })), box));
}
function chips(key, none) {
  $('#' + key).replaceChildren(...(S[key].length ? S[key].map((h) => {
    const x = el('button', { textContent: '×', onclick: () => set(key, S[key].filter((y) => y !== h)) });
    x.setAttribute('aria-label', tr('Fjern ') + h);
    return el('span', { className: 'chip' }, h, x);
  }) : [el('span', { className: 'dim', textContent: none })]));
}
for (const key of ['allow', 'keep']) {
  $('#add' + key).onsubmit = (e) => {
    e.preventDefault();
    const i = $('input', e.target), h = i.value.trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').replace(/[/:?#].*$/, '');
    if (h) set(key, [...new Set([...S[key], h])].sort());
    i.value = '';
  };
}
$('#mine').value = S.my_filters;
$('#savemine').onclick = () => { $('#minestate').textContent = tr('Lagrer …'); set('my_filters', $('#mine').value); };

// Hurtigtaster
const NAMES = { ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', Space: 'Space', Comma: ',', Period: '.', Tab: 'Tab', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown' };
const MARK = { Left: '←', Right: '→', Up: '↑', Down: '↓', Space: tr('Mellomrom') };
/** Det samme som i src/keys.rs. */
const macShown = (k) => { const m = k.split('+'), key = m.pop(), tab = key === 'Tab', on = (n, s) => (m.includes(n) ? s : ''); return on('Ctrl', tab ? '⌃' : '') + on('Alt', '⌥') + on('Shift', '⇧') + on('Ctrl', tab ? '' : '⌘') + (MARK[key] || key); };
const shown = (k) => DATA.mac ? macShown(k) : k.replace('Shift', tr('Skift')).replace('Left', tr('Venstre')).replace('Right', tr('Høyre')).replace('Space', tr('Mellomrom'));
const keyOf = (id) => S.keys[id] ?? DATA.actions.find((a) => a[0] === id)[2];
let rec = null, recMsg = '';
const stopRec = () => { if (rec) { rec = null; send({ t: 'record', on: false }); } };
function gotKey(combo) {
  const id = rec;
  if (!id) return;
  const taken = DATA.actions.find((a) => a[0] !== id && keyOf(a[0]) === combo);
  if (taken) { recMsg = tr('{0} brukes til «{1}»', shown(combo), taken[1]); return keys(); }
  if ((DATA.mac ? /^Ctrl\+([ACHMQVXZ]|Shift\+Z)$/ : /^(Ctrl\+[ACVXYZ]|Alt\+F4)$/).test(combo) || !/^((Ctrl|Alt)(\+Shift)?\+.+|(Shift\+)?F\d+)$/.test(combo)) { recMsg = tr('Bruk {0} sammen med en tast, eller en F-tast', DATA.mac ? tr('⌘ eller ⌥') : tr('Ctrl eller Alt')); return keys(); }
  stopRec(); recMsg = '';
  set('keys', { ...S.keys, [id]: combo });
}
addEventListener('keydown', (e) => {
  if (!rec) return;
  e.preventDefault(); e.stopPropagation();
  if (e.key === 'Escape') { stopRec(); recMsg = ''; return keys(); }
  if (e.key === 'Delete' || e.key === 'Backspace') { const id = rec; stopRec(); recMsg = ''; return set('keys', { ...S.keys, [id]: '' }); }
  const n = NAMES[e.code] || (/^Key|^Digit/.test(e.code) ? e.code.slice(-1) : /^F\d+$/.test(e.code) ? e.code : '');
  if (n) gotKey(((DATA.mac && n !== 'Tab' ? e.metaKey : e.ctrlKey) ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + n);
}, true);
function keys() {
  const focus = document.activeElement?.dataset?.f;
  $('#keys').replaceChildren(...DATA.actions.map(([id, name, def]) => {
    const k = keyOf(id), b = el('button', { className: 'key' + (rec === id ? ' rec' : ''), textContent: rec === id ? tr('Trykk tastene …') : k ? shown(k) : tr('Ingen') });
    b.dataset.f = 'k' + id; b.setAttribute('aria-label', `${name}: ${k ? shown(k) : tr('ingen tast')}`);
    b.onclick = () => { if (rec === id) stopRec(); else { rec = id; send({ t: 'record', on: true }); } recMsg = ''; keys(); };
    b.onblur = () => { if (rec === id && b.isConnected) { stopRec(); setTimeout(keys); } };
    const back = el('button', { className: 'plain', textContent: tr('Standard'), onclick: () => { const c = { ...S.keys }; delete c[id]; set('keys', c); } });
    back.style.visibility = id in S.keys && S.keys[id] !== def ? '' : 'hidden';
    return el('div', { className: 'row' }, el('div', {}, el('b', { textContent: name }), el('small', { textContent: rec === id ? recMsg : '', className: 'error' })), el('div', { className: 'pick' }, back, b));
  }));
  if (focus) $(`[data-f="${focus}"]`)?.focus();
}

let sure = 0;
$('#reset').onclick = (e) => {
  if (!sure) { e.target.textContent = tr('Klikk igjen for å nullstille'); sure = setTimeout(() => { sure = 0; e.target.textContent = tr('Nullstill …'); }, 4000); return; }
  send({ t: 'reset' });
};

function draw() {
  $$('[data-seg]').forEach((g) => $$('button', g).forEach((b) => b.setAttribute('aria-pressed', String(S[g.dataset.seg]) === b.value)));
  $$('[data-bool]').forEach((i) => (i.checked = S[i.dataset.bool]));
  $$('[data-num]').forEach((i) => (i.value = S[i.dataset.num]));
  $$('[data-range]').forEach((i) => (i.value = S[i.dataset.range]));
  $$('[data-text]').forEach((i) => { if (document.activeElement !== i) i.value = S[i.dataset.text]; });
  const css = getComputedStyle(document.documentElement);
  $$('[data-color]').forEach((i) => { if (document.activeElement !== i) i.value = S[i.dataset.color] || css.getPropertyValue(i.dataset.color === 'base' ? '--strip' : '--accent').trim(); });
  $$('.preset').forEach((b) => b.setAttribute('aria-pressed', b.dataset.base === S.base && b.dataset.accent === S.accent));
  $$('[data-if]').forEach((e) => (e.hidden = !S[e.dataset.if]));
  $$('[data-unless]').forEach((e) => (e.hidden = S[e.dataset.unless]));
  $('#search').value = custom ? DATA.search.length : S.search;
  $('#customsearch').hidden = !custom;
  tools(); keys();
  chips('allow', tr('Ingen. Blokkeringen er på overalt.'));
  chips('keep', tr('Ingen ennå.'));
}
send({ t: 'standard' });
nattugle.on((m) => {
  if (m.t === 'standard') standard(m.state);
  if (m.t === 'geek') geek(m.groups);
  if (m.t === 'theme') { document.documentElement.style.cssText = m.css; draw(); }
  if (m.t === 'state') { S = m.settings; draw(); }
  if (m.t === 'key') gotKey(m.key);
  if (m.t === 'filters') $('#minestate').textContent = m.ok ? tr('Lagret og i bruk.') : tr('Reglene kunne ikke tas i bruk.');
});
const spy = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) $$('#nav a').forEach((a) => a.setAttribute('aria-current', a.hash === '#' + e.target.id)); }), { rootMargin: '-10% 0px -80%' });
$$('section').forEach((s) => spy.observe(s));
draw();
