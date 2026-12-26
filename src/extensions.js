const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
$('find').onclick = () => send({ t: 'ext-find' });
$('update').onclick = () => send({ t: 'ext-update' });
nattugle.on((m) => {
  if (m.t !== 'extensions') return;
  popular($('popular'), m.list.map((x) => x.id));
  $('none').hidden = m.list.length > 0;
  $('update').hidden = !m.list.length;
  $('list').replaceChildren(...m.list.map((x) => {
    const box = (label, on, t) => { const i = el('input', { type: 'checkbox', checked: on, onchange: () => send({ t, id: x.id, on: i.checked }) }); i.setAttribute('aria-label', `${label}: ${x.name}`); return i; };
    const on = box('På', x.on, 'ext-on');
    return el('section', { className: 'card' },
      el('div', { className: 'row' }, el('div', { className: 'who' }, x.icon ? el('img', { src: x.icon, alt: '' }) : el('i'), el('div', {}, el('b', { textContent: x.name }), el('small', { textContent: `Versjon ${x.version}${x.error ? '. Kunne ikke startes i Nattugle.' : ''}` }))), on),
      ...(x.about ? [el('p', { textContent: x.about })] : []),
      ...(x.blocks ? [el('p', { className: 'dim', textContent: 'Denne vil blokkere trafikk selv. Den delen virker trolig ikke, for Nattugles egen blokkering går foran.' })] : []),
      el('details', {}, el('summary', { textContent: 'Tillatelser' }), el('ul', {}, ...(x.allowed.length ? x.allowed : ['ingen spesielle']).map((p) => el('li', { textContent: p[0].toUpperCase() + p.slice(1) })))),
      el('label', { className: 'row' }, el('div', {}, el('b', { textContent: 'Vis knappen i verktøylinjen' })), box('Vis knappen', x.pinned, 'ext-pin')),
      el('div', { className: 'pick' }, ...(x.options ? [el('button', { className: 'plain', textContent: 'Innstillinger', disabled: !x.on, onclick: () => send({ t: 'ext-options', id: x.id }) })] : []), el('button', { className: 'plain', textContent: 'Fjern …', onclick: () => send({ t: 'ext-remove', id: x.id }) })));
  }));
});
send({ t: 'extensions' });
