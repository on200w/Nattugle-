// Utvidelser mange bruker, og som er prøvd i Nattugle (tests/nettmarked.mjs). De hentes og oppdateres fra Chrome Nettmarked.
// Logoene ligger i app/logoer, så Google ikke får vite noe før brukeren velger en.
const POPULAR = [
  ['mnjggcdmjocbbbhaepdhchncahnbgone', tr('SponsorBlock'), tr('Hopper over sponsorreklame inne i YouTube-videoer og viser den i farger på tidslinjen.')],
  ['gebbhagfogifgggkldgodflihgfeippi', tr('Return YouTube Dislike'), tr('Viser igjen hvor mange som ikke liker en video.')],
  ['khncfooichmfjbepaaaebmommgaepoid', tr('Unhook'), tr('Skjuler Shorts, forslag og annet på YouTube du ikke vil se.')],
  ['nffaoalbilbmmfgbnbgppjihopabppdk', tr('Video Speed Controller'), tr('Endrer farten på videoer på alle nettsteder.')],
  ['eimadpbcbfnmbkopoojfekhnkhdbieeh', tr('Dark Reader'), tr('Gjør lyse nettsider mørke.')],
  ['nngceckbapebfimnlniiiahkandclblb', tr('Bitwarden'), tr('Passordene dine på både mobil og PC. Krever en konto hos Bitwarden.')],
  ['clngdbkpkpeebahjckkjfobafhncgmne', tr('Stylus'), tr('Gir nettsteder et nytt utseende, laget av deg eller andre.')],
];
/** `have` er id-ene til de som er installert. Velkomstsiden viser bare de første. */
function popular(box, have, count = POPULAR.length) {
  box.replaceChildren(...POPULAR.slice(0, count).map(([id, name, about]) => {
    const done = have.includes(id), b = document.createElement('button'), row = document.createElement('div'), text = document.createElement('div'), title = document.createElement('b'), small = document.createElement('small'), who = document.createElement('div'), logo = document.createElement('img');
    b.textContent = done ? tr('Installert') : tr('Installer');
    b.disabled = done;
    b.setAttribute('aria-label', `${b.textContent}: ${name}`);
    b.onclick = () => { b.disabled = true; b.textContent = tr('Henter …'); send({ t: 'ext-add', id }); };
    title.textContent = name; small.textContent = about;
    logo.src = `/logo/${id}?__BILDE__`; logo.alt = '';
    text.append(title, small); who.className = 'who'; who.append(logo, text); row.className = 'row'; row.append(who, b);
    return row;
  }));
}
