'use strict';
// Spørsmål og beskjeder slik de ser ut i vinduet. Hva de sier, bestemmes i ask.js. Lastes etter ui.js, som har ikonene.
const Box = (() => {
  const box = $('#box'), form = $('#box form'), yes = $('#boxyes'), no = $('#boxno'), mute = $('#boxmute input');
  let shown = null;

  const answer = (ok) => { if (shown) send('box', { n: shown.n, yes: ok, mute: mute.checked }); };
  const first = () => (shown.ready || !shown.no ? yes : no);

  function draw(b) {
    if ((b?.n || 0) === (shown?.n || 0)) return;
    shown = b;
    box.hidden = !b;
    if (!b) return;
    box.classList.toggle('whole', b.whole);
    box.classList.toggle('warn', b.warn);
    $('#boxsign').replaceChildren(icon(b.sign || 'page'));
    $('#boxtitle').textContent = b.title;
    $('#boxwhat').textContent = b.what || '';
    $('#boxwhat').hidden = !b.what;
    $('#boxtext').textContent = b.text || '';
    $('#boxtext').hidden = !b.text;
    $('#boxtext').scrollTop = 0;
    $('#boxmute').hidden = !b.mute;
    mute.checked = false;
    yes.textContent = b.yes;
    no.textContent = b.no;
    no.hidden = !b.no;
    form.style.animation = 'none'; void form.offsetWidth; form.style.animation = '';
    first().focus();
  }

  yes.onclick = () => answer(true);
  no.onclick = () => answer(false);
  form.onsubmit = (e) => e.preventDefault();
  box.onkeydown = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); answer(false); }
    if (['ArrowLeft', 'ArrowRight'].includes(e.key) && !no.hidden && [yes, no].includes(e.target)) (e.target === yes ? no : yes).focus();
    if (e.key !== 'Tab') return;
    // Tab holder seg i boksen.
    const all = [mute, yes, no].filter((x) => x.offsetParent), i = all.indexOf(document.activeElement);
    e.preventDefault();
    all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length].focus();
  };
  // Et klikk ved siden av boksen skal ikke ta tastaturet bort fra den.
  box.onpointerdown = (e) => { if (e.target === box) { e.preventDefault(); first().focus(); } };
  return { draw, focus: () => { if (shown && !box.contains(document.activeElement)) first().focus(); } };
})();
