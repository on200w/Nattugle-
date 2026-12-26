const PRESETS = [
  ['Standard', '', ''], ['Midnatt', '#12172b', '#8ea2ff'], ['Skog', '#16241d', '#7fd1a0'], ['Hav', '#0e2a36', '#5cc8e8'],
  ['Plomme', '#2a1830', '#e59be8'], ['Glo', '#2b1a16', '#ff9d6c'], ['Kull', '#101010', '#d8d8d8'],
  ['Nordlys', '#0d2030', '#5cf0b0'], ['Neon', '#170f30', '#ff66cc'], ['Rav', '#261c0b', '#ffc33d'], ['Vin', '#300e1c', '#ff8ba3'], ['Terminal', '#06140b', '#4dff7c'],
  ['Papir', '#e6e0d4', '#8a4b20'], ['Himmel', '#cfe2f3', '#1d5fa8'], ['Rose', '#f3d3da', '#a82850'], ['Mynte', '#cfeadd', '#16704a'],
  ['Vanilje', '#f5e8bd', '#855400'], ['Lavendel', '#dcd4f4', '#5b3cab'], ['Salvie', '#d3dcc8', '#46602c'], ['Snø', '#edf1f6', '#2559d0'],
];
/** Knappene for ferdige farger. `pick(base, accent)` kalles når en velges. */
const presetButtons = (pick) => PRESETS.map(([name, base, accent]) => {
  const b = el('button', { className: 'preset', onclick: () => pick(base, accent) }, el('i', {}, el('span'), el('span')), name);
  // Et lite vindu i fargene: grunnfargen, siden og en fane i uthevingsfargen.
  const [tab, page] = b.firstChild.children, light = base && parseInt(base.slice(1, 3), 16) > 128;
  b.firstChild.style.background = base || 'linear-gradient(115deg, #1b1e23 50%, #dfe3e8 50%)';
  tab.style.background = accent || '#7d8794';
  page.style.background = base ? `color-mix(in srgb, ${base} ${light ? 45 : 82}%, #fff)` : 'linear-gradient(115deg, #30353d 42%, #fff 42%)';
  b.dataset.base = base; b.dataset.accent = accent;
  return b;
});
