'use strict';
// Nattugle ser på trafikken selv, og da får utvidelsene aldri motorens egne meldinger om den (chrome.webRequest).
// Bitwarden trenger dem for å vite at en innlogging er sendt. Her får utvidelsene beskjed, men de kan ikke stoppe eller endre noe.
const { covers } = require('./extension-guard');

const ALL = { urls: ['<all_urls>'] };
const TYPES = { mainFrame: 'main_frame', subFrame: 'sub_frame', xhr: 'xmlhttprequest', cspReport: 'csp_report', webSocket: 'websocket' };
const EVENTS = ['onBeforeRequest', 'onBeforeRedirect', 'onResponseStarted', 'onCompleted', 'onErrorOccurred'];

/** Passer adressen med mønsteret, også stien? */
function matches(pattern, url) {
  if (!covers([pattern], url)) return false;
  const path = /^[^:]+:\/\/[^/]+(\/.*)$/.exec(pattern)?.[1];
  if (!path || path === '/*') return true;
  const u = new URL(url), want = path.split('*').map((s) => s.replace(/[\\^$.+?()[\]{}|]/g, '\\$&')).join('.*');
  return new RegExp(`^${want}$`).test(u.pathname + u.search);
}

const frameId = (f) => (f.parent ? f.frameTreeNodeId : 0);
function details(d) {
  const out = { requestId: String(d.id), url: d.url, method: d.method, type: TYPES[d.resourceType] || d.resourceType, tabId: d.webContentsId || -1, frameId: d.webContentsId ? 0 : -1, parentFrameId: -1, timeStamp: d.timestamp };
  // Rammen kan være borte når svaret kommer.
  try { if (d.frame && d.resourceType !== 'mainFrame') { out.frameId = frameId(d.frame); if (d.frame.parent) out.parentFrameId = frameId(d.frame.parent); if (/^https?:/.test(d.frame.origin)) out.initiator = d.frame.origin; } } catch {}
  for (const [to, from] of [['statusCode', 'statusCode'], ['statusLine', 'statusLine'], ['fromCache', 'fromCache'], ['ip', 'ip'], ['redirectUrl', 'redirectURL'], ['error', 'error']]) if (d[from] !== undefined) out[to] = d[from];
  return out;
}

/** For ett arbeidsområde. `guard` vet hva hver utvidelse har lov til. */
function requests(lib, ses, guard) {
  const hosts = new Map(); // der utvidelsen kjører → { id, list: [{ n, event, urls, types, tabId }] }
  let heard = new Set(); // hendelsene noen lytter på

  function tell(event, d) {
    if (!heard.has(event)) return;
    const out = details(d);
    for (const [host, { id, list }] of hosts) {
      const ext = ses.extensions.getExtension(id);
      if (!ext || host.isDestroyed()) { hosts.delete(host); settle(); continue; }
      const to = list.filter((l) => l.event === event && (!l.types || l.types.includes(out.type)) && (l.tabId === undefined || l.tabId === out.tabId) && l.urls.some((p) => matches(p, out.url))).map((l) => l.n);
      if (to.length && guard.reaches(ext, out.url) && (!out.initiator || guard.reaches(ext, out.initiator))) host.send('nattugle-trafikk', to, out);
    }
  }
  /** Motoren spørres bare om det noen lytter på, så det ikke koster noe ellers. Den første hendelsen kommer fra net.js. */
  function settle() {
    const now = new Set([...hosts.values()].flatMap((h) => h.list.map((l) => l.event)));
    for (const e of EVENTS.slice(1)) if (now.has(e) !== heard.has(e)) ses.webRequest[e](...(now.has(e) ? [ALL, (d) => tell(e, d)] : [null]));
    heard = now;
  }
  // Hver gang sendes hele listen, så en bakgrunnsdel som starter på nytt, ikke etterlater seg noe.
  lib.api.tabs.ctx.router.handle('webRequest.listen', ({ extension, sender }, list) => {
    if (!guard.may(extension, 'webRequest')) throw new Error('This requires the webRequest permission');
    const strings = (a) => (Array.isArray(a) ? a.filter((s) => typeof s === 'string') : undefined);
    const clean = (Array.isArray(list) ? list : []).filter((l) => EVENTS.includes(l?.event)).map((l) => ({ n: Number(l.n), event: l.event, urls: strings(l.urls) || [], types: strings(l.types), tabId: Number.isInteger(l.tabId) && l.tabId >= 0 ? l.tabId : undefined }));
    if (clean.length) hosts.set(sender, { id: extension.id, list: clean }); else hosts.delete(sender);
    settle();
  });
  return tell;
}

module.exports = { requests, matches };
