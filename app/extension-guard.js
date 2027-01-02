'use strict';
// Biblioteket for utvidelser gir alle de samme svarene. Her får hver utvidelse bare det den har bedt om, og brukeren har godtatt.

const WEB = /^(https?):\/\/(?:[^/?#@]*@)?(\[[^\]]*\]|[^/:?#]+)/;
/** Gir et av mønstrene tilgang til adressen? Stien teller ikke, som i Chrome. */
function covers(patterns, url) {
  const [, scheme, host] = WEB.exec(url) || [];
  if (!host) return false;
  return patterns.some((p) => {
    if (p === '<all_urls>') return true;
    const [, s, h] = /^(\*|https?):\/\/([^/]+)\//.exec(p) || [];
    if (!h || (s !== '*' && s !== scheme)) return false;
    const want = h.replace(/:(\d+|\*)$/, '').toLowerCase(), have = host.toLowerCase();
    return want === '*' || want === have || (want.startsWith('*.') && (have === want.slice(2) || have.endsWith(want.slice(1))));
  });
}

/** Legger kontrollen rundt funksjonene i `lib`, for ett arbeidsområde. */
function guard(lib, ses) {
  const { router } = lib.api.tabs.ctx, clicked = new Map(); // utvidelse → { fane: opphavet brukeren brukte den på }
  const lists = (ext) => { const now = lib.api.permissions.permissionMap.get(ext.id), m = ext.manifest; return [...(now?.permissions || []), ...(now?.origins || []), ...(m.permissions || []), ...(m.host_permissions || [])].filter((p) => typeof p === 'string'); };
  const may = (ext, name) => lists(ext).includes(name);
  const reaches = (ext, url) => covers(lists(ext), url || '');
  const origin = (u) => { try { return new URL(u).origin; } catch { return ''; } };

  /** Brukeren har klikket på utvidelsen, og med `activeTab` får den da vite hvilken side det gjelder. */
  const grant = (id, tabId, url) => { if (tabId === undefined) return; if (!clicked.has(id)) clicked.set(id, new Map()); clicked.get(id).set(tabId, origin(url)); };
  const seesTab = (ext, t) => may(ext, 'tabs') || String(t.url).startsWith(`chrome-extension://${ext.id}/`) || reaches(ext, t.url) || (may(ext, 'activeTab') && !!t.url && clicked.get(ext.id)?.get(t.id) === origin(t.url));
  const bare = ({ url, title, favIconUrl, pendingUrl, ...rest }) => rest;
  const tab = (ext, t) => (t && typeof t === 'object' && !seesTab(ext, t) ? bare(t) : t);
  const win = (ext, w) => (w?.tabs ? { ...w, tabs: w.tabs.map((t) => tab(ext, t)) } : w);

  const wrap = (name, make) => { const { callback, ...opts } = router.getHandler(name); router.handle(name, make(callback), opts); };
  const each = (f) => (run) => async (e, ...a) => { const r = await run(e, ...a); return Array.isArray(r) ? r.map((x) => f(e.extension, x)) : f(e.extension, r); };
  for (const n of ['get', 'getAllInWindow', 'getCurrent', 'create']) wrap(`tabs.${n}`, each(tab));
  for (const n of ['get', 'getCurrent', 'getLastFocused', 'getAll', 'create', 'update']) wrap(`windows.${n}`, each(win));
  // Et søk på adresse eller tittel skal ikke røpe at en side er åpen.
  wrap('tabs.query', (run) => async (e, info = {}, ...a) => (await run(e, info, ...a)).filter((t) => seesTab(e.extension, t) || (info.url === undefined && info.title === undefined)).map((t) => tab(e.extension, t)));
  wrap('tabs.update', each(tab));
  wrap('tabs.insertCSS', (run) => (e, id, ...a) => { const t = lib.api.tabs.ctx.store.getTabById(id); if (!t || !reaches(e.extension, t.getURL())) throw new Error('Cannot access contents of the page'); return run(e, id, ...a); });

  const need = (name) => (run) => (e, ...a) => { if (!may(e.extension, name)) throw new Error(`This requires the ${name} permission`); return run(e, ...a); };
  for (const n of ['getFrame', 'getAllFrames']) wrap(`webNavigation.${n}`, need('webNavigation'));
  for (const n of ['clear', 'create', 'getAll', 'update']) wrap(`notifications.${n}`, need('notifications'));

  const cookieUrl = (c) => `${c.secure ? 'https' : 'http'}://${String(c.domain).replace(/^\./, '')}/`;
  const ownCookie = (ext, c) => reaches(ext, cookieUrl(c));
  const atUrl = (run) => (e, d, ...a) => { if (!reaches(e.extension, d?.url)) throw new Error('No host permissions for cookies at url'); return run(e, d, ...a); };
  for (const n of ['get', 'set', 'remove']) wrap(`cookies.${n}`, (run) => need('cookies')(atUrl(run)));
  wrap('cookies.getAll', (run) => need('cookies')(async (e, d = {}, ...a) => (await run(e, d || {}, ...a)).filter((c) => ownCookie(e.extension, c))));
  wrap('cookies.getAllCookieStores', need('cookies'));

  // ---- det utvidelsene får beskjed om ----

  const send = router.sendEvent.bind(router);
  /** Argumentene slik utvidelsen får se dem, eller ingenting når den ikke skal ha beskjeden. */
  const seen = (ext, name, a) => {
    if (name.startsWith('cookies.')) return may(ext, 'cookies') && ownCookie(ext, a[0].cookie) ? a : null;
    if (name.startsWith('webNavigation.')) return may(ext, 'webNavigation') ? a : null;
    if (name === 'tabs.onCreated') return [tab(ext, a[0])];
    if (name === 'tabs.onUpdated') { const all = seesTab(ext, a[2]), change = all ? a[1] : bare(a[1]); return Object.keys(change).length ? [a[0], change, tab(ext, a[2])] : null; }
    if (name === 'windows.onCreated' || name === 'windows.onBoundsChanged') return [win(ext, a[0])];
    return a;
  };
  router.sendEvent = (id, name, ...a) => {
    if (id) {
      const t = name === 'browserAction.onClicked' ? a[0] : name === 'contextMenus.onClicked' ? a[1] : null;
      if (t) grant(id, t.id, t.url);
    }
    for (const to of id ? [id] : new Set((router.listeners.get(name) || []).map((l) => l.extensionId))) {
      const ext = ses.extensions.getExtension(to), out = !ext ? null : id ? a : seen(ext, name, a);
      if (out) send(to, name, ...out);
    }
  };
  return { grant, may, reaches };
}

module.exports = { guard, covers };
