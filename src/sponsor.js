// Hopper over sponsede deler i YouTube-videoer og viser dem i gult på tidslinjen, med data fra SponsorBlock (sponsor.ajay.app, CC BY-NC-SA 4.0).
// Bare de fire første tegnene av en kontrollsum sendes, så tjenesten ikke får vite hvilken video det er.
(() => {
  if (window !== window.top) return;
  const kinds = ['sponsor', 'selfpromo', 'interaction'];
  let id = '', parts = [], undone = new Set(), toast, marks, drawn = '';
  const current = () => new URLSearchParams(location.search).get('v') || (/^\/(?:shorts|embed|live)\/([\w-]{11})/.exec(location.pathname) || [])[1] || '';
  const load = async () => {
    const v = current();
    if (v === id) return;
    id = v; parts = []; undone = new Set();
    draw();
    if (!v) return;
    try {
      const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v));
      const hex = [...new Uint8Array(sum).slice(0, 2)].map((b) => b.toString(16).padStart(2, '0')).join('');
      const r = await fetch(`https://sponsor.ajay.app/api/skipSegments/${hex}?categories=${encodeURIComponent(JSON.stringify(kinds))}`, { credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (!r.ok) return;
      const hit = (await r.json()).find((x) => x.videoID === v);
      if (hit && id === v) parts = hit.segments.filter((s) => (s.actionType || 'skip') === 'skip' && s.votes >= -1).map((s) => s.segment);
      draw();
    } catch {}
  };
  const style = new CSSStyleSheet();
  style.replaceSync(`.nattugle-sponsor{position:absolute;inset:0;z-index:42;pointer-events:none;transform:scaleY(.667);transition:transform .1s}
div:hover>.nattugle-sponsor{transform:none}
.nattugle-sponsor>i{position:absolute;top:0;height:100%;min-width:3px;background:#ffc93c}
.nattugle-sponsor>i.av{opacity:.4}`);
  /** Tidslinjen bygges om av YouTube når som helst, så dette kalles jevnlig og gjør bare noe når noe er endret. */
  const draw = () => {
    const player = document.querySelector('#movie_player'), bar = player?.querySelector('.ytp-progress-bar'), length = player?.querySelector('video')?.duration;
    // Mens YouTube viser en annonse, er tidslinjen annonsens.
    const list = bar && length > 0 && length < Infinity && !player.matches('.ad-showing') ? parts.filter(([a, b]) => a < length && b > a) : [];
    const now = JSON.stringify([id, length, list, [...undone]]);
    if (now === drawn && (!list.length || marks?.parentNode === bar)) return;
    drawn = now;
    marks?.remove();
    if (!list.length) return;
    if (!document.adoptedStyleSheets.includes(style)) document.adoptedStyleSheets.push(style);
    marks = document.createElement('div');
    marks.className = 'nattugle-sponsor';
    for (const [a, b] of list) {
      const i = document.createElement('i');
      i.style.left = `${a / length * 100}%`;
      i.style.width = `${(Math.min(b, length) - a) / length * 100}%`;
      i.classList.toggle('av', undone.has(a));
      marks.append(i);
    }
    bar.append(marks);
  };
  const say = (video, from) => {
    toast?.remove();
    toast = document.createElement('div');
    toast.style.cssText = 'position:fixed;left:24px;bottom:24px;z-index:2147483647;display:flex;gap:12px;align-items:center;padding:10px 14px;border-radius:10px;background:#1b1e23;color:#f1f3f5;font:14px/1.4 "Segoe UI",sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.35)';
    const b = document.createElement('button');
    b.textContent = 'Angre'; b.style.cssText = 'font:inherit;padding:4px 12px;border:0;border-radius:6px;background:#3a3f48;color:inherit;cursor:pointer';
    b.onclick = () => { undone.add(from); draw(); video.currentTime = from; toast.remove(); };
    toast.append('Hoppet over reklame i videoen', b);
    (document.fullscreenElement || document.documentElement).append(toast);
    setTimeout((t) => t.remove(), 5000, toast);
  };
  document.addEventListener('timeupdate', (e) => {
    const video = e.target;
    if (!(video instanceof HTMLVideoElement) || document.querySelector('.ad-showing')) return;
    const t = video.currentTime;
    const p = parts.find(([a, b]) => t >= a && t < b - 0.4 && !undone.has(a));
    if (p) { video.currentTime = Math.min(p[1], video.duration || p[1]); say(video, p[0]); }
  }, true);
  document.addEventListener('yt-navigate-finish', load);
  addEventListener('DOMContentLoaded', load);
  document.addEventListener('durationchange', draw, true);
  setInterval(() => { load(); draw(); }, 1000);
})();
