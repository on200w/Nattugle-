const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const mb = (n) => (n < 1e6 ? Math.max(1, Math.round(n / 1e3)) + ' kB' : n < 1e9 ? (n / 1e6).toLocaleString(document.documentElement.lang, { maximumFractionDigits: 1 }) + ' MB' : (n / 1e9).toLocaleString(document.documentElement.lang, { maximumFractionDigits: 2 }) + ' GB');
const left = (s) => (s < 60 ? tr('{0} sek igjen', Math.max(1, Math.round(s))) : s < 3600 ? tr('{0} min igjen', Math.round(s / 60)) : tr('{0} t {1} min igjen', Math.floor(s / 3600), Math.round(s % 3600 / 60)));
const states = { completed: tr('Ferdig'), cancelled: tr('Avbrutt'), interrupted: tr('Stoppet av en feil') };
function status(x) {
  if (x.state !== 'progressing') return `${states[x.state] || x.state}${x.state === 'completed' ? ', ' + mb(x.got) : ''}`;
  if (x.waiting) return tr('Venter på svar');
  const size = x.total ? tr('{0} av {1}', mb(x.got), mb(x.total)) : mb(x.got);
  if (x.problem === 'lenke') return tr('Lenken er utløpt. Last ned filen på nytt fra nettstedet, så fortsetter den her · {0}', size);
  if (x.problem) return tr('Mistet forbindelsen, prøver igjen · {0}', size);
  if (x.paused) return tr('På pause · {0}', size);
  return [size, x.speed && `${mb(x.speed)}/s`, x.speed && x.total && left((x.total - x.got) / x.speed), x.parts > 1 && tr('{0} deler', x.parts)].filter(Boolean).join(' · ');
}
// Radene blir stående og får bare ny tekst, så et klikk ikke går tapt mens tallene endrer seg.
let rows = new Map();
function row(x) {
  const buttons = x.state === 'completed' ? [[tr('Åpne'), 'open'], [tr('Vis i mappen'), 'show']] : x.state !== 'progressing' ? [] : [...(x.waiting ? [] : [x.paused ? [tr('Fortsett'), 'resume'] : [tr('Pause'), 'pause']]), [tr('Avbryt'), 'cancel']];
  const key = JSON.stringify([buttons, !!x.total]);
  let r = rows.get(x.id);
  if (r?.key !== key) {
    const text = el('small'), bar = x.state === 'progressing' && x.total ? el('progress') : '';
    r = { key, text, bar, top: el('div', { className: 'row' }, el('div', {}, el('b', { textContent: x.name }), text, bar),
      el('div', { className: 'pick' }, ...buttons.map(([t, act]) => el('button', { textContent: t, className: 'plain', onclick: () => send({ t: 'download', act, id: x.id }) })))) };
  }
  r.text.textContent = `${status(x)} · ${x.from}`;
  if (r.bar) { r.bar.max = x.total; r.bar.value = x.got; }
  return r;
}
function show(list) {
  if (!list.length) return d.replaceChildren(el('p', { className: 'dim', textContent: tr('Ingen nedlastinger siden Nattugle ble startet.') }));
  rows = new Map(list.map((x) => [x.id, row(x)]));
  const want = [...rows.values()].map((r) => r.top);
  if (want.length !== d.children.length || want.some((e, i) => d.children[i] !== e)) d.replaceChildren(...want);
}
nattugle.on((m) => { if (m.t === 'downloads') show(m.list); });
send({ t: 'downloads' });
