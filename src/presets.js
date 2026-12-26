const PRESETS = [
  ['Standard', '', ''], ['Midnatt', '#12172b', '#8ea2ff'], ['Skog', '#16241d', '#7fd1a0'], ['Hav', '#0e2a36', '#5cc8e8'],
  ['Plomme', '#2a1830', '#e59be8'], ['Glo', '#2b1a16', '#ff9d6c'], ['Kull', '#101010', '#d8d8d8'],
  ['Papir', '#e6e0d4', '#8a4b20'], ['Himmel', '#cfe2f3', '#1d5fa8'], ['Rose', '#f3d3da', '#a82850'], ['Mynte', '#cfeadd', '#16704a'],
];
/** Knappene for ferdige farger. `pick(base, accent)` kalles når en velges. */
const presetButtons = (pick) => PRESETS.map(([name, base, accent]) => {
  const b = el('button', { className: 'preset', onclick: () => pick(base, accent) }, el('i'), name);
  b.firstChild.style.background = base ? `linear-gradient(135deg, ${base} 55%, ${accent} 55%)` : 'linear-gradient(135deg, #1b1e23 50%, #dfe3e8 50%)';
  b.dataset.base = base; b.dataset.accent = accent;
  return b;
});
