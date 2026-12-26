// Utvidelser mange bruker, og som er prøvd i Nattugle (tests/nettmarked.mjs). De hentes og oppdateres fra Chrome Nettmarked.
const POPULAR = [
  ['mnjggcdmjocbbbhaepdhchncahnbgone', 'SponsorBlock', 'Hopper over sponsorreklame inne i YouTube-videoer og viser den i farger på tidslinjen.'],
  ['gebbhagfogifgggkldgodflihgfeippi', 'Return YouTube Dislike', 'Viser igjen hvor mange som ikke liker en video.'],
  ['eimadpbcbfnmbkopoojfekhnkhdbieeh', 'Dark Reader', 'Gjør lyse nettsider mørke.'],
  ['nngceckbapebfimnlniiiahkandclblb', 'Bitwarden', 'Passordene dine på både mobil og PC. Krever en konto hos Bitwarden.'],
];
/** `have` er id-ene til de som er installert. */
function popular(box, have) {
  box.replaceChildren(...POPULAR.map(([id, name, about]) => {
    const done = have.includes(id), b = document.createElement('button'), row = document.createElement('div'), text = document.createElement('div'), title = document.createElement('b'), small = document.createElement('small');
    b.textContent = done ? 'Installert' : 'Installer';
    b.disabled = done;
    b.setAttribute('aria-label', `${b.textContent}: ${name}`);
    b.onclick = () => { b.disabled = true; b.textContent = 'Henter …'; send({ t: 'ext-add', id }); };
    title.textContent = name; small.textContent = about;
    text.append(title, small); row.className = 'row'; row.append(text, b);
    return row;
  }));
}
