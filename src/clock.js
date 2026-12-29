// Klokka på startsiden, og de små prøvene av den i innstillingene. Stilene er i pages.css.
const showClock = (() => {
  const NS = 'http://www.w3.org/2000/svg';
  const face = () => {
    const svg = document.createElementNS(NS, 'svg'), add = (tag, at) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(at)) e.setAttribute(k, v); svg.append(e); return e; };
    svg.setAttribute('viewBox', '0 0 100 100');
    add('circle', { cx: 50, cy: 50, r: 48, class: 'face' });
    for (let i = 0; i < 12; i++) add('path', { d: i % 3 ? 'M50 7v4' : 'M50 7v8', class: 'tick', transform: `rotate(${i * 30} 50 50)` });
    return Object.assign(svg, { hour: add('path', { d: 'M50 54V28', class: 'hour' }), minute: add('path', { d: 'M50 56V15', class: 'minute' }), pin: add('circle', { cx: 50, cy: 50, r: 3, class: 'pin' }) });
  };
  return (e, style, date) => {
    const now = new Date(), time = now.toLocaleTimeString('nb', { hour: '2-digit', minute: '2-digit' }), [h, m] = time.split(/\D/);
    e.dataset.style = style;
    let t = e.firstElementChild;
    if (!t) e.append(t = Object.assign(document.createElement('span'), { className: 'time' }));
    if (style === 'hands') {
      if (!t.querySelector('svg')) t.replaceChildren(face());
      const s = t.firstChild;
      s.hour.setAttribute('transform', `rotate(${(h % 12) * 30 + m / 2} 50 50)`);
      s.minute.setAttribute('transform', `rotate(${m * 6} 50 50)`);
    } else if (style === 'stack') t.replaceChildren(...[h, m].map((x) => Object.assign(document.createElement('span'), { textContent: x })));
    else t.textContent = time;
    let d = e.querySelector('.date');
    if (!date) d?.remove();
    else { if (!d) e.append(d = Object.assign(document.createElement('span'), { className: 'date' })); d.textContent = now.toLocaleDateString('nb', { weekday: 'long', day: 'numeric', month: 'long' }); }
    return time;
  };
})();
