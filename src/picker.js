(() => {
  const port = window['__NATTUGLE_PORT__'];
  delete window['__NATTUGLE_PORT__'];
  if (window.__nattuglePick) return window.__nattuglePick();
  const host = document.createElement('div');
  host.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647';
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `<style>
    .box{position:fixed;background:rgba(220,60,60,.28);outline:2px solid #dc3c3c;border-radius:3px}
    .bar{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);display:flex;gap:14px;align-items:center;padding:10px 16px;border-radius:10px;background:#1b1e23;color:#f1f3f5;font:14px/1.4 "Segoe UI",sans-serif;pointer-events:auto;box-shadow:0 4px 18px rgba(0,0,0,.35)}
    button{font:inherit;padding:4px 12px;border:0;border-radius:6px;background:#3a3f48;color:inherit;cursor:pointer}</style>
    <div class=box hidden></div><div class=bar><span></span><button></button></div>`;
  const box = root.querySelector('.box'), text = root.querySelector('span'), btn = root.querySelector('button');
  document.documentElement.append(host);
  let cur = null;
  const show = () => {
    const r = cur.getBoundingClientRect();
    box.hidden = false;
    box.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
  };
  const name = (e) => {
    const steady = (s) => /^[a-z_-][\w-]*$/i.test(s) && !/\d{4,}/.test(s);
    if (e.id && steady(e.id) && document.querySelectorAll('#' + CSS.escape(e.id)).length === 1) return '#' + CSS.escape(e.id);
    const c = [...e.classList].filter(steady).slice(0, 4).map((x) => '.' + CSS.escape(x)).join('');
    return e.localName + c;
  };
  const selector = (e) => {
    let s = name(e), p = e;
    if (s[0] !== '#' && document.querySelectorAll(s).length > 1) {
      if (!s.includes('.')) s += `:nth-of-type(${[...e.parentElement.children].filter((x) => x.localName === e.localName).indexOf(e) + 1})`;
      for (let i = 0; i < 4 && (p = p.parentElement) && p !== document.body && document.querySelectorAll(s).length > 1; i++) {
        s = name(p) + ' > ' + s;
        if (s[0] === '#') break;
      }
    }
    return s;
  };
  const ok = (e) => e && e !== document.documentElement && e !== document.body && e !== host;
  const inBar = (e) => e.composedPath()[0] === host || e.target === host;
  const move = (e) => { if (inBar(e)) return; const t = document.elementFromPoint(e.clientX, e.clientY); if (ok(t)) { cur = t; show(); } };
  const swallow = (e) => { if (!inBar(e)) { e.preventDefault(); e.stopImmediatePropagation(); } };
  const click = (e) => {
    if (inBar(e)) return;
    swallow(e);
    if (!cur) return;
    const sel = selector(cur), style = document.createElement('style');
    style.textContent = sel + '{display:none!important}';
    document.documentElement.append(style);
    port.post({ t: 'pick', sel });
    stop();
    text.textContent = tr('Skjult. Regelen ligger i innstillingene.');
    btn.textContent = tr('Angre');
    btn.onclick = () => { style.remove(); port.post({ t: 'unpick' }); done(); };
    setTimeout(done, 7000);
  };
  const key = (e) => {
    if (e.key === 'Escape') { swallow(e); done(); port.post({ t: 'pick', sel: '' }); }
    if (e.key === 'ArrowUp' && cur && ok(cur.parentElement)) { swallow(e); cur = cur.parentElement; show(); }
  };
  const events = [['mousemove', move], ['mousedown', swallow], ['mouseup', swallow], ['pointerdown', swallow], ['click', click], ['keydown', key]];
  const stop = () => { box.hidden = true; events.forEach(([n, f]) => window.removeEventListener(n, f, true)); delete window.__nattuglePick; };
  const done = () => { stop(); host.remove(); };
  window.__nattuglePick = () => { done(); port.post({ t: 'pick', sel: '' }); };
  events.forEach(([n, f]) => window.addEventListener(n, f, true));
  text.textContent = tr('Klikk på det du vil skjule. Pil opp velger et større område.');
  btn.textContent = tr('Avbryt');
  btn.onclick = () => window.__nattuglePick();
})();
