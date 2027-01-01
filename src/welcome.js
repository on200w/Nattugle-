const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
let S = DATA.settings;
const steps = $$('[data-step]'), foot = $('.foot');
let at = 0;
function show(n, focus = true) {
  at = Math.max(0, Math.min(steps.length - 1, n));
  steps.forEach((s, i) => (s.hidden = i !== at));
  $('#dots').replaceChildren(...steps.map((_, i) => el('li', { className: i === at ? 'on' : '' })));
  foot.hidden = at === 0;
  $('.next', foot).hidden = at === steps.length - 1;
  history.replaceState(null, '', '#' + steps[at].dataset.step);
  if (at === steps.length - 1) tips();
  scrollTo(0, 0);
  const h = $('h1', steps[at]);
  h.tabIndex = -1;
  if (focus) h.focus();
}
$$('.next').forEach((b) => (b.onclick = () => show(at + 1)));
$('.back').onclick = () => show(at - 1);
$$('.done').forEach((b) => (b.onclick = () => send({ t: 'welcomed' })));

// Språket velges aller først. Det PC-en står på, er valgt på forhånd, og siden tegnes på nytt når det byttes.
$$('#spraak button').forEach((b) => {
  b.setAttribute('aria-pressed', b.value === DATA.lang);
  b.onclick = () => { if (b.value !== DATA.lang) set('language', b.value); };
});

// Bokmerker
const many = (n) => (n === 1 ? tr('1 bokmerke') : tr('{0} bokmerker', n.toLocaleString(document.documentElement.lang)));
const say = (text) => { $('#result').textContent = text; };
function sources(list) {
  $('#sources').replaceChildren(...(list.length ? list.map((s) => {
    const name = s.name + (s.profile ? ` (${s.profile})` : '');
    const b = el('button', { textContent: tr('Hent'), onclick: () => { b.disabled = true; b.textContent = tr('Henter …'); send({ t: 'import', id: s.id }); } });
    b.dataset.id = s.id;
    b.setAttribute('aria-label', tr('Hent bokmerker fra ') + name);
    return el('div', { className: 'row' }, el('div', {}, el('b', { textContent: name }), el('small')), b);
  }) : [el('p', { className: 'dim', textContent: tr('Fant ingen andre nettlesere med bokmerker på denne PC-en.') })]));
}
function imported(m) {
  const b = m.id === undefined ? null : $(`#sources [data-id="${m.id}"]`);
  const text = m.error ? tr('Bokmerkene kunne ikke leses. Lukk den andre nettleseren og prøv igjen, eller bruk en fil.') : m.added ? tr('{0} hentet.', many(m.added)) : m.found ? tr('Du har alle disse fra før.') : tr('Fant ingen bokmerker her.');
  if (!b) return say(text);
  b.disabled = !m.error;
  b.textContent = m.error ? tr('Prøv igjen') : tr('Ferdig');
  $('small', b.parentNode).textContent = text;
}
$('#pickfile').onclick = () => $('#file').click();
$('#file').onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  const doc = new DOMParser().parseFromString(await f.text(), 'text/html');
  const pages = [...doc.querySelectorAll('a[href]')].map((a) => {
    const names = [];
    let bar = false;
    // Hver <dl> er innholdet i mappen som har navnet sitt i <h3> rett foran.
    for (let dl = a.closest('dl'); dl; dl = dl.parentElement?.closest('dl')) {
      const h = dl.previousElementSibling?.matches?.('h3') ? dl.previousElementSibling : dl.parentElement?.querySelector(':scope > h3');
      if (h?.hasAttribute('personal_toolbar_folder')) { bar = true; break; }
      if (h) names.unshift(h.textContent.trim().replaceAll('/', '-') || tr('Uten navn'));
    }
    return { url: a.getAttribute('href'), title: a.textContent.trim(), folder: names.join('/') };
  });
  if (pages.length) send({ t: 'import-pages', pages: pages.slice(0, 20000) }); else say(tr('Fant ingen bokmerker i filen.'));
};

// Utseende
const set = (key, value) => { S[key] = value; send({ t: 'set', key, value }); draw(); };
$$('[data-seg]').forEach((g) => $$('button', g).forEach((b) => (b.onclick = () => set(g.dataset.seg, typeof S[g.dataset.seg] === 'boolean' ? b.value === 'true' : b.value))));
$('#presets').append(...presetButtons((base, accent) => { set('base', base); set('accent', accent); }));

// Vern og søk
$$('[data-bool]').forEach((i) => (i.onchange = () => set(i.dataset.bool, i.checked)));
$('#search').append(...DATA.search.map((n, i) => el('option', { value: i, textContent: n })), ...(S.search === DATA.search.length ? [el('option', { value: S.search, textContent: tr('Egen') })] : []));
$('#search').onchange = (e) => set('search', +e.target.value);

$('#vault button').onclick = () => send({ t: 'vault-open' });
popular($('#exts'), [], 6);
const showMail = mailPicker(S.mail);

// Arbeidsområder
const addRoom = (name) => send({ t: 'room-add', name, color: freeColor(S.rooms) });
$('#add').onsubmit = (e) => { e.preventDefault(); const n = $('#fresh').value.trim(); if (n) addRoom(n); $('#fresh').value = ''; };

function tips() {
  const key = (id) => DATA.keys[id];
  const rows = [
    [tr('Skjoldet'), tr('viser hva som er stoppet på siden. Virker ikke en side som den skal, slår du av blokkeringen der.')],
    ...(S.rooms.length > 1 ? [[key('nextroom') || tr('Navnet på området'), tr('bytter arbeidsområde. Du kan også klikke på navnet ved fanene.')]] : []),
    [tr('Favoritter'), tr('er ikoner i sidefeltet. Åpne et nettsted og trykk på stjernen der, eller dra fanen dit.')],
    [key('hide') || tr('Øyet'), tr('skjuler noe du ikke vil se på en side.')],
    [key('settings') || tr('Menyen'), tr('åpner innstillingene, der nesten alt kan endres.')],
  ];
  $('#tips').replaceChildren(...rows.flatMap(([a, b]) => [el('dt', { textContent: a }), el('dd', { textContent: b })]));
}

function draw() {
  $$('[data-bool]').forEach((i) => (i.checked = S[i.dataset.bool]));
  $('#search').value = S.search;
  $$('[data-seg]').forEach((g) => $$('button', g).forEach((b) => b.setAttribute('aria-pressed', String(S[g.dataset.seg]) === b.value)));
  $$('.preset').forEach((b) => b.setAttribute('aria-pressed', b.dataset.base === S.base && b.dataset.accent === S.accent));
  $('#rooms').replaceChildren(...S.rooms.map((r) => {
    const dot = el('i', { className: 'dotc' });
    dot.style.background = r.color || 'var(--accent)';
    const x = el('button', { textContent: '×', onclick: () => send({ t: 'room-remove', id: r.id }) });
    x.setAttribute('aria-label', tr('Fjern ') + r.name);
    return el('span', { className: 'chip' }, dot, r.name, ...(DATA.first.includes(r.id) ? [] : [x]));
  }));
  const ideas = [tr('Jobb'), tr('Skole'), tr('Økonomi'), tr('Spill')].filter((n) => !S.rooms.some((r) => r.name === n));
  $('#ideas').replaceChildren(...ideas.map((n) => el('button', { className: 'plain', textContent: '+ ' + n, onclick: () => addRoom(n) })));
  $('#ideaslabel').hidden = !ideas.length;
}
nattugle.on((m) => {
  if (m.t === 'state') { S = m.settings; draw(); showMail(S.mail); }
  if (m.t === 'standard') standard(m.state);
  if (m.t === 'extensions') popular($('#exts'), m.have, 6);
  if (m.t === 'vault') { $('#vault').hidden = m.on; } // er den på, er det ingenting å gjøre
  if (m.t === 'sources') sources(m.list);
  if (m.t === 'imported') imported(m);
});
send({ t: 'sources' });
if (DATA.mac) send({ t: 'vault' });
send({ t: 'extensions' });
send({ t: 'standard' });
draw();
const from = steps.findIndex((s) => '#' + s.dataset.step === location.hash);
show(Math.max(0, from), false);
