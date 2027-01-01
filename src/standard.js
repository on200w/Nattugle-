/** Viser om Nattugle er standardnettleseren, og knappen for å velge den. */
function standard(state) {
  const text = {
    ja: [tr('Nattugle er standardnettleseren'), tr('Lenker fra andre programmer åpnes her.')],
    nei: [tr('Gjør Nattugle til standardnettleser'), tr('Windows åpner innstillingene sine. Trykk på knappen for å angi Nattugle som standard øverst der. I Windows 10 velger du Nattugle under Nettleser.')],
    ukjent: [tr('Gjør Nattugle til standardnettleser'), tr('Dette virker bare i den installerte utgaven.')],
  }[state];
  if (DATA.mac && state === 'nei') text[1] = tr('Mac-en spør om du vil bytte. Velg «Bruk Nattugle» der.');
  const row = el('div', { className: 'row' }, el('div', {}, el('b', { textContent: text[0] }), el('small', { textContent: text[1] })));
  if (state === 'nei') row.append(el('button', { textContent: tr('Velg som standard'), onclick: () => send({ t: 'choose-standard' }) }));
  const box = document.getElementById('standard');
  box.setAttribute('role', 'status');
  box.replaceChildren(row);
}
