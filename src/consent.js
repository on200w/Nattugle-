// Sier nei til informasjonskapsler der banneret har en slik knapp. Banneret skjules uansett av filterlistene.
(() => {
  const KNOWN = ['#onetrust-reject-all-handler', '.ot-pc-refuse-all-handler', '#CybotCookiebotDialogBodyButtonDecline', '#CybotCookiebotDialogBodyLevelButtonLevelOptinDeclineAll',
    '#didomi-notice-disagree-button', '.didomi-continue-without-agreeing', '.cky-btn-reject', '.cmplz-btn.cmplz-deny', '#truste-consent-required', '#tarteaucitronAllDenied2',
    '.sp_choice_type_REJECT_ALL', '.sp_choice_type_13', '#cookiescript_reject', '.iubenda-cs-reject-btn', '#axeptio_btn_dismiss', '[data-cookiefirst-action="reject"]',
    '.osano-cm-denyAll', '.fc-cta-do-not-consent', '.cc-deny', '[data-cc="reject-all"]', '.cm__btn[data-role="necessary"]', '.klaro .cn-decline', '#cookie-information-template-wrapper .coi-banner__decline',
    '#declineButton', '.coi-banner__lastpage', '.js-cookie-consent-reject'];
  const thing = '( alle| all| cookies| informasjonskapsler| kakor| valgfrie| optional| tracking)*';
  const NO = new RegExp('^(' + [
    `(avvis|avslå|avvisa|neka|afvis|reject|decline|deny|refuse|disagree)${thing}`, 'nei,? takk', 'no,? thanks', 'fortsett uten å (godta|samtykke)',
    '((tillat|godta|bruk|aksepter|velg) )?(kun|bare) (de )?(strengt )?nødvendige( informasjonskapsler| cookies)?', '(strengt )?nødvendige (informasjonskapsler|cookies)',
    '((accept|allow|use) )?(only )?(strictly )?(necessary|essential|required)( cookies)?( only)?', 'continue without (accepting|agreeing|consent)',
    '(endast|bara) nödvändiga( kakor| cookies)?', '(alle(s)? )?ablehnen', 'nur (notwendige|erforderliche|essenzielle)( cookies)?', '(tout )?refuser( tout)?', 'continuer sans accepter',
    'rechazar( todo| todas)?', 'rifiuta( tutt[oi])?', '(alles )?(weigeren|afwijzen)'].join('|') + ')$', 'i');
  const BOX = ['cookie', 'consent', 'gdpr', 'cmp', 'privacy-banner', 'samtykke'].flatMap((w) => [`[id*="${w}" i]`, `[class*="${w}" i]`]).concat('[role=dialog]', '[aria-modal=true]').join(',');
  const TOPIC = /cookie|informasjonskaps|samtykke|consent|kakor|personvern/i;
  // Google og YouTube spør på en egen side før de slipper deg inn. Der er hele siden banneret.
  const whole = /^consent\.(google|youtube)\./.test(location.hostname);
  const words = (e) => (e.innerText || e.textContent || e.value || '').replace(/\s+/g, ' ').trim();
  const find = () => {
    for (const s of KNOWN) { const e = document.querySelector(s); if (e) return e; }
    const uc = document.querySelector('#usercentrics-root, #usercentrics-cmp-ui');
    const deny = uc && uc.shadowRoot && uc.shadowRoot.querySelector('[data-testid="uc-deny-all-button"], #deny, .uc-deny-button');
    if (deny) return deny;
    for (const box of whole ? [document.body] : document.querySelectorAll(BOX)) {
      if ((!whole && (box === document.body || box === document.documentElement)) || !TOPIC.test(box.textContent)) continue;
      for (const b of box.querySelectorAll('button, [role=button], input[type=button], input[type=submit], a')) {
        const t = words(b);
        // En lenke til en annen side er ikke en avslagsknapp.
        if (t.length < 60 && NO.test(t) && !(b.localName === 'a' && /^(https?:|\/[^/]?)/.test(b.getAttribute('href') || ''))) return b;
      }
    }
  };
  let tries = 0;
  const tick = () => {
    let b;
    try { b = find(); } catch {}
    if (b) b.click();
    if (b && !whole) return; // på en egen side prøves det igjen til den slipper deg videre
    if (++tries < 24) setTimeout(tick, tries < 12 ? 400 : 1200);
  };
  addEventListener('DOMContentLoaded', () => setTimeout(tick, 200), { once: true });
})();
