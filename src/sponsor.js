// Hopper over sponsede deler i YouTube-videoer og viser dem i gult på tidslinjen, med data fra SponsorBlock (sponsor.ajay.app, CC BY-NC-SA 4.0).
// Bare de fire første tegnene av en kontrollsum sendes, så tjenesten ikke får vite hvilken video det er.
(() => {
  if (window !== window.top) return;
  const kinds = ['sponsor', 'selfpromo', 'interaction'];
  let id = '', parts = [], undone = new Set(), toast, marks, drawn = '', from = -1, chosen = -1;
  const current = () => new URLSearchParams(location.search).get('v') || (/^\/(?:shorts|embed|live)\/([\w-]{11})/.exec(location.pathname) || [])[1] || '';
  /** Flere seere melder ofte inn den samme delen litt ulikt. De slås sammen, så det blir ett hopp. */
  const join = (list) => list.sort((x, y) => x[0] - y[0]).reduce((all, [a, b]) => {
    const last = all.at(-1);
    if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b); else all.push([a, b]);
    return all;
  }, []);
  const at = (t) => parts.find(([a, b]) => t >= a && t < b - 0.4);
  /** Spilleren må selv få vite om hoppet. Flyttes bare videoen, kan den stoppe med «Noe gikk galt». */
  const go = (video, t) => {
    from = t;
    const player = video.closest('#movie_player');
    if (player?.seekTo) player.seekTo(t, true); else video.currentTime = t;
  };
  const load = async () => {
    const v = current();
    if (v === id) return;
    id = v; parts = []; undone = new Set(); from = chosen = -1;
    draw();
    if (!v) return;
    try {
      const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v));
      const hex = [...new Uint8Array(sum).slice(0, 2)].map((b) => b.toString(16).padStart(2, '0')).join('');
      const r = await fetch(`https://sponsor.ajay.app/api/skipSegments/${hex}?categories=${encodeURIComponent(JSON.stringify(kinds))}`, { credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (!r.ok) return;
      const hit = (await r.json()).find((x) => x.videoID === v);
      if (hit && id === v) parts = join(hit.segments.filter((s) => (s.actionType || 'skip') === 'skip' && s.votes >= -1).map((s) => s.segment));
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
  const say = (video, start) => {
    toast?.remove();
    toast = document.createElement('div');
    toast.style.cssText = 'position:fixed;left:24px;bottom:24px;z-index:2147483647;display:flex;gap:12px;align-items:center;padding:10px 14px;border-radius:10px;background:#1b1e23;color:#f1f3f5;font:14px/1.4 "Segoe UI",sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.35)';
    const b = document.createElement('button');
    b.textContent = 'Angre'; b.style.cssText = 'font:inherit;padding:4px 12px;border:0;border-radius:6px;background:#3a3f48;color:inherit;cursor:pointer';
    b.onclick = () => { undone.add(start); draw(); go(video, start); toast.remove(); };
    toast.append('Hoppet over reklame i videoen', b);
    (document.fullscreenElement || document.documentElement).append(toast);
    setTimeout((t) => t.remove(), 5000, toast);
  };
  // Den som selv spoler inn i en del, vil se den. Da hoppes det ikke, og spilleren får ikke to ordrer på en gang.
  document.addEventListener('seeking', (e) => {
    const video = e.target;
    if (!(video instanceof HTMLVideoElement) || Math.abs(video.currentTime - from) < 1) return;
    from = -1;
    const p = at(video.currentTime);
    chosen = p && video.currentTime > p[0] + 0.5 ? p[0] : -1;
  }, true);
  document.addEventListener('timeupdate', (e) => {
    const video = e.target;
    if (!(video instanceof HTMLVideoElement) || video.seeking || document.querySelector('.ad-showing')) return;
    const p = at(video.currentTime);
    if (!p) { chosen = -1; return; }
    if (undone.has(p[0]) || chosen === p[0]) return;
    go(video, Math.min(p[1], video.duration || p[1]));
    say(video, p[0]);
  }, true);
  document.addEventListener('yt-navigate-finish', load);
  addEventListener('DOMContentLoaded', load);
  document.addEventListener('durationchange', draw, true);
  setInterval(() => { load(); draw(); }, 1000);
})();
