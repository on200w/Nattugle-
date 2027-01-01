const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
let marks = DATA.marks;
const field = document.getElementById('find'); // `find` alene er en funksjon i nettleseren
const host = (u) => { try { return new URL(u).hostname; } catch { return ''; } };
function draw() {
  const q = field.value.trim().toLowerCase();
  const hits = marks.map((m, i) => ({ ...m, i })).filter((m) => !q || `${m.title} ${m.url} ${m.folder || ''}`.toLowerCase().includes(q));
  const groups = new Map();
  for (const m of hits) { const f = m.folder || ''; if (!groups.has(f)) groups.set(f, []); groups.get(f).push(m); }
  const names = [...groups.keys()].sort((a, b) => a.localeCompare(b, document.documentElement.lang));
  list.replaceChildren(...names.map((f) => {
    const x = el('button', { className: 'plain', textContent: tr('Slett mappen'), onclick: () => { if (x.dataset.sure) return send({ t: 'folder-delete', folder: f }); x.dataset.sure = 1; x.textContent = tr('Slett {0} bokmerker', marks.filter((m) => m.folder === f || (m.folder || '').startsWith(f + '/')).length); } });
    return el('section', {}, el('div', { className: 'folder' }, el('h2', { textContent: f.replaceAll('/', ' / ') || tr('Bokmerkelinjen') }), ...(f && !q ? [x] : [])),
      ...groups.get(f).map((m) => {
        const d = el('button', { className: tr('plain sq'), textContent: '×', onclick: () => send({ t: 'mark-delete', i: m.i, url: m.url }) });
        d.setAttribute('aria-label', tr('Slett ') + (m.title || m.url));
        return el('div', { className: 'line' }, el('a', { href: m.url }, el('b', { textContent: m.title || m.url }), el('span', { textContent: host(m.url) })), d);
      }));
  }));
  none.hidden = hits.length > 0;
  none.textContent = marks.length ? tr('Ingen treff.') : tr('Ingen bokmerker ennå. Trykk på stjernen i adressefeltet for å lagre en side.');
}
field.oninput = draw;
nattugle.on((m) => { if (m.t === 'marks') { marks = m.list; draw(); } });
draw();
