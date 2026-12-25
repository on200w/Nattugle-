((cfg) => {
  'use strict';
  const top = window === window.top;
  const port = top && window.chrome && window.chrome.webview;
  if (cfg.gpc) try { Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true, configurable: true }); } catch {}

  // Stilark
  const sheets = [];
  const apply = () => {
    const missing = sheets.filter((s) => !document.adoptedStyleSheets.includes(s));
    if (missing.length) document.adoptedStyleSheets = [...document.adoptedStyleSheets, ...missing];
  };
  const addCss = (css) => {
    if (!css) return;
    const s = new CSSStyleSheet();
    s.replaceSync(css);
    sheets.push(s);
    apply();
  };
  addCss(cfg.css);

  // Prosedyrefiltre (uBlock-syntaks utover vanlig CSS)
  const rx = (a) => {
    const m = /^\/(.+)\/([imsu]*)$/.exec(a);
    return m ? new RegExp(m[1], m[2]) : { test: (s) => s.includes(a) };
  };
  const cssProp = (arg, pseudo) => {
    const i = arg.indexOf(':');
    const name = arg.slice(0, i).trim();
    const val = arg.slice(i + 1).trim();
    const re = /^\/.+\/$/.test(val) ? rx(val) : { test: (s) => s === val };
    return (e) => re.test(getComputedStyle(e, pseudo).getPropertyValue(name));
  };
  const ops = {
    'css-selector': (a) => (els, first) =>
      first ? [...document.querySelectorAll(a)] : els.flatMap((e) => {
        if (/^\s*[>+~]/.test(a) || /^\s/.test(a)) {
          const scope = /^\s*[+~]/.test(a) ? e.parentElement : e;
          if (!scope) return [];
          e.setAttribute('data-nattugle-scope', '');
          try { return [...scope.querySelectorAll('[data-nattugle-scope]' + a)]; } finally { e.removeAttribute('data-nattugle-scope'); }
        }
        return e.matches(a) ? [e] : [];
      }),
    'has-text': (a) => { const r = rx(a); return (els) => els.filter((e) => r.test(e.textContent)); },
    'min-text-length': (a) => (els) => els.filter((e) => e.textContent.length >= +a),
    'matches-css': (a) => { const t = cssProp(a, null); return (els) => els.filter(t); },
    'matches-css-before': (a) => { const t = cssProp(a, '::before'); return (els) => els.filter(t); },
    'matches-css-after': (a) => { const t = cssProp(a, '::after'); return (els) => els.filter(t); },
    'matches-path': (a) => { const r = rx(a); return (els) => (r.test(location.pathname + location.search) ? els : []); },
    'matches-attr': (a) => {
      const m = /^"?(.+?)"?(?:="?(.*?)"?)?$/.exec(a);
      const n = rx(m[1]);
      const v = m[2] === undefined ? null : rx(m[2]);
      return (els) => els.filter((e) => [...e.attributes].some((x) => (n.exec ? n.test(x.name) : x.name === m[1]) && (!v || v.test(x.value))));
    },
    upward: (a) => (els) => els.map((e) => {
      if (!/^\d+$/.test(a)) return e.parentElement && e.parentElement.closest(a);
      for (let i = +a; i > 0 && e; i--) e = e.parentElement;
      return e;
    }).filter(Boolean),
    xpath: (a) => (els, first) => (first ? [document] : els).flatMap((e) => {
      const r = document.evaluate(a, e, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
      return Array.from({ length: r.snapshotLength }, (_, i) => r.snapshotItem(i)).filter((x) => x.nodeType === 1);
    }),
  };
  const act = (e, action) => {
    if (!action) { if (e.style.display !== 'none') e.style.setProperty('display', 'none', 'important'); return; }
    const arg = action.arg;
    if (action.type === 'remove') e.remove();
    else if (action.type === 'style') { if (e.dataset.nattugleStyle !== '1') { e.style.cssText += ';' + arg; e.dataset.nattugleStyle = '1'; } }
    else if (action.type === 'remove-attr') { const r = rx(arg); for (const x of [...e.attributes]) if (r.exec ? r.test(x.name) : x.name === arg) e.removeAttribute(x.name); }
    else if (action.type === 'remove-class') { const r = rx(arg); for (const c of [...e.classList]) if (r.exec ? r.test(c) : c === arg) e.classList.remove(c); }
  };
  const procs = [];
  for (const p of cfg.proc) {
    try {
      const steps = p.selector.map((s) => { if (!ops[s.type]) throw 0; return ops[s.type](s.arg); });
      // Rene CSS-regler med egen stil kan ligge i stilarket.
      if (p.selector.length === 1 && p.selector[0].type === 'css-selector' && p.action && p.action.type === 'style') addCss(`${p.selector[0].arg}{${p.action.arg}}`);
      else procs.push({ steps, action: p.action });
    } catch {}
  }
  const runProcs = () => {
    for (const p of procs) {
      try {
        let els = null;
        for (let i = 0; i < p.steps.length; i++) {
          if (i === 0 && p.steps.length > 0) els = p.steps[0](els || [document.documentElement], true);
          else els = p.steps[i](els, false);
          if (!els.length) break;
        }
        for (const e of new Set(els)) act(e, p.action);
      } catch {}
    }
  };

  // Generiske regler: spør nettleseren kun om klasser og id-er som finnes på siden.
  const seen = new Set();
  let classes = [], ids = [];
  const note = (e) => {
    if (e.id && typeof e.id === 'string' && !seen.has('#' + e.id)) { seen.add('#' + e.id); ids.push(e.id); }
    for (const c of e.classList) if (!seen.has(c)) { seen.add(c); classes.push(c); }
  };
  const generic = cfg.generic && port;
  const ask = () => {
    if (!generic || !(classes.length || ids.length)) return;
    port.postMessage({ t: 'css', classes: classes.splice(0, 3000), ids: ids.splice(0, 3000) });
    if (classes.length || ids.length) setTimeout(ask, 50);
  };
  if (port) {
    const collapse = (url) => {
      for (const e of document.querySelectorAll('iframe,img')) if (e.src === url) e.style.setProperty('display', 'none', 'important');
    };
    port.addEventListener('message', (m) => {
      if (!m.data) return;
      if (m.data.t === 'css') addCss(m.data.css);
      // Skjul tomrommet etter en blokkert ramme eller et blokkert bilde.
      if (m.data.t === 'gone') { collapse(m.data.url); setTimeout(collapse, 700, m.data.url); }
    });
    let dirty = false;
    addEventListener('input', (e) => { if (e.isTrusted && !dirty) { dirty = true; port.postMessage({ t: 'dirty' }); } }, true);
    let login = false;
    addEventListener('input', (e) => { if (e.isTrusted && !login && e.target.type === 'password') { login = true; port.postMessage({ t: 'login' }); } }, true);
  }

  let pending = new Set(), timer = 0;
  const flush = () => {
    timer = 0;
    if (generic) for (const n of pending) { note(n); for (const e of n.querySelectorAll('[class],[id]')) note(e); }
    pending.clear();
    ask();
    if (procs.length) runProcs();
  };
  const schedule = () => { if (!timer) timer = setTimeout(flush, 60); };
  if (generic || procs.length) {
    new MutationObserver((ms) => {
      for (const m of ms) {
        if (m.type === 'attributes') { if (generic) note(m.target); }
        else for (const n of m.addedNodes) if (n.nodeType === 1) pending.add(n);
      }
      schedule();
    }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'id'] });
  }
  addEventListener('DOMContentLoaded', () => { apply(); schedule(); });
  addEventListener('load', () => { apply(); schedule(); });
})
