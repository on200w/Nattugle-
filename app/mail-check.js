'use strict';
// Spør e-posttjenesten om antallet uleste, uten at siden er åpen. Bare tallet hentes, aldri avsendere, emner eller innhold.
// Gmail og iCloud svarer på innloggingen som alt ligger i økten. Outlook krever et bevis som bare deres egen side kan lage,
// så det tas vare på i minnet når siden ber om e-post, og brukes til det går ut.

const WAIT = 20e3;
const post = (body, headers = {}) => ({ method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
const OUT = { state: 'out' };
const ok = (unread) => (Number.isSafeInteger(unread) && unread >= 0 ? { state: 'ok', unread } : { state: 'error' });

async function ask(ses, url, o = {}) {
  return ses.fetch(url, { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(WAIT), ...o });
}

async function gmail(ses) {
  const r = await ask(ses, 'https://mail.google.com/mail/u/0/feed/atom');
  if (r.status === 401 || r.status === 403 || (r.url && new URL(r.url).hostname === 'accounts.google.com')) return OUT;
  if (!r.ok) return { state: 'error' };
  const n = /<fullcount>(\d+)<\/fullcount>/.exec(await r.text())?.[1];
  return n === undefined ? { state: 'error' } : ok(+n);
}

const appleOut = (r) => [401, 403, 421, 450].includes(r.status);
async function icloud(ses) {
  if (!(await ses.cookies.get({ url: 'https://www.icloud.com/', name: 'X-APPLE-WEBAUTH-USER' })).length) return OUT;
  const r = await ask(ses, 'https://setup.icloud.com/setup/ws/1/validate', { method: 'POST' });
  if (appleOut(r)) return OUT;
  if (!r.ok) return { state: 'error' };
  const me = await r.json(), to = new URL(me.webservices.mccgateway.url);
  if (to.protocol !== 'https:' || !to.hostname.endsWith('.icloud.com')) return { state: 'error' };
  const q = await ask(ses, `https://${to.hostname}/mailws2/v1/geqs/query?dsid=${encodeURIComponent(me.dsInfo.dsid)}`, post({
    domain: 'mailbox', predicate: { type: 'eq', expression: { type: 'property', property: 'isMboxDeleted' }, value: false }, includeLabels: true, properties: ['identifier', 'name', 'unseenCount'],
  }));
  if (appleOut(q)) return OUT;
  if (!q.ok) return { state: 'error' };
  return ok((await q.json()).domainObjects?.find((b) => b.name === 'INBOX')?.unseenCount);
}

/** Der Outlook ligger for private kontoer, og for jobb og skole. */
const OFFICE = new Set(['outlook.live.com', 'outlook.office.com', 'outlook.office365.com', 'outlook.cloud.microsoft']);
const KEEP = ['authorization', 'x-anchormailbox', 'x-owa-canary'];
/** Beviset fra en forespørsel Outlook selv sendte: { url, headers }, eller null. */
function proof({ url, requestHeaders }) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'https:' || !OFFICE.has(u.hostname) || !/^\/owa\/(\d+\/)?service\.svc$/i.test(u.pathname)) return null;
  const headers = Object.fromEntries(Object.entries(requestHeaders).filter(([k]) => KEEP.includes(k.toLowerCase())));
  return Object.keys(headers).some((k) => k.toLowerCase() === 'authorization') ? { url: u.origin + u.pathname, headers } : null;
}

/** `stale` betyr at beviset er gått ut, og at siden må lage et nytt. */
async function outlook(ses, given) {
  if (!given) return { state: 'stale' };
  const r = await ask(ses, `${given.url}?action=GetFolder&app=Mail`, { ...post({
    __type: 'GetFolderJsonRequest:#Exchange',
    Header: { __type: 'JsonRequestHeaders:#Exchange', RequestServerVersion: 'V2018_01_08' },
    Body: { __type: 'GetFolderRequest:#Exchange', FolderShape: { __type: 'FolderResponseShape:#Exchange', BaseShape: 'Default' }, FolderIds: [{ __type: 'DistinguishedFolderId:#Exchange', Id: 'inbox' }] },
  }, { ...given.headers, action: 'GetFolder' }), redirect: 'manual' });
  if ([301, 302, 401, 403, 440, 449].includes(r.status)) return { state: 'stale' };
  if (!r.ok) return { state: 'error' };
  const all = JSON.parse((await r.text()).replace(/^\uFEFF/, ''));
  return ok(all.Body?.ResponseMessages?.Items?.[0]?.Folders?.[0]?.UnreadCount);
}

/**
 * Avsenderen tjenestene venter på spørsmålene over, eller tomt. Den settes når forespørselen sendes, for settes den før,
 * regner motoren det som et spørsmål på tvers av nettsteder.
 */
function origin(url) {
  const u = new URL(url);
  if (u.hostname.endsWith('.icloud.com') && /^\/(setup|mailws2)\//.test(u.pathname)) return 'https://www.icloud.com';
  return OFFICE.has(u.hostname) ? u.origin : '';
}

module.exports = { gmail, icloud, outlook, proof, origin };
