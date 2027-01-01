'use strict';
// Menyene slik de ser ut i vinduet. Innholdet kommer fra menus.js. Lastes etter ui.js, som har ikonene.
const Menus = (() => {
  let levels = [], before = null; // én meny per nivå: { box, items, at, from }

  const top = () => levels.at(-1);
  const usable = (m, i) => m.items[i] && !m.items[i].line && !m.items[i].off;

  function mark(m, i) {
    m.at = i;
    m.rows.forEach((r, n) => r?.classList.toggle('on', n === i));
    if (i < 0) m.box.removeAttribute('aria-activedescendant'); else { m.box.setAttribute('aria-activedescendant', m.rows[i].id); m.rows[i].scrollIntoView({ block: 'nearest' }); }
  }
  function step(m, d, from = m.at) {
    for (let n = 1; n <= m.items.length; n++) { const i = (from + d * n + m.items.length * n) % m.items.length; if (usable(m, i)) return mark(m, i); }
  }
  function drop(depth) { while (levels.length > depth) { const m = levels.pop(); m.box.remove(); m.from?.setAttribute('aria-expanded', 'false'); } }

  function row(m, x, i, depth) {
    if (x.line) { const hr = el('div', { className: 'line' }); hr.setAttribute('role', 'separator'); return hr; }
    const sign = el('i');
    if (x.image) sign.append(el('img', { src: x.image, alt: '' }));
    // Arbeidsområdet som vises, får en hake i sin egen farge. De andre får en prikk.
    else if (x.checked) sign.append(icon('check')); else if (x.color) sign.append(el('b')); else if (x.sign) sign.append(icon(x.sign));
    if (x.color) sign.style.color = x.color; else if (x.checked) sign.className = 'yes';
    const r = el('div', { className: 'item' + (x.off ? ' off' : '') + (x.checked && x.color ? ' now' : ''), id: `meny-${depth}-${i}` }, sign, el('span', { textContent: x.label }), ...(x.locked ? [icon('lock')] : []), el('kbd', { textContent: x.key || '' }));
    if (x.items) { r.append(icon('right')); r.setAttribute('aria-haspopup', 'menu'); r.setAttribute('aria-expanded', 'false'); }
    r.setAttribute('role', x.kind ? `menuitem${x.kind}` : 'menuitem');
    if (x.kind) r.setAttribute('aria-checked', !!x.checked);
    if (x.off) r.setAttribute('aria-disabled', 'true');
    if (x.locked) { r.classList.add('locked'); r.setAttribute('aria-label', tr('{0}, låst', x.label)); }
    r.onpointermove = () => {
      if (m.at === i && (!x.items || levels.length > depth + 1)) return;
      drop(depth + 1);
      mark(m, x.off ? -1 : i);
      if (x.items && !x.off) sub(m);
    };
    r.onclick = () => { if (!x.off) { mark(m, i); choose(m); } };
    return r;
  }

  function add(items, at, from = null) {
    const depth = levels.length, box = el('div', { className: 'menu', tabIndex: -1 }), m = { box, items, from, at: -1 };
    box.setAttribute('role', 'menu');
    m.rows = items.map((x, i) => row(m, x, i, depth));
    box.classList.toggle('bare', !items.some((x) => x.sign || x.color || x.kind || x.image));
    box.append(...m.rows);
    if (at.w) box.style.minWidth = `${at.w}px`;
    $('#menus').append(box);
    levels.push(m);
    // Får den ikke plass til høyre, åpnes den mot venstre. Er den for høy, kan den rulles.
    const w = box.offsetWidth, h = box.offsetHeight, x = at.x + w > innerWidth - 8 ? (at.flip ?? innerWidth - 8) - w : at.x;
    box.style.left = `${Math.max(8, x)}px`;
    box.style.top = `${Math.max(8, Math.min(at.y, innerHeight - 8 - h))}px`;
    return m;
  }
  function sub(m) {
    const r = m.rows[m.at].getBoundingClientRect(), e = m.rows[m.at];
    e.setAttribute('aria-expanded', 'true');
    return add(m.items[m.at].items, { x: r.right + 2, y: r.top - 6, flip: r.left - 2 }, e);
  }
  function choose(m) {
    const x = m.items[m.at];
    if (!x) return;
    if (x.items) { if (levels.at(-1) === m) mark(sub(m), 0); return; }
    close();
    send('menu-pick', { n: x.n });
  }
  /** `tell` er usann når nettleseren selv har lukket menyen. */
  function close(tell = false, at = {}) {
    if (!levels.length) return;
    drop(0);
    $('#menus').hidden = true;
    document.body.classList.remove('menuopen');
    if (before?.isConnected) before.focus({ preventScroll: true });
    before = null;
    if (tell) send('menu-close', at);
  }

  function key(k) {
    const m = top();
    if (!m) return;
    if (k === 'Escape' || k === 'ArrowLeft') { if (levels.length > 1) drop(levels.length - 1); else if (k === 'Escape') close(true); }
    else if (k === 'ArrowDown') step(m, 1);
    else if (k === 'ArrowUp') step(m, -1, m.at < 0 ? 0 : m.at);
    else if (k === 'Home') step(m, 1, -1);
    else if (k === 'End') step(m, -1, 0);
    else if (k === 'ArrowRight') { if (m.items[m.at]?.items) step(sub(m), 1, -1); }
    else if (k === 'Enter' || k === ' ') choose(m);
    else if (k === 'Tab') close(true);
    else if (k.length === 1) { for (let n = 1; n <= m.items.length; n++) { const i = (m.at + n) % m.items.length; if (usable(m, i) && m.items[i].label.toLowerCase().startsWith(k.toLowerCase())) return mark(m, i); } }
  }

  function open({ items, at }) {
    close();
    const now = document.activeElement;
    $('#menus').hidden = false;
    document.body.classList.add('menuopen');
    const m = add(items, at);
    // Skrivefeltet beholder fokus og markering, så klipp ut og lim inn virker.
    if (now?.tagName !== 'INPUT') { before = now === document.body ? null : now; m.box.focus({ preventScroll: true }); }
  }

  const all = $('#menus');
  all.onmousedown = (e) => e.preventDefault();
  all.onpointerdown = (e) => { if (e.target === all) close(true, e.button ? {} : { x: e.clientX, y: e.clientY }); };
  all.oncontextmenu = (e) => e.preventDefault();
  return { open, close, key, shown: () => levels.length > 0 };
})();
