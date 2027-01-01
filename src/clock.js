// Klokka på startsiden, og de små prøvene av den når brukeren velger stil. Utseendet er i pages.css.
const CLOCKS = {
  Skrift: { thin: tr('Tynn'), bold: tr('Fet'), classic: tr('Klassisk'), italic: tr('Kursiv'), narrow: tr('Smal'), wide: tr('Luftig'), poster: tr('Plakat'), hand: tr('Håndskrift'), type: tr('Skrivemaskin'), digital: tr('Digital') },
  Effekter: { outline: tr('Kontur'), shade: tr('Toning'), neon: tr('Neon'), retro: tr('Retro') },
  Former: { stack: tr('Stablet'), cards: tr('Kort'), flip: tr('Bladtavle'), segment: tr('Vekkerklokke'), dots: tr('Prikker'), binary: tr('Binær'), words: tr('Med ord'), ring: tr('Ring'), day: tr('Dagslinje') },
  Visere: { hands: tr('Vanlig'), simple: tr('Enkel'), numbers: tr('Tall'), roman: tr('Romertall'), station: tr('Stasjon') },
};
/** Tiden slik man sier den, til nærmeste fem minutter. */
const spoken = (h, m) => {
  const n = Math.round(m / 5) % 12, en = document.documentElement.lang === 'en';
  // På norsk hører «ti på halv» til neste time, på engelsk først «twenty-five to».
  const hour = (en ? 'twelve one two three four five six seven eight nine ten eleven' : 'tolv ett to tre fire fem seks sju åtte ni ti elleve').split(' ')[(h + (n > (en ? 6 : 3) || m > 57 ? 1 : 0)) % 12];
  const parts = en
    ? ['', 'five past ', 'ten past ', 'quarter past ', 'twenty past ', 'twenty-five past ', 'half past ', 'twenty-five to ', 'twenty to ', 'quarter to ', 'ten to ', 'five to ']
    : ['', 'fem over ', 'ti over ', 'kvart over ', 'ti på halv ', 'fem på halv ', 'halv ', 'fem over halv ', 'ti over halv ', 'kvart på ', 'ti på ', 'fem på '];
  return parts[n] + hour;
};
const showClock = (() => {
  const NS = 'http://www.w3.org/2000/svg';
  const span = (text, className = '') => Object.assign(document.createElement('span'), { textContent: text, className });
  const draw = (w, h) => {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svg.style.aspectRatio = `${w}/${h}`;
    const add = (tag, at, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(at)) e.setAttribute(k, v); if (text) e.textContent = text; svg.append(e); return e; };
    return [svg, add];
  };
  const faces = {
    hands: (add) => { for (let i = 0; i < 12; i++) add('path', { d: i % 3 ? 'M50 7v4' : 'M50 7v8', class: 'tick', transform: `rotate(${i * 30} 50 50)` }); },
    simple: () => {},
    station: (add) => { for (let i = 0; i < 60; i++) add('path', { d: i % 5 ? 'M50 5v3' : 'M50 5v11', class: i % 5 ? 'tick' : 'tick big', transform: `rotate(${i * 6} 50 50)` }); },
    numbers: (add) => names(add, [...Array(12)].map((_, i) => i || 12)),
    roman: (add) => names(add, 'XII I II III IV V VI VII VIII IX X XI'.split(' ')),
  };
  const names = (add, list) => list.forEach((n, i) => add('text', { x: 50 + 38 * Math.sin(i * Math.PI / 6), y: 50 - 38 * Math.cos(i * Math.PI / 6), class: 'name' }, String(n)));
  const face = (style) => (t, [h, m, s]) => {
    const [svg, add] = draw(100, 100), hand = (d, cls, deg) => add('path', { d, class: cls, transform: `rotate(${deg} 50 50)` });
    add('circle', { cx: 50, cy: 50, r: 48, class: 'face' });
    faces[style](add);
    hand('M50 54V28', 'hour', (h % 12) * 30 + m / 2); hand('M50 56V15', 'minute', m * 6);
    if (s) hand('M50 60V13', 'second', s * 6);
    add('circle', { cx: 50, cy: 50, r: 3, class: 'pin' });
    t.replaceChildren(svg);
  };
  // Hvert siffer i en vekkerklokke har sju streker: a øverst, så med klokka rundt, og g i midten.
  const BARS = ['M3 1h8', 'M13 3v8', 'M13 15v8', 'M3 25h8', 'M1 15v8', 'M1 3v8', 'M3 13h8'], LIT = ['012345', '12', '01346', '01236', '1256', '02356', '023456', '012', '0123456', '012356'];
  // Tall i 5 × 7 prikker, en rad per siffer i 32-tallsystemet.
  const DOTS = ['ehjlphe', '4c4444e', 'eh1248v', 'v2421he', '26aiv22', 'vgu11he', '68guhhe', 'v124888', 'ehhehhe', 'ehhf12c'];
  const shapes = {
    stack: (t, parts) => t.replaceChildren(...parts.map((x) => span(x))),
    cards: (t, parts) => t.replaceChildren(...parts.map((x) => span(x))),
    flip: (t, parts) => t.replaceChildren(...parts.flatMap((x, i) => [...(i ? [span(':', 'colon')] : []), ...[...x].map((c) => span(c, 'leaf'))])),
    segment: (t, parts) => {
      const [svg, add] = draw(parts.length * 40 - 7, 28);
      parts.forEach((x, i) => {
        [...x].forEach((c, j) => BARS.forEach((d, b) => add('path', { d, class: LIT[c].includes(b) ? 'on' : 'off', transform: `translate(${i * 40 + j * 18 + 1} 1)` })));
        if (i) for (const y of [9, 19]) add('circle', { cx: i * 40 - 3.5, cy: y, r: 1.6, class: 'fill' });
      });
      t.replaceChildren(svg);
    },
    dots: (t, parts) => {
      const [svg, add] = draw(parts.length * 14 - 3, 7);
      parts.forEach((x, i) => {
        [...x].forEach((c, j) => [...DOTS[c]].forEach((r, y) => { for (let k = 0; k < 5; k++) add('circle', { cx: i * 14 + j * 6 + k + .5, cy: y + .5, r: .42, class: parseInt(r, 32) >> (4 - k) & 1 ? 'fill' : 'off' }); }));
        if (i) for (const y of [2.5, 4.5]) add('circle', { cx: i * 14 - 1.5, cy: y, r: .42, class: 'fill' });
      });
      t.replaceChildren(svg);
    },
    // En kolonne per siffer, og prikkene nedenfra er 1, 2, 4 og 8.
    binary: (t, parts) => {
      const [svg, add] = draw(parts.length * 24 - 4, 40);
      parts.forEach((x, i) => [...x].forEach((c, j) => { for (let b = 0; b < 4; b++) add('circle', { cx: i * 24 + j * 10 + 5, cy: 35 - b * 10, r: 3.8, class: c >> b & 1 ? 'fill' : 'off' }); }));
      t.replaceChildren(svg);
    },
    words: (t, [h, m]) => { t.textContent = spoken(+h, +m); },
    ring: (t, parts, time) => {
      const [svg, add] = draw(100, 100), part = +parts[1] / 60;
      add('circle', { cx: 50, cy: 50, r: 46, class: 'track' });
      add('circle', { cx: 50, cy: 50, r: 46, class: 'part', pathLength: 100, 'stroke-dasharray': `${part * 100} 100`, transform: 'rotate(-90 50 50)' });
      t.replaceChildren(svg, span(time));
    },
    day: (t, [h, m], time) => { const bar = span('', 'bar'), done = span(''); done.style.width = `${(+h * 60 + +m) / 14.4}%`; bar.append(done); t.replaceChildren(span(time), bar); },
    ...Object.fromEntries(Object.keys(faces).map((f) => [f, face(f)])),
  };
  return (e, style, { date = false, seconds = false } = {}) => {
    const now = new Date(), parts = [now.getHours(), now.getMinutes(), ...(seconds ? [now.getSeconds()] : [])].map((n) => String(n).padStart(2, '0')), time = parts.join(':');
    e.dataset.style = style;
    let t = e.firstElementChild;
    if (!t) e.append(t = span('', 'time'));
    if (shapes[style]) shapes[style](t, parts, time); else t.textContent = time;
    let d = e.querySelector('.date');
    if (!date) d?.remove();
    else { if (!d) e.append(d = span('', 'date')); d.textContent = now.toLocaleDateString(document.documentElement.lang, { weekday: 'long', day: 'numeric', month: 'long' }); }
    return parts.slice(0, 2).join(':');
  };
})();
