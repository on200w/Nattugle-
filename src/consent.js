// Sier nei til informasjonskapsler der banneret har en slik knapp. Banneret skjules uansett av filterlistene.
(() => {
  const KNOWN = ['#onetrust-reject-all-handler', '.ot-pc-refuse-all-handler', '#CybotCookiebotDialogBodyButtonDecline', '#CybotCookiebotDialogBodyLevelButtonLevelOptinDeclineAll',
    '#didomi-notice-disagree-button', '.didomi-continue-without-agreeing', '.cky-btn-reject', '.cmplz-btn.cmplz-deny', '#truste-consent-required', '#tarteaucitronAllDenied2',
    '.sp_choice_type_REJECT_ALL', '.sp_choice_type_13', '#cookiescript_reject', '.iubenda-cs-reject-btn', '#axeptio_btn_dismiss', '[data-cookiefirst-action="reject"]',
    '.osano-cm-denyAll', '.fc-cta-do-not-consent', '.cc-deny', '[data-cc="reject-all"]', '.cm__btn[data-role="necessary"]', '.klaro .cn-decline', '#cookie-information-template-wrapper .coi-banner__decline',
    '#declineButton', '.coi-banner__lastpage', '.js-cookie-consent-reject'];
  const thing = '( alle| all| cookies| informasjonskapsler| kakor| kapsler| valgfrie| unødvendige| ikke-nødvendige| optional| non-essential| tracking| og lukk| and close| & close)*';
  const NO = new RegExp('^(' + [
    `(avvis|avslå|avvisa|neka|afvis|reject|decline|deny|refuse|disagree)${thing}`, 'nei,? takk', 'nei', 'nei til (alle|cookies|informasjonskapsler)', '(jeg )?(godtar|samtykker|aksepterer) ikke', 'ikke (godta|tillat|samtykk|aksepter)( alle| cookies| informasjonskapsler)*', '(do not|don.t) (accept|allow|consent)( all| cookies)*', 'fortsett med (kun |bare )?(de )?nødvendige( informasjonskapsler| cookies)?', '(lagre|behold) (kun|bare) nødvendige( informasjonskapsler| cookies)?', 'no,? thanks', 'fortsett uten å (godta|samtykke)',
    '((tillat|godta|bruk|aksepter|velg|godkjenn) )?(kun|bare) (de )?(strengt )?nødvendige( informasjonskapsler| cookies)?', '(strengt )?nødvendige (informasjonskapsler|cookies)',
    '(godkjenn|godta|tillat|aksepter|bruk) (de )?nødvendige', '((accept|allow|use) )?(only )?(strictly )?(necessary|essential|required)( cookies)?( only)?', 'continue without (accepting|agreeing|consent)',
    '(endast|bara) nödvändiga( kakor| cookies)?', '(alle(s)? )?ablehnen', 'nur (notwendige|erforderliche|essenzielle)( cookies)?', '(tout )?refuser( tout)?', 'continuer sans accepter',
    'rechazar( todo| todas)?', 'rifiuta( tutt[oi])?', '(alles )?(weigeren|afwijzen)'].join('|') + ')$', 'i');
  const BOX = ['cookie', 'consent', 'gdpr', 'cmp', 'privacy-banner', 'samtykke'].flatMap((w) => [`[id*="${w}" i]`, `[class*="${w}" i]`]).concat('[role=dialog]', '[aria-modal=true]').join(',');
  const TOPIC = /cookie|informasjonskaps|samtykke|consent|kakor|personvern/i;
  // Google og YouTube spør på en egen side før de slipper deg inn. Der er hele siden banneret.
  const whole = /^consent\.(google|youtube)\./.test(location.hostname);
  const words = (e) => (e.innerText || e.textContent || e.value || '').replace(/\s+/g, ' ').trim();
  // Noen bannere ligger i en egen, åpen del av siden (shadow DOM).
  const roots = () => [document, ...[...document.querySelectorAll('body > *, body > * > *')].map((e) => e.shadowRoot).filter(Boolean)];
  // Noen selger det å slippe annonser. En slik knapp skal bare brukeren selv trykke på.
  const PAID = /betal|abonne|\d ?kr|kr ?[/.] ?m|premium|subscri|\bpay\b|\bpaid\b|personlig tilpass/i;
  const free = (e) => { const near = e.parentElement ? words(e.parentElement) : ''; return !PAID.test(`${words(e)} ${e.title || ''} ${e.getAttribute('aria-label') || ''} ${near.length < 200 ? near : ''}`); };
  // Sourcepoint (VG, FINN og mange aviser) har ofte avslaget bak «Tilpass». Rutene ligger i egne rammer, og ingenting er valgt på forhånd.
  const second = () => {
    // Koster det penger å si nei, fører «Tilpass» bare til en ny rute. Da står den første urørt.
    if (window === top || !document.querySelector('[class*="sp_choice_type_"]') || PAID.test(words(document.body))) return;
    const save = document.querySelector('.sp_choice_type_SAVE_AND_EXIT');
    if (save) {
      for (const on of document.querySelectorAll('[role=switch][aria-checked=true]:not([disabled]):not([aria-disabled=true])')) on.click();
      return save;
    }
    const more = document.querySelector('.sp_choice_type_12');
    // Åpnes ruten på nytt etter svaret, får brukeren overta.
    let n = 0;
    try { n = +sessionStorage.nattugleValg || 0; } catch {}
    if (!more || n > 1) return;
    try { sessionStorage.nattugleValg = n + 1; } catch { return; }
    return more;
  };
  // Noen ruter har tilfeldige navn. De kjennes igjen på at de ligger fast over siden og handler om informasjonskapsler.
  const floating = (b) => {
    for (let e = b.parentElement, n = 0; e && e !== document.body && n < 12; e = e.parentElement, n++) {
      if (/^(fixed|sticky)$/.test(getComputedStyle(e).position)) return e.textContent.length < 6000 && TOPIC.test(e.textContent);
    }
  };
  const find = () => {
    const all = roots();
    for (const s of KNOWN) for (const r of all) { const e = r.querySelector(s); if (e && free(e)) return e; }
    const uc = document.querySelector('#usercentrics-root, #usercentrics-cmp-ui');
    const deny = uc && uc.shadowRoot && uc.shadowRoot.querySelector('[data-testid="uc-deny-all-button"], #deny, .uc-deny-button');
    if (deny) return deny;
    const boxes = all.flatMap((r) => (r === document ? [...r.querySelectorAll(BOX)] : [...r.children]));
    for (const box of whole ? [document.body] : boxes) {
      if ((!whole && (box === document.body || box === document.documentElement)) || !TOPIC.test(box.textContent)) continue;
      for (const b of box.querySelectorAll('button, [role=button], input[type=button], input[type=submit], a')) {
        const t = words(b);
        // En lenke til en annen side er ikke en avslagsknapp.
        if (t.length < 60 && NO.test(t) && free(b) && !(b.localName === 'a' && /^(https?:|\/[^/]?)/.test(b.getAttribute('href') || ''))) return b;
      }
    }
    for (const b of [...document.querySelectorAll('button')].slice(0, 500)) { const t = words(b); if (t.length < 60 && NO.test(t) && floating(b) && free(b)) return b; }
    return second();
  };
  let tries = 0, last = 0;
  const tick = () => {
    let b;
    try { b = find(); } catch {}
    // På en egen side prøves det igjen til den slipper deg videre, men ikke mens forrige svar er på vei.
    if (b && (!whole || ((document.readyState === 'complete' || tries > 7) && Date.now() - last > 5000))) { last = Date.now(); b.click(); }
    if (b && !whole) return;
    if (++tries < 24) setTimeout(tick, tries < 12 ? 400 : 1200);
  };
  addEventListener('DOMContentLoaded', () => setTimeout(tick, 200), { once: true });
})();
