/** Valget av e-posttjeneste på velkomstsiden og etter oppdateringen. Gir en funksjon som viser et nytt valg. */
function mailPicker(now) {
  const all = [...document.querySelectorAll('[data-mail]')];
  const show = (value) => all.forEach((b) => { const on = b.dataset.mail === value; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; });
  const pick = (b) => { send({ t: 'set', key: 'mail', value: b.dataset.mail }); show(b.dataset.mail); b.focus(); };
  all.forEach((b, i) => {
    b.onclick = () => pick(b);
    b.onkeydown = (e) => {
      const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (d) { e.preventDefault(); pick(all[(i + d + all.length) % all.length]); }
    };
  });
  show(now);
  return show;
}
