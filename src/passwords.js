const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
let P = { list: [], never: [], state: 'ok', on: true }, editing = null, waiting = null;
const host = (o) => new URL(o).host;
const TROUBLE = { off: tr('Windows lar ikke Nattugle kryptere på denne PC-en, så passord kan ikke lagres.'), broken: tr('De lagrede passordene kunne ikke leses. Det skjer hvis de er flyttet fra en annen PC eller en annen Windows-bruker.') };
const HIDDEN = '••••••••••';

function draw() {
  $('on').checked = P.on;
  $('trouble').hidden = P.state === 'ok';
  $('trouble').textContent = TROUBLE[P.state] || '';
  for (const id of ['new', 'fetch', 'on']) $(id).disabled = P.state !== 'ok';
  $('export').disabled = !P.list.length;
  const q = $('find').value.trim().toLowerCase();
  const hits = P.list.filter((x) => !q || `${x.origin} ${x.user}`.toLowerCase().includes(q)).sort((a, b) => host(a.origin).replace(/^www\./, '').localeCompare(host(b.origin).replace(/^www\./, ''), 'nb') || a.user.localeCompare(b.user, 'nb'));
  $('list').replaceChildren(...hits.map((x) => {
    const name = tr('{0} på {1}', x.user || tr('uten brukernavn'), host(x.origin)), code = el('code', { textContent: HIDDEN });
    const b = (text, label, onclick) => { const e = el('button', { className: 'plain', textContent: text, onclick }); e.setAttribute('aria-label', `${label}: ${name}`); return e; };
    const show = b(tr('Vis'), tr('Vis passordet'), () => { if (code.textContent !== HIDDEN) { code.textContent = HIDDEN; show.textContent = tr('Vis'); return; } waiting = (p) => { code.textContent = p; show.textContent = tr('Skjul'); }; send({ t: 'password-show', id: x.id }); });
    const drop = b(tr('Slett'), tr('Slett'), () => { if (drop.dataset.sure) return send({ t: 'password-delete', id: x.id }); drop.dataset.sure = 1; drop.textContent = tr('Slett helt?'); });
    return el('div', { className: 'line login' }, el('div', {}, el('b', { textContent: host(x.origin) + (x.origin.startsWith('http:') ? tr(' (ikke kryptert side)') : '') }), el('span', { textContent: x.user || tr('Uten brukernavn') })), code,
      show, b(tr('Kopier'), tr('Kopier passordet'), () => send({ t: 'password-copy', id: x.id })), b(tr('Endre'), tr('Endre'), () => { waiting = (p) => edit(x, p); send({ t: 'password-show', id: x.id }); }), drop);
  }));
  $('none').hidden = hits.length > 0;
  $('none').textContent = P.list.length ? tr('Ingen treff.') : tr('Ingen passord ennå. Nattugle spør om å lagre når du logger inn et sted.');
  $('nevers').hidden = !P.never.length;
  $('never').replaceChildren(...P.never.map((o) => { const x = el('button', { textContent: '×', onclick: () => send({ t: 'password-never', origin: o }) }); x.setAttribute('aria-label', tr('Spør igjen på ') + host(o)); return el('span', { className: 'chip' }, host(o), x); }));
}
function edit(x, password = '') {
  editing = x;
  $('edit').hidden = false;
  $('url').value = x ? x.origin : ''; $('user').value = x ? x.user : ''; $('pass').value = password;
  $(x ? 'pass' : 'url').focus();
}
function shut() { $('edit').hidden = true; $('pass').value = ''; editing = null; }

/** Leser en CSV-fil med anførselstegn. Skilletegnet er komma, semikolon eller tabulator. */
function csv(text) {
  text = text.replace(/^\uFEFF/, '');
  const first = text.split(/\r?\n/, 1)[0], sep = [',', ';', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = [[]];
  let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += c; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === sep) { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; rows.push([]); }
    else cell += c;
  }
  rows.at(-1).push(cell);
  return rows.filter((r) => r.length > 1);
}
$('fetch').onclick = () => $('file').click();
$('file').onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const [head, ...rows] = csv(await f.text()), names = (head || []).map((h) => h.trim().toLowerCase());
  e.target.value = '';
  const at = (...n) => names.findIndex((h) => n.includes(h)), u = at('url', 'login_uri', 'website', 'hostname', 'web site'), n = at('username', 'login_username', 'login', 'user', 'email'), p = at('password', 'login_password');
  if (u < 0 || p < 0) { $('said').textContent = tr('Filen ser ikke ut som en passordliste fra en nettleser.'); return; }
  send({ t: 'password-import', list: rows.map((r) => ({ url: r[u] || '', user: r[n] || '', password: r[p] || '' })) });
};
$('export').onclick = () => send({ t: 'password-export' });
$('new').onclick = () => edit(null);
$('cancel').onclick = shut;
$('edit').onsubmit = (e) => { e.preventDefault(); send({ t: 'password-save', id: editing?.id, url: $('url').value, user: $('user').value.trim(), password: $('pass').value }); };
$('on').onchange = (e) => send({ t: 'password-on', on: e.target.checked });
$('find').oninput = draw;
nattugle.on((m) => {
  if (m.t === 'password') { const f = waiting; waiting = null; f?.(m.password); }
  if (m.t !== 'passwords') return;
  P = m;
  if ('added' in m) $('said').textContent = m.added ? tr('{0} passord er hentet. Husk å slette filen.', m.added) : tr('Ingen nye passord i filen.');
  if ('saved' in m) { $('said').textContent = m.saved ? tr('Passordet er lagret.') : tr('Kunne ikke lagre. Sjekk adressen, og at kontoen ikke finnes fra før.'); if (m.saved) shut(); }
  draw();
});
send({ t: 'passwords' });
