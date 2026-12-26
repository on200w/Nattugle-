const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
let { rooms, room } = DATA, sure = null;
function draw() {
  const focus = document.activeElement?.dataset?.f;
  list.replaceChildren(...rooms.map((r) => {
    const name = el('input', { type: 'text', value: r.name, maxLength: 30, onchange: () => send({ t: 'room-set', id: r.id, name: name.value }) });
    name.dataset.f = 'n' + r.id;
    name.setAttribute('aria-label', 'Navn på arbeidsområdet');
    const here = r.id === room;
    const go = el('button', { textContent: here ? 'Du er her' : 'Bytt hit', disabled: here, onclick: () => send({ t: 'room-go', id: r.id }) });
    const x = el('button', { className: 'plain', textContent: sure === r.id ? 'Slett alt i området' : 'Slett …', disabled: rooms.length < 2, onclick: () => { if (sure !== r.id) { sure = r.id; draw(); return; } sure = null; send({ t: 'room-remove', id: r.id }); } });
    x.dataset.f = 'x' + r.id;
    return el('div', { className: 'row room' }, el('div', { className: 'pick' }, name, swatches(r.color, (color) => send({ t: 'room-set', id: r.id, color }))), el('div', { className: 'pick' }, x, go));
  }));
  if (focus) document.querySelector(`[data-f="${focus}"]`)?.focus();
}
add.onsubmit = (e) => { e.preventDefault(); const n = fresh.value.trim(); if (!n) return fresh.focus(); send({ t: 'room-add', name: n, color: freeColor(rooms), go: true }); fresh.value = ''; };
nattugle.on((m) => { if (m.t === 'rooms') { ({ rooms, room } = m); draw(); } });
draw();
if (location.hash === '#ny') fresh.focus();
