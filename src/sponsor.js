// Hopper over sponsede deler i YouTube-videoer med data fra SponsorBlock (sponsor.ajay.app, CC BY-NC-SA 4.0).
// Bare de fire første tegnene av en kontrollsum sendes, så tjenesten ikke får vite hvilken video det er.
(() => {
  if (window !== window.top) return;
  const kinds = ['sponsor', 'selfpromo', 'interaction'];
  let id = '', parts = [], undone = new Set(), toast;
  const current = () => new URLSearchParams(location.search).get('v') || (/^\/(?:shorts|embed|live)\/([\w-]{11})/.exec(location.pathname) || [])[1] || '';
  const load = async () => {
    const v = current();
    if (v === id) return;
    id = v; parts = []; undone = new Set();
    if (!v) return;
    try {
      const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v));
      const hex = [...new Uint8Array(sum).slice(0, 2)].map((b) => b.toString(16).padStart(2, '0')).join('');
      const r = await fetch(`https://sponsor.ajay.app/api/skipSegments/${hex}?categories=${encodeURIComponent(JSON.stringify(kinds))}`, { credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (!r.ok) return;
      const hit = (await r.json()).find((x) => x.videoID === v);
      if (hit && id === v) parts = hit.segments.filter((s) => (s.actionType || 'skip') === 'skip' && s.votes >= -1).map((s) => s.segment);
    } catch {}
  };
  const say = (video, from) => {
    toast?.remove();
    toast = document.createElement('div');
    toast.style.cssText = 'position:fixed;left:24px;bottom:24px;z-index:2147483647;display:flex;gap:12px;align-items:center;padding:10px 14px;border-radius:10px;background:#1b1e23;color:#f1f3f5;font:14px/1.4 "Segoe UI",sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.35)';
    const b = document.createElement('button');
    b.textContent = 'Angre'; b.style.cssText = 'font:inherit;padding:4px 12px;border:0;border-radius:6px;background:#3a3f48;color:inherit;cursor:pointer';
    b.onclick = () => { undone.add(from); video.currentTime = from; toast.remove(); };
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
  setInterval(load, 1500);
})();
