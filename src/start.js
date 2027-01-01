// Startsiden. Den tegnes her, og tilpasses i et panel på siden selv, så hver endring vises med en gang.
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = DATA.settings, root = document.documentElement;
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const label = (e, text) => { e.setAttribute('aria-label', text); return e; };
const set = (key, value) => { S[key] = value; send({ t: 'set', key, value }); draw(); sync(); };
/** Lagrer teksten når brukeren stopper å skrive eller forlater siden, uten å tegne siden på nytt. */
const typed = (input, key, after = () => {}) => {
  let wait = 0;
  const save = () => { if (wait) { clearTimeout(wait); wait = 0; send({ t: 'set', key, value: S[key] }); } };
  input.addEventListener('input', () => { S[key] = input.value; after(); clearTimeout(wait); wait = setTimeout(save, 500); });
  input.addEventListener('blur', save); addEventListener('pagehide', save);
  return input;
};

// ---- siden ----

const q = label(el('input', { id: 'q', autocomplete: 'off', placeholder: tr('Søk med {0} eller skriv en adresse', DATA.search) }), tr('Søk'));
const form = el('form', { id: 'f', onsubmit: (e) => { e.preventDefault(); if (q.value.trim()) send({ t: 'go', q: q.value }); } }, q);
const note = typed(label(el('textarea', { id: 'note', rows: 5, maxLength: 5000, placeholder: tr('Skriv noe du vil huske') }), tr('Notat')), 'start_text');
const clock = el(DATA.secret ? 'div' : 'button', { id: 'clock', title: DATA.secret ? '' : tr('Endre klokka'), onclick: () => DATA.secret || openPanel('klokke') });
const greeting = () => {
  if (S.start_greeting?.trim()) return S.start_greeting.trim();
  const h = new Date().getHours(), name = S.start_name?.trim();
  return (h < 5 ? tr('God natt') : h < 10 ? tr('God morgen') : h < 18 ? tr('God dag') : tr('God kveld')) + (name ? `, ${name}` : '');
};
const siteOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };
const tiles = (id, list) => el('nav', { id, className: 'tiles' }, ...list.map((p) => {
  const site = siteOf(p.url), name = p.title || site;
  return el('a', { href: p.url, title: name }, el('i', { textContent: (site[0] || '?').toUpperCase() }), el('b', { textContent: name }));
}));
const PARTS = {
  logo: [tr('Logo'), () => el('div', { className: 'logo' }, $('#logo').content.cloneNode(true))],
  hello: [tr('Hilsen'), () => !DATA.secret && el('p', { id: 'hello', textContent: greeting() })],
  clock: [tr('Klokke'), () => clock],
  search: [tr('Søkefelt'), () => form],
  count: [tr('Antall blokkerte annonser'), () => !DATA.secret && el('p', { className: 'count' }, el('strong', { textContent: DATA.blocked }), tr(' annonser og sporere blokkert til nå'))],
  links: [tr('Snarveier'), () => !DATA.secret && S.start_link_list.length > 0 && tiles('links', S.start_link_list)],
  marks: [tr('Bokmerker'), () => !DATA.secret && (DATA.marks.length ? tiles('marks', DATA.marks) : el('p', { className: 'dim', textContent: tr('Trykk på stjernen i adressefeltet for å lagre en side her.') }))],
  note: [tr('Notat'), () => !DATA.secret && note],
};
const secret = () => el('div', { className: 'secret' }, el('h2', { textContent: tr('Du er i inkognito') }),
  el('p', { textContent: tr('Når du lukker inkognito, slettes historikken, informasjonskapslene og innloggingene herfra. Utvidelser og lagrede passord er av.') }),
  el('p', { textContent: tr('Filer du laster ned og bokmerker du lager, blir værende. Nettstedene, jobben eller skolen og nettleverandøren kan fortsatt se hva du gjør.') }));

let picture = 'url(/background?__BILDE__)', tick = 0;
function time() {
  clearTimeout(tick);
  if (!clock.isConnected || document.hidden) return;
  const now = showClock(clock, S.clock_style, { date: S.clock_date, seconds: S.clock_seconds });
  label(clock, tr('Klokka er {0}{1}', now, DATA.secret ? '' : tr('. Endre klokka')));
  // En stor klokke krympes til den får plass.
  clock.style.fontSize = '';
  const has = clock.firstChild.scrollWidth, room = clock.parentElement.clientWidth;
  if (has > room) clock.style.fontSize = `${Math.floor(parseFloat(getComputedStyle(clock).fontSize) * room / has)}px`;
  if ($('#hello')) $('#hello').textContent = greeting();
  const step = S.clock_seconds ? 1000 : 60000;
  tick = setTimeout(time, step - Date.now() % step + 5);
}
document.addEventListener('visibilitychange', time);
addEventListener('resize', time);

function draw() {
  const image = S.start_image && !DATA.secret;
  root.className = `start${image ? ` image plate${S.start_plate}` : ''}${S.start_left ? ' left' : ''}${S.start_middle ? ' middle' : ''}${S.start_wide ? ' wide' : ''}`;
  root.dataset.back = image ? '' : S.start_back;
  document.body.style.backgroundImage = image ? `${S.start_plate ? '' : 'linear-gradient(#0007,#0007),'}${picture}` : '';
  clock.className = `clock size${S.clock_size}${S.clock_accent ? ' accent' : ''}`;
  note.value = S.start_text || '';
  $('#page').dataset.tiles = S.start_tiles;
  $('#page').replaceChildren(...S.start_order.filter((id) => S['start_' + id]).map((id) => PARTS[id][1]()).filter(Boolean), ...(DATA.secret ? [secret()] : []));
  time();
}

// ---- panelet ----

const row = (title, hint, control, tag = 'div') => el(tag, { className: 'row' }, el('div', {}, el('b', { textContent: title }), ...(hint ? [el('small', { textContent: hint })] : [])), control);
const syncs = [];
let panel = null;
const sync = () => { if (panel) syncs.forEach((f) => f()); };
/** `f` kjøres nå og hver gang noe er endret. */
const live = (e, f) => { syncs.push(() => f(e)); return e; };
const toggle = (key, title, hint) => row(title, hint, live(el('input', { type: 'checkbox', onchange: (e) => set(key, e.target.checked) }), (i) => { i.checked = S[key]; }), 'label');
const choose = (key, title, options, hint) => row(title, hint, live(label(el('div', { className: 'seg' }, ...options.map(([value, name]) => Object.assign(el('button', { textContent: name, onclick: () => set(key, value) }), { choice: value }))), title), (g) => [...g.children].forEach((b) => b.setAttribute('aria-pressed', b.choice === S[key]))));
const when = (test, ...rows) => live(el('div', {}, ...rows), (e) => { e.hidden = !test(); });
const field = (key, title, props) => el('label', { className: 'field' }, el('b', { textContent: title }), typed(el('input', { type: 'text', value: S[key], ...props }), key, draw));

/** En liste som kan ordnes med pilene eller ved å dra. `fill(x, i)` gir navnet og det som skal stå bak. */
function sorted(list, change, fill) {
  let drag = -1;
  const ul = el('ul', { className: 'tools' });
  return live(ul, () => {
    const all = list(), focus = ul.contains(document.activeElement) && document.activeElement.dataset.f;
    const move = (from, to) => { const x = [...all]; x.splice(to, 0, ...x.splice(from, 1)); change(x); };
    ul.replaceChildren(...all.map((x, i) => {
      const { name, id, rest } = fill(x, i), title = name.textContent || name.value;
      const arrow = (d, text, to) => { const b = label(el('button', { className: 'plain sq', textContent: text, disabled: !all[i + d], onclick: () => move(i, i + d) }), `${to}: ${title}`); b.dataset.f = id + d; return b; };
      const li = el('li', { draggable: name.tagName !== 'INPUT' }, el('span', { className: 'grip', textContent: '⠿', ariaHidden: 'true' }), name, arrow(-1, '↑', tr('Flytt opp')), arrow(1, '↓', tr('Flytt ned')), rest);
      li.ondragstart = (e) => { drag = i; e.dataTransfer.effectAllowed = 'move'; li.classList.add('drag'); };
      li.ondragend = () => { drag = -1; li.classList.remove('drag'); };
      li.ondragover = (e) => { if (drag >= 0) e.preventDefault(); };
      li.ondrop = (e) => { e.preventDefault(); if (drag >= 0 && drag !== i) move(drag, i); };
      return li;
    }));
    if (focus) { const b = $(`[data-f="${focus}"]`, ul); (b?.disabled ? b.parentElement.querySelector('button:not(:disabled)') : b)?.focus(); }
  });
}

const contents = () => [
  el('p', { className: 'dim', textContent: tr('Velg hva som vises, og dra delene i den rekkefølgen du vil ha.') }),
  sorted(() => S.start_order, (x) => set('start_order', x), (id) => {
    const on = label(el('input', { type: 'checkbox', checked: S['start_' + id], onchange: (e) => set('start_' + id, e.target.checked) }), tr('Vis {0}', PARTS[id][0]));
    on.dataset.f = id;
    return { id, name: el('span', { className: 'name', textContent: PARTS[id][0] }), rest: on };
  }),
  when(() => S.start_hello, el('h3', { textContent: tr('Hilsen') }), field('start_name', tr('Navnet ditt'), { maxLength: 40, placeholder: tr('God kveld, …') }), field('start_greeting', tr('Egen tekst i stedet'), { maxLength: 120, placeholder: tr('La stå tom for vanlig hilsen') })),
  el('h3', { textContent: tr('Plassering') }),
  choose('start_middle', tr('Høyde'), [[false, tr('Øverst')], [true, tr('Midt på')]]),
  choose('start_left', tr('Justering'), [[true, tr('Venstre')], [false, tr('Midtstilt')]]),
  choose('start_wide', tr('Bredde'), [[false, tr('Vanlig')], [true, tr('Bred')]]),
];

const clocks = () => [
  toggle('start_clock', tr('Vis klokka')),
  when(() => S.start_clock,
    choose('clock_size', tr('Størrelse'), [[0, tr('Liten')], [1, tr('Vanlig')], [2, tr('Stor')], [3, tr('Størst')]]),
    toggle('clock_accent', tr('Bruk uthevingsfargen')), toggle('clock_seconds', tr('Vis sekunder')), toggle('clock_date', tr('Vis datoen')),
    ...Object.entries(CLOCKS).flatMap(([group, styles]) => [el('h3', { textContent: group }), el('div', { className: 'clocks' }, ...Object.entries(styles).map(([style, name]) => {
      const sample = el('span', { className: 'clock', ariaHidden: 'true' });
      return live(el('button', { className: 'plain', value: style, onclick: () => set('clock_style', style) }, sample, el('span', { textContent: name })), (b) => {
        showClock(sample, style); sample.classList.toggle('accent', S.clock_accent); b.setAttribute('aria-pressed', S.clock_style === style);
      });
    }))])),
];

const links = () => {
  const url = label(el('input', { type: 'text', id: 'newurl', placeholder: 'eksempel.no', autocomplete: 'off', spellcheck: false }), tr('Adresse')), name = label(el('input', { type: 'text', placeholder: tr('Navn (valgfritt)'), maxLength: 60, autocomplete: 'off' }), tr('Navn'));
  url.oninput = () => url.setCustomValidity('');
  const add = (e) => {
    e.preventDefault();
    let u = null;
    const text = url.value.trim();
    try { u = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`); } catch {}
    if (!text || !u || !/^https?:$/.test(u.protocol) || !/\.|^localhost$|^\[/.test(u.hostname)) { url.setCustomValidity(tr('Skriv en nettadresse, for eksempel nrk.no')); return url.reportValidity(); }
    if (S.start_link_list.length >= 60) { url.setCustomValidity(tr('Du kan ha 60 snarveier')); return url.reportValidity(); }
    const list = [...S.start_link_list, { url: u.href, title: name.value.trim() }];
    url.value = name.value = '';
    if (!S.start_links) set('start_links', true);
    set('start_link_list', list);
    url.focus();
  };
  return [
    el('p', { className: 'dim', textContent: tr('Dine egne snarveier er de samme i alle arbeidsområdene.') }),
    el('form', { id: 'addlink', className: 'field', onsubmit: add }, el('b', { textContent: tr('Ny snarvei') }), url, name, el('button', { textContent: tr('Legg til') })),
    sorted(() => S.start_link_list, (x) => set('start_link_list', x), (l, i) => {
      const title = label(el('input', { type: 'text', value: l.title, placeholder: siteOf(l.url), title: l.url, maxLength: 60 }), tr('Navn på {0}', siteOf(l.url)));
      title.onchange = () => set('start_link_list', S.start_link_list.map((x, j) => (j === i ? { ...x, title: title.value.trim() } : x)));
      return { id: 'l' + i, name: title, rest: label(el('button', { className: 'plain sq', textContent: '×', onclick: () => { set('start_link_list', S.start_link_list.filter((_, j) => j !== i)); url.focus(); } }), tr('Fjern {0}', l.title || siteOf(l.url))) };
    }),
    el('h3', { textContent: tr('Utseende') }),
    choose('start_tiles', tr('Form'), [['icons', tr('Ikoner')], ['cards', tr('Kort')], ['names', tr('Bare navn')]], tr('Gjelder også bokmerkene.')),
  ];
};

const BACKS = { '': tr('Ingen'), accent: tr('Utheving'), aurora: tr('Nordlys'), dusk: tr('Skumring'), sea: tr('Hav'), forest: tr('Skog'), berry: tr('Bær'), sun: tr('Sol'), stars: tr('Stjerner'), dots: tr('Prikker'), grid: tr('Ruter'), waves: tr('Bølger') };
const backs = () => {
  const file = el('input', { type: 'file', accept: 'image/*', hidden: true }), wrong = el('p', { className: 'error', hidden: true, textContent: tr('Bildet kunne ikke åpnes. Prøv en JPG- eller PNG-fil.') });
  wrong.setAttribute('role', 'alert');
  // Bildet krympes her, så startsiden åpner raskt.
  file.onchange = async () => {
    const f = file.files[0]; file.value = ''; wrong.hidden = true;
    if (!f) return;
    try {
      const bmp = await createImageBitmap(f), k = Math.min(1, 2560 / Math.max(bmp.width, bmp.height)), c = el('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      const data = c.toDataURL('image/jpeg', 0.85);
      send({ t: 'image', data });
      picture = `url(${data})`; S.start_image = true; draw(); sync();
    } catch { wrong.hidden = false; }
  };
  return [
    el('div', { className: 'backs' }, ...Object.entries(BACKS).map(([id, name]) => {
      const i = el('i'); i.dataset.back = id;
      return live(el('button', { className: 'plain', value: id, onclick: () => { if (S.start_image) set('start_image', false); set('start_back', id); } }, i, name), (b) => b.setAttribute('aria-pressed', !S.start_image && S.start_back === id));
    })),
    row(tr('Eget bilde'), tr('Bildet blir på denne PC-en.'), el('div', { className: 'pick' }, file, el('button', { textContent: tr('Velg bilde …'), onclick: () => file.click() }), live(el('button', { className: 'plain', textContent: tr('Fjern'), onclick: () => set('start_image', false) }), (b) => { b.hidden = !S.start_image; }))),
    wrong,
    when(() => S.start_image, choose('start_plate', tr('Felt bak innholdet'), [[0, tr('Ingen')], [1, tr('Glass')], [2, tr('Tett')]])),
    row(tr('Farger og tema'), tr('Gjelder hele nettleseren.'), el('a', { className: 'button plain', href: 'nattugle://app/settings#utseende', textContent: tr('Endre') })),
  ];
};

const TABS = { innhold: [tr('Innhold'), contents], klokke: [tr('Klokke'), clocks], snarveier: [tr('Snarveier'), links], bakgrunn: [tr('Bakgrunn'), backs] };
function openPanel(tab = 'innhold') {
  if (!panel) {
    let sure = 0;
    const reset = el('button', { className: 'plain', textContent: tr('Tilbake til standard') });
    reset.onclick = () => {
      if (!sure) { reset.textContent = tr('Klikk igjen for å bekrefte'); sure = setTimeout(() => { sure = 0; reset.textContent = tr('Tilbake til standard'); }, 4000); return; }
      clearTimeout(sure); sure = 0; reset.textContent = tr('Tilbake til standard');
      // Snarveiene og notatet er noe brukeren har skrevet, så de beholdes.
      for (const [k, v] of Object.entries(DATA.standard)) if (!['start_link_list', 'start_text'].includes(k) && JSON.stringify(S[k]) !== JSON.stringify(v)) { S[k] = v; send({ t: 'set', key: k, value: v }); }
      for (const i of $$('.field input', panel)) if (i.maxLength === 40) i.value = S.start_name; else if (i.maxLength === 120) i.value = S.start_greeting;
      draw(); sync();
    };
    const tabs = el('div', { className: 'seg', role: 'tablist' }, ...Object.entries(TABS).map(([id, [name]]) => {
      const b = el('button', { id: 'tab-' + id, role: 'tab', textContent: name, onclick: () => show(id) });
      b.setAttribute('aria-controls', 'panel-' + id);
      return b;
    }));
    tabs.onkeydown = (e) => {
      const all = [...tabs.children], i = all.indexOf(document.activeElement) + ({ ArrowRight: 1, ArrowLeft: -1 }[e.key] ?? NaN);
      if (!Number.isNaN(i)) { e.preventDefault(); const b = all.at(i % all.length); b.click(); b.focus(); }
    };
    panel = label(el('aside', { id: 'panel' },
      el('header', {}, el('h2', { textContent: tr('Tilpass startsiden') }), label(el('button', { id: 'done', className: 'plain sq', textContent: '×', onclick: closePanel }), tr('Lukk'))), tabs,
      ...Object.entries(TABS).map(([id, [, make]]) => { const p = el('div', { id: 'panel-' + id, className: 'body', role: 'tabpanel' }, ...make()); p.setAttribute('aria-labelledby', 'tab-' + id); return p; }),
      el('footer', {}, reset)), tr('Tilpass startsiden'));
    document.body.append(panel);
  }
  sync();
  show(tab);
  panel.hidden = false; document.body.classList.add('editing');
  $('#tab-' + tab).focus({ preventScroll: true });
  time();
}
function show(tab) {
  for (const id of Object.keys(TABS)) {
    const b = $('#tab-' + id), on = id === tab;
    b.setAttribute('aria-selected', on); b.setAttribute('aria-pressed', on); b.tabIndex = on ? 0 : -1;
    $('#panel-' + id).hidden = !on;
  }
}
function closePanel() { panel.hidden = true; document.body.classList.remove('editing'); time(); $('#edit-start').focus({ preventScroll: true }); }
addEventListener('keydown', (e) => { if (e.key === 'Escape' && panel && !panel.hidden) closePanel(); });

draw();
if (!DATA.secret) {
  document.body.append(el('button', { id: 'edit-start', className: 'plain', textContent: tr('Tilpass'), onclick: () => openPanel() }));
  // Lenken i innstillingene åpner panelet. Adressen ryddes, så siden er startsiden for resten av nettleseren.
  if (location.hash === '#tilpass') { history.replaceState(null, '', location.pathname); openPanel(); }
}
