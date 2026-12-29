'use strict';
// Kjører i hver ramme før siden selv, atskilt fra sidens egne skript.
const { ipcRenderer, webFrame, contextBridge } = require('electron');

const post = (m) => ipcRenderer.send('page', m);
const on = (f) => { ipcRenderer.on('page', (_, m) => f(m)); };

/** Kjører `code` i sidens verden. Koden henter forbindelsen under et tilfeldig navn og sletter den straks. */
function inject(code) {
  const key = 'n' + crypto.getRandomValues(new Uint32Array(3)).join('');
  contextBridge.executeInMainWorld({
    func: (k, port) => { window[k] = port; }, // ikke Object.defineProperty, som siden kan ha byttet ut
    args: [key, { post, on }],
  });
  webFrame.executeJavaScript(code.replaceAll('__NATTUGLE_PORT__', key)).catch(() => {});
}

if (location.protocol === 'nattugle:') {
  contextBridge.exposeInMainWorld('nattugle', { post, on });
} else if (/^https?:$/.test(location.protocol)) {
  const code = ipcRenderer.sendSync('script', location.href);
  if (code) inject(code);
  on((m) => { if (m.t === 'picker') inject(m.code); });
  logins();
  leaving();
}

/** Mac: ⌘ og ⌥ med piltastene flytter markøren i tekstfelt. Ellers er de hurtigtaster, hvis siden ikke bruker dem selv. */
if (process.platform === 'darwin') addEventListener('keydown', (e) => {
  const key = { ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', Home: 'Home', End: 'End' }[e.code], f = e.composedPath()[0];
  if (!key || !e.isTrusted || e.defaultPrevented || e.ctrlKey || e.metaKey === e.altKey || f?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(f?.tagName)) return;
  ipcRenderer.send('combo', `${e.metaKey ? 'Ctrl' : 'Alt'}+${e.shiftKey ? 'Shift+' : ''}${key}`);
});

/** Når brukeren har svart at siden likevel skal forlates, gjøres det siste som ble stoppet, om igjen. */
function leaving() {
  let last = null;
  window.navigation?.addEventListener('navigate', (e) => {
    if (!e.hashChange && e.downloadRequest === null) last = { time: Date.now(), kind: e.navigationType, url: e.destination.url, key: e.destination.key, form: e.formData && e.sourceElement };
  });
  ipcRenderer.on('leave', (_, asked) => {
    // Klokkene i to prosesser kan gå litt ulikt på Windows, så siden kan se ut til å ha blitt forlatt etter at det ble spurt.
    if (!last || Math.abs(asked - last.time) > 2000) return;
    const { kind, url, key, form } = last;
    if (form) (form.form || form).requestSubmit(form.form ? form : undefined);
    else if (kind === 'reload') location.reload();
    else if (kind === 'traverse') navigation.traverseTo(key);
    else if (kind === 'replace') location.replace(url);
    else location.href = url;
  });
}

/**
 * Innlogging: ser når brukeren logger inn, og fyller ut det brukeren velger. Alt skjer her, atskilt fra sidens egne skript.
 * Ingenting fylles ut før brukeren har valgt det, for skript på siden kan lese det som står i feltene.
 */
function logins() {
  // Bare hovedsiden og rammer fra samme nettsted. En ramme fra andre skal ikke få passord.
  try { if (window !== window.top && !window.top.location.origin) return; } catch { return; }
  const send = (m) => ipcRenderer.send('login', m);
  const secret = new WeakSet(); // passordfelter siden har gjort om til vanlig tekst med «Vis passord»
  const isSecret = (e) => e.type === 'password' || secret.has(e);
  const hint = (e) => (e.autocomplete || '').toLowerCase();
  const isPass = (e) => e instanceof HTMLInputElement && isSecret(e) && !/one-time-code|cc-/.test(hint(e));
  const isText = (e) => e instanceof HTMLInputElement && ['text', 'email', 'tel'].includes(e.type) && !isSecret(e);
  const named = (e) => /user|email|login/.test(hint(e)) || e.type === 'email' || /user|e-?mail|e-?post|login|bruker|konto|account|identifier/i.test(`${e.name} ${e.id}`);
  const visible = (e) => e.isConnected && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const target = (e) => e.composedPath()[0];

  /** Feltene som hører sammen med `e`: { user, pass } */
  function form(e) {
    const all = [...(e.form ? e.form.elements : e.getRootNode().querySelectorAll('input'))].filter((x) => x instanceof HTMLInputElement);
    const pass = all.filter((x) => isPass(x) && visible(x));
    const texts = all.filter((x) => isText(x) && visible(x) && !x.readOnly), first = pass[0] ? texts.filter((x) => x.compareDocumentPosition(pass[0]) & 4) : texts;
    return { pass, user: first.findLast(named) || (pass.length ? first.at(-1) : null) || null, hidden: all.find((x) => !visible(x) && /username|email/.test(hint(x)) && x.value) };
  }
  /** Det nye passordet når siden har flere felter: det som står to ganger, ellers det siste. */
  const chosen = (pass) => { const v = pass.filter((x) => x.value).map((x) => x.value); return v.findLast((x, i) => v.indexOf(x) !== i) || v.at(-1) || ''; };

  let typed = false, watch = 0;
  addEventListener('input', (e) => { const f = target(e); if (e.isTrusted && f instanceof HTMLInputElement && isSecret(f)) { secret.add(f); typed = true; } }, true);

  function tell(from) {
    const f = form(from), password = chosen(f.pass), user = (f.user?.value || f.hidden?.value || '').trim();
    if (!f.pass.length) { if (user && f.user && named(f.user)) send({ t: 'user', user }); return; }
    if (!typed || !password) return;
    send({ t: 'cred', user, password });
    // Noen sider logger inn uten å bytte side. Da er feltet borte når det gikk bra.
    clearInterval(watch);
    const until = Date.now() + 15e3;
    watch = setInterval(() => { if (!f.pass.some(visible)) { clearInterval(watch); send({ t: 'gone' }); } else if (Date.now() > until) clearInterval(watch); }, 400);
  }
  const near = (e) => (e.form || e.getRootNode() instanceof ShadowRoot ? e : [...document.querySelectorAll('input')].find((x) => isPass(x) && visible(x)) || [...document.querySelectorAll('input')].find((x) => isText(x) && visible(x) && named(x)));
  addEventListener('submit', (e) => { const f = target(e)?.querySelector?.('input'); if (e.isTrusted && f) tell(f); }, true);
  addEventListener('keydown', (e) => { const f = target(e); if (e.isTrusted && e.key === 'Enter' && f instanceof HTMLInputElement && (isPass(f) || (isText(f) && named(f)))) tell(f); if (e.isTrusted && e.key === 'ArrowDown' && !e.altKey) offer(f); }, true);
  addEventListener('click', (e) => {
    if (!e.isTrusted) return;
    const f = target(e);
    if (f instanceof HTMLInputElement && (isPass(f) || isText(f))) return offer(f);
    const b = f.closest?.('button,[role=button],input[type=submit],input[type=button],input[type=image],a'), from = b && near(b);
    if (from) tell(from);
  }, true);

  // ---- utfylling ----

  let field = null;
  function offer(f) {
    if (!(isPass(f) || isText(f)) || f.readOnly || f.disabled) return;
    const { pass, user } = form(f);
    if (isText(f) && (f !== user || !(pass.length || named(f)))) return;
    let { left: x, bottom: y, width: w, height: h } = f.getBoundingClientRect();
    for (let v = window; v !== window.top; v = v.parent) { const r = v.frameElement.getBoundingClientRect(); x += r.left + v.frameElement.clientLeft; y += r.top + v.frameElement.clientTop; }
    field = f;
    send({ t: 'field', x, y, w, h, fresh: isPass(f) && !f.value && (hint(f).includes('new-password') || (pass.length > 1 && !hint(f).includes('current-password'))) });
  }
  function put(e, value) {
    e.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, value);
    for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true, composed: true }));
  }
  ipcRenderer.on('login', (_, m) => {
    if (m.origin !== location.origin) return;
    if (m.t === 'look') send({ t: 'looked', password: [...document.querySelectorAll('input[type=password]')].some((x) => isPass(x) && visible(x)) });
    if (m.t !== 'fill') return;
    if (!field?.isConnected) field = [...document.querySelectorAll('input')].find((x) => isPass(x) && visible(x)) || [...document.querySelectorAll('input')].find((x) => isText(x) && visible(x) && named(x)); // valgt fra adressefeltet
    if (!field) return;
    const { pass, user } = form(field), from = field;
    if (m.fresh) { const i = Math.max(0, pass.indexOf(from)); for (const p of pass.slice(i)) put(p, m.password); typed = true; return; }
    if (user && m.user) put(user, m.user);
    const p = isPass(from) ? from : pass[0];
    if (p) put(p, m.password);
  });
}
