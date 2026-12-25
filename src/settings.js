const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
let S = DATA.settings;
const set = (key, value) => { S[key] = value; send({ t: 'set', key, value }); draw(); };
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

const PRESETS = [
  ['Standard', '', ''], ['Midnatt', '#12172b', '#8ea2ff'], ['Skog', '#16241d', '#7fd1a0'], ['Hav', '#0e2a36', '#5cc8e8'],
  ['Plomme', '#2a1830', '#e59be8'], ['Glo', '#2b1a16', '#ff9d6c'], ['Kull', '#101010', '#d8d8d8'],
  ['Papir', '#e6e0d4', '#8a4b20'], ['Himmel', '#cfe2f3', '#1d5fa8'], ['Rose', '#f3d3da', '#a82850'], ['Mynte', '#cfeadd', '#16704a'],
];
for (const [name, base, accent] of PRESETS) {
  const b = el('button', { className: 'preset' }, el('i'), name);
  b.firstChild.style.background = base ? `linear-gradient(135deg, ${base} 55%, ${accent} 55%)` : 'linear-gradient(135deg, #1b1e23 50%, #dfe3e8 50%)';
  b.onclick = () => { S.base = base; send({ t: 'set', key: 'base', value: base }); set('accent', accent); };
  b.dataset.base = base; b.dataset.accent = accent;
  $('#presets').append(b);
}
for (const s of $$('section')) $('#nav').append(el('a', { href: '#' + s.id, textContent: $('h2', s).textContent }));

const parse = (k, v) => (typeof S[k] === 'boolean' ? v === 'true' : typeof S[k] === 'number' ? +v : v);
$$('[data-seg]').forEach((g) => $$('button', g).forEach((b) => (b.onclick = () => set(g.dataset.seg, parse(g.dataset.seg, b.value)))));
$$('[data-bool]').forEach((i) => (i.onchange = () => set(i.dataset.bool, i.checked)));
$$('[data-num]').forEach((i) => (i.onchange = () => set(i.dataset.num, +i.value)));
$$('[data-range]').forEach((i) => (i.oninput = () => set(i.dataset.range, +i.value)));
$$('[data-color]').forEach((i) => (i.oninput = () => set(i.dataset.color, i.value)));
$$('[data-reset]').forEach((i) => (i.onclick = () => set(i.dataset.reset, '')));
$$('[data-text]').forEach((i) => (i.onchange = () => set(i.dataset.text, i.value.trim())));

DATA.search.forEach((n, i) => $('#search').append(el('option', { value: i, textContent: n })));
$('#search').append(el('option', { value: DATA.search.length, textContent: 'Egen …' }));
let custom = S.search === DATA.search.length;
$('#search').onchange = (e) => { custom = +e.target.value === DATA.search.length; if (!custom || S.search_custom.startsWith('https://')) set('search', +e.target.value); else draw(); };
$('[data-text=search_custom]').onchange = (e) => {
  set('search_custom', e.target.value.trim());
  const ok = S.search_custom.startsWith('https://');
  e.target.setCustomValidity(ok ? '' : 'Adressen må starte med https://'); e.target.reportValidity();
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
    box.setAttribute('aria-label', 'Vis ' + name); box.dataset.f = id;
    li.append(el('span', { className: 'grip', textContent: i >= 0 ? '⠿' : '' }), el('span', { className: 'name', textContent: name }), arrow(-1, '↑', 'Flytt mot venstre', i > 0), arrow(1, '↓', 'Flytt mot høyre', i >= 0 && i < on.length - 1), box);
    li.ondragstart = (e) => { drag = id; e.dataTransfer.effectAllowed = 'move'; li.classList.add('drag'); };
    li.ondragend = () => { drag = null; tools(); };
    li.ondragover = (e) => { if (drag && i >= 0) e.preventDefault(); };
    li.ondrop = (e) => { e.preventDefault(); if (!drag || drag === id) return; const t = on.filter((x) => x !== drag); t.splice(on.indexOf(drag) < i ? t.indexOf(id) + 1 : t.indexOf(id), 0, drag); drag = null; set('toolbar', t); };
    return li;
  }));
  if (focus) $(`[data-f="${focus}"]`)?.focus();
}

// Filterlister
for (const [file, name] of DATA.lists) {
  const box = el('input', { type: 'checkbox', checked: !S.lists_off.includes(file) });
  box.onchange = () => set('lists_off', box.checked ? S.lists_off.filter((x) => x !== file) : [...S.lists_off, file]);
  $('#lists').append(el('label', { className: 'row' }, el('div', {}, el('b', { textContent: name })), box));
}
function chips(key, none) {
  $('#' + key).replaceChildren(...(S[key].length ? S[key].map((h) => {
    const x = el('button', { textContent: '×', onclick: () => set(key, S[key].filter((y) => y !== h)) });
    x.setAttribute('aria-label', 'Fjern ' + h);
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
$('#savemine').onclick = () => { $('#minestate').textContent = 'Lagrer …'; set('my_filters', $('#mine').value); };

// Bakgrunnsbilde: krympes her, så startsiden åpner raskt
$('#pickimg').onclick = () => $('#img').click();
$('#noimg').onclick = () => set('start_image', false);
$('#img').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const bmp = await createImageBitmap(f), k = Math.min(1, 2560 / Math.max(bmp.width, bmp.height));
    const c = el('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    send({ t: 'image', data: c.toDataURL('image/jpeg', 0.85) });
    S.start_image = true; draw();
  } catch { alertLine('Bildet kunne ikke åpnes. Prøv en JPG- eller PNG-fil.'); }
};
const alertLine = (t) => { const p = el('p', { className: 'error', textContent: t }); p.setAttribute('role', 'alert'); $('#pickimg').closest('.row').after(p); setTimeout(() => p.remove(), 6000); };

// Hurtigtaster
const NAMES = { ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', Space: 'Space', Comma: ',', Period: '.', Tab: 'Tab', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown' };
const shown = (k) => k.replace('Shift', 'Skift').replace('Left', 'Venstre').replace('Right', 'Høyre').replace('Space', 'Mellomrom');
const keyOf = (id) => S.keys[id] ?? DATA.actions.find((a) => a[0] === id)[2];
let rec = null, recMsg = '';
const stopRec = () => { if (rec) { rec = null; send({ t: 'record', on: false }); } };
function gotKey(combo) {
  const id = rec;
  if (!id) return;
  const taken = DATA.actions.find((a) => a[0] !== id && keyOf(a[0]) === combo);
  if (taken) { recMsg = `${shown(combo)} brukes til «${taken[1]}»`; return keys(); }
  if (/^(Ctrl\+[ACVXYZ]|Alt\+F4)$/.test(combo) || !/^((Ctrl|Alt)(\+Shift)?\+.+|(Shift\+)?F\d+)$/.test(combo)) { recMsg = 'Bruk Ctrl eller Alt sammen med en tast, eller en F-tast'; return keys(); }
  stopRec(); recMsg = '';
  set('keys', { ...S.keys, [id]: combo });
}
addEventListener('keydown', (e) => {
  if (!rec) return;
  e.preventDefault(); e.stopPropagation();
  if (e.key === 'Escape') { stopRec(); recMsg = ''; return keys(); }
  if (e.key === 'Delete' || e.key === 'Backspace') { const id = rec; stopRec(); recMsg = ''; return set('keys', { ...S.keys, [id]: '' }); }
  const n = NAMES[e.code] || (/^Key|^Digit/.test(e.code) ? e.code.slice(-1) : /^F\d+$/.test(e.code) ? e.code : '');
  if (n) gotKey((e.ctrlKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + n);
}, true);
function keys() {
  const focus = document.activeElement?.dataset?.f;
  $('#keys').replaceChildren(...DATA.actions.map(([id, name, def]) => {
    const k = keyOf(id), b = el('button', { className: 'key' + (rec === id ? ' rec' : ''), textContent: rec === id ? 'Trykk tastene …' : k ? shown(k) : 'Ingen' });
    b.dataset.f = 'k' + id; b.setAttribute('aria-label', `${name}: ${k ? shown(k) : 'ingen tast'}`);
    b.onclick = () => { if (rec === id) stopRec(); else { rec = id; send({ t: 'record', on: true }); } recMsg = ''; keys(); };
    b.onblur = () => { if (rec === id && b.isConnected) { stopRec(); setTimeout(keys); } };
    const back = el('button', { className: 'plain', textContent: 'Standard', onclick: () => { const c = { ...S.keys }; delete c[id]; set('keys', c); } });
    back.style.visibility = id in S.keys && S.keys[id] !== def ? '' : 'hidden';
    return el('div', { className: 'row' }, el('div', {}, el('b', { textContent: name }), el('small', { textContent: rec === id ? recMsg : '', className: 'error' })), el('div', { className: 'pick' }, back, b));
  }));
  if (focus) $(`[data-f="${focus}"]`)?.focus();
}

let sure = 0;
$('#reset').onclick = (e) => {
  if (!sure) { e.target.textContent = 'Klikk igjen for å nullstille'; sure = setTimeout(() => { sure = 0; e.target.textContent = 'Nullstill …'; }, 4000); return; }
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
  $('#noimg').hidden = !S.start_image;
  tools(); keys();
  chips('allow', 'Ingen. Blokkeringen er på overalt.');
  chips('keep', 'Ingen ennå.');
}
chrome.webview.addEventListener('message', ({ data: m }) => {
  if (m.t === 'theme') { document.documentElement.style.cssText = m.css; draw(); }
  if (m.t === 'state') { S = m.settings; draw(); }
  if (m.t === 'key') gotKey(m.key);
  if (m.t === 'filters') $('#minestate').textContent = m.ok ? 'Lagret og i bruk.' : 'Reglene kunne ikke tas i bruk.';
});
const spy = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) $$('#nav a').forEach((a) => a.setAttribute('aria-current', a.hash === '#' + e.target.id)); }), { rootMargin: '-10% 0px -80%' });
$$('section').forEach((s) => spy.observe(s));
draw();
