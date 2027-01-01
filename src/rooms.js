// Arbeidsområdene, brukt både på velkomstsiden og på siden der de endres.
const COLORS = [[tr('Standard'), ''], [tr('Blå'), '#5b8def'], [tr('Turkis'), '#2fb5b0'], [tr('Grønn'), '#4caf6e'], [tr('Gul'), '#d9a520'], [tr('Oransje'), '#e8803a'], [tr('Rød'), '#dd5a5a'], [tr('Rosa'), '#d9669f'], [tr('Lilla'), '#9a78e0']];
/** Første farge som ikke er i bruk, så nye områder er lette å skille. */
const freeColor = (rooms) => (COLORS.slice(1).find(([, c]) => !rooms.some((r) => r.color === c)) || COLORS[1])[1];
function swatches(value, pick) {
  const box = el('div', { className: 'swatches' }, ...COLORS.map(([name, c]) => {
    const b = el('button', { type: 'button', className: 'swatch', title: name, onclick: () => pick(c) });
    b.style.background = c || 'var(--dim)';
    b.setAttribute('aria-label', name);
    b.setAttribute('aria-pressed', c === value);
    return b;
  }));
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', tr('Farge'));
  return box;
}
