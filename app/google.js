// Google avviser innlogging når nettleseren kaller seg vanlig Chrome, men ellers ser ut som noe annet.
// På innloggingssidene deres sier Nattugle derfor hva den er. Alle andre nettsteder får fortsatt det vanlige navnet.
const HOSTS = new Set(['accounts.google.com', 'accounts.youtube.com']);

module.exports = (name) => {
  const ownName = (url) => { try { const u = new URL(url); return u.protocol === 'https:' && HOSTS.has(u.hostname) ? name : ''; } catch { return ''; } };
  // Det samme navnet må stå i `navigator`, ellers sier siden og forespørselen hver sin ting.
  const tellGoogle = (url) => (ownName(url) ? `for (const [k, v] of ${JSON.stringify([['userAgent', name], ['appVersion', name.replace(/^Mozilla\//, '')]])}) Object.defineProperty(Navigator.prototype, k, { get: () => v, configurable: true, enumerable: true });\n` : '');
  return { ownName, tellGoogle };
};
