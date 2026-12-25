const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const mb = (n) => (n < 1e6 ? Math.max(1, Math.round(n / 1e3)) + ' kB' : (n / 1e6).toLocaleString('nb', { maximumFractionDigits: 1 }) + ' MB');
const states = { completed: 'Ferdig', cancelled: 'Avbrutt', interrupted: 'Stoppet av en feil' };
function show(list) {
  if (!list.length) return d.replaceChildren(el('p', { className: 'dim', textContent: 'Ingen nedlastinger siden Nattugle ble startet.' }));
  d.replaceChildren(...list.map((x) => {
    const button = (text, act, cls = 'plain') => el('button', { textContent: text, className: cls, onclick: () => send({ t: 'download', act, id: x.id }) });
    const going = x.state === 'progressing';
    const text = going ? (x.paused ? 'Venter' : x.total ? `${mb(x.got)} av ${mb(x.total)}` : mb(x.got)) : `${states[x.state] || x.state}${x.state === 'completed' ? ', ' + mb(x.got) : ''}`;
    const bar = going && x.total ? [el('progress', { max: x.total, value: x.got })] : [];
    return el('div', { className: 'row' }, el('div', {}, el('b', { textContent: x.name }), el('small', { textContent: `${text} · ${x.from}` }), ...bar),
      el('div', { className: 'pick' }, ...(going ? [button('Avbryt', 'cancel')] : x.state === 'completed' ? [button('Åpne', 'open'), button('Vis i mappen', 'show')] : [])));
  }));
}
nattugle.on((m) => { if (m.t === 'downloads') show(m.list); });
send({ t: 'downloads' });
