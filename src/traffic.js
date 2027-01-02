const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
let R = { items: [] }, rules = null, shown = [];
const two = (n) => String(n).padStart(2, '0');
const clock = (ms) => { const d = new Date(ms); return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, '0')}`; };
function why(i) {
  if (!rules) return tr('Leter etter regelen …');
  const x = rules[i];
  if (!x) return tr('Ingen regel funnet. Det kan være svindelvernet, eller listene er oppdatert siden.');
  return `${x.list || tr('Dine egne regler')}: ${x.rule}`;
}

function draw() {
  const q = $('find').value.trim().toLowerCase(), host = $('host').value;
  shown = R.items.map((x, i) => ({ ...x, i })).filter((x) => (!host || x.host === host) && (!q || `${x.url} ${rules?.[x.i]?.rule} ${rules?.[x.i]?.list}`.toLowerCase().includes(q)));
  $('list').replaceChildren(...shown.map((x) => el('div', { className: 'hit' },
    el('b', { textContent: [`#${x.i + 1}`, clock(x.time), x.type, x.method, x.host, ...(x.replaced ? [tr('erstattet med en ufarlig utgave')] : [])].join(' · ') }),
    el('code', { textContent: x.url }),
    el('small', {}, el('code', { textContent: why(x.i) })),
    el('small', { textContent: tr('Bedt om av {0}', x.source || '?') }))));
}

nattugle.on((m) => {
  if (m.t === 'rules') { rules = m.rules; if (!rules) $('said').textContent = tr('Reglene kunne ikke leses.'); rules = rules || []; draw(); return; }
  if (m.t !== 'report') return;
  R = m.report;
  $('page').textContent = R.page;
  $('bar').hidden = !R.items.length;
  $('sum').textContent = !R.items.length ? tr('Ingenting å vise. Åpne listen fra skjoldet på siden du lurer på.') : R.total > R.items.length ? tr('{0} blokkert. De første {1} vises.', R.total, R.items.length) : tr('{0} blokkert', R.total);
  const hosts = [...R.items.reduce((all, x) => all.set(x.host, (all.get(x.host) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1]);
  $('host').replaceChildren(el('option', { value: '', textContent: tr('Alle nettsteder') }), ...hosts.map(([h, n]) => el('option', { value: h, textContent: `${h} (${n})` })));
  $('host').value = hosts.some(([h]) => h === R.host) ? R.host : '';
  draw();
});
$('find').oninput = draw;
$('host').onchange = draw;
$('copy').onclick = () => {
  send({ t: 'copy', text: shown.map((x) => [clock(x.time), x.type, x.method, x.url, why(x.i), x.source].join('\t')).join('\n') });
  $('said').textContent = tr('Listen er kopiert.');
};
send({ t: 'report' });
