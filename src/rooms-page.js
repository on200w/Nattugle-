const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
let { rooms, room, lock_leave: leave, lock_minutes: minutes } = DATA, sure = null, form = null;
/** Skjemaet for låsen til ett område. Det lages én gang, så det brukeren har skrevet, blir stående når listen tegnes på nytt. */
function lockForm(r) {
  const field = (f, text) => { const input = el('input', { type: 'password', autocomplete: 'off', maxLength: 200 }); input.dataset.f = f; return { input, label: el('label', {}, text, input) }; };
  const now = field('lnow', r.lock === 'pin' ? tr('Nåværende PIN') : tr('Nåværende passord')), code = field('lcode', r.lock ? tr('Ny PIN eller nytt passord') : tr('PIN eller passord')), again = field('lagain', tr('Skriv det en gang til')), error = el('p', { className: 'error', role: 'alert' });
  const close = () => { form = null; draw(); };
  const post = (c) => { error.textContent = ''; send({ t: 'room-lock', id: r.id, now: now.input.value, code: c }); };
  const box = el('form', { className: 'lock', onsubmit: (e) => {
    e.preventDefault();
    if (r.lock && !now.input.value) return now.input.focus();
    if ([...code.input.value].length < 4) { error.textContent = tr('Bruk minst fire tegn.'); return code.input.focus(); }
    if (code.input.value !== again.input.value) { error.textContent = tr('De to feltene er ikke like.'); return again.input.focus(); }
    post(code.input.value);
  } }, ...(r.lock ? [now.label] : []), code.label, again.label, error,
  el('small', { textContent: tr('Skriver du bare tall, blir det en PIN. Glemmer du koden, kan ingen hente den frem igjen. Da må området slettes med alt i.') }),
  el('small', { textContent: tr('Låsen skjuler faner, bokmerker, historikk, nedlastinger og passord for andre som bruker Nattugle på PC-en. Navnet på området vises fortsatt. Dataene blir ikke kryptert av låsen, så den stopper ikke noen som leter i filene på disken.') }),
  el('div', { className: 'pick' }, el('button', { textContent: r.lock ? tr('Bytt') : tr('Sett lås') }), ...(r.lock ? [el('button', { type: 'button', className: 'plain', textContent: tr('Fjern låsen'), onclick: () => { if (!now.input.value) { error.textContent = tr('Skriv koden du har nå.'); return now.input.focus(); } post(''); } })] : []), el('button', { type: 'button', className: 'plain', textContent: tr('Avbryt'), onclick: close })));
  form = { id: r.id, box, error, now: now.input, close };
  draw();
  (r.lock ? now : code).input.focus();
}
function draw() {
  const focus = document.activeElement?.dataset?.f;
  if (form && !rooms.some((r) => r.id === form.id && !r.shut)) form = null;
  list.replaceChildren(...rooms.flatMap((r) => {
    const name = el('input', { type: 'text', value: r.name, maxLength: 30, onchange: () => send({ t: 'room-set', id: r.id, name: name.value }) });
    name.dataset.f = 'n' + r.id;
    name.setAttribute('aria-label', tr('Navn på arbeidsområdet'));
    const here = r.id === room;
    const go = el('button', { textContent: here ? tr('Du er her') : r.shut ? tr('Lås opp') : tr('Bytt hit'), disabled: here, onclick: () => send({ t: 'room-go', id: r.id }) });
    // Har området lås, spør Nattugle selv før det slettes. Det siste området kan bare slettes når koden er glemt.
    const x = el('button', { className: 'plain', textContent: sure === r.id ? tr('Slett alt i området') : tr('Slett …'), disabled: rooms.length < 2, onclick: () => { if (sure !== r.id && !r.lock) { sure = r.id; draw(); return; } sure = null; send({ t: 'room-remove', id: r.id }); } });
    x.dataset.f = 'x' + r.id;
    const lock = el('button', { className: 'plain', textContent: r.shut ? tr('Låst') : r.lock ? tr('Endre lås') : tr('Sett lås'), disabled: !!r.shut, onclick: () => lockForm(r) });
    lock.dataset.f = 'l' + r.id;
    return [el('div', { className: 'row room' }, el('div', { className: 'pick' }, name, swatches(r.color, (color) => send({ t: 'room-set', id: r.id, color }))), el('div', { className: 'pick' }, x, lock, go)), ...(form?.id === r.id ? [form.box] : [])];
  }));
  autolock.hidden = !rooms.some((r) => r.lock);
  const auto = el('input', { type: 'checkbox', checked: leave, onchange: () => send({ t: 'set', key: 'lock_leave', value: auto.checked }) });
  auto.dataset.f = 'auto';
  const seg = el('div', { className: 'seg' }, ...[[5, '5 min'], [15, '15 min'], [60, '1 time'], [0, tr('Aldri')]].map(([n, text]) => { const b = el('button', { textContent: text, onclick: () => send({ t: 'set', key: 'lock_minutes', value: n }) }); b.setAttribute('aria-pressed', n === minutes); b.dataset.f = 'm' + n; return b; }));
  autolock.replaceChildren(el('h2', { textContent: tr('Når områder låses') }), el('p', { className: 'dim', textContent: tr('Områder med lås er alltid låst når Nattugle starter, og låses når PC-en låses eller går i dvale.') }),
    el('label', { className: 'row' }, el('div', {}, el('b', { textContent: tr('Lås når jeg går til et annet område') })), auto),
    el('div', { className: 'row' }, el('div', {}, el('b', { textContent: tr('Lås når området ikke er brukt på') }), el('small', { textContent: tr('Lyd og video teller som bruk.') })), seg));
  if (focus) document.querySelector(`[data-f="${focus}"]`)?.focus();
}
add.onsubmit = (e) => { e.preventDefault(); const n = fresh.value.trim(); if (!n) return fresh.focus(); send({ t: 'room-add', name: n, color: freeColor(rooms), go: true }); fresh.value = ''; };
nattugle.on((m) => {
  if (m.t === 'rooms') { ({ rooms, room, lock_leave: leave, lock_minutes: minutes } = m); draw(); }
  if (m.t === 'locked' && m.id === form?.id) { if (m.error) { form.error.textContent = m.error; form.now.value = ''; } else form.close(); }
});
draw();
if (location.hash === '#ny') fresh.focus();
