![Nattugle](assets/logo/github-forhandsvisning.png)

# Nattugle

En lett nettleser for Windows og Mac med innebygd annonse- og sporingsblokkering.

[Nettside og nedlasting](https://on200w.github.io/Nattugle-/)

## Bruk

**Windows:** Kjør installeren. Nattugle legges i `%LOCALAPPDATA%\Programs`, og trenger ikke administratortilgang eller noe fra
Microsoft Edge. Krever 64-biters Windows 10 eller nyere.

**Mac:** Åpne diskfilen og dra Nattugle til Programmer. Første gang stopper macOS den, fordi den ikke er godkjent av Apple.
Velg da «Åpne likevel» under Personvern og sikkerhet i Systeminnstillinger. Krever macOS 13 eller nyere. Det er én fil for
M1 og nyere (`arm64`) og én for Intel (`x64`). Begge er ustabile: Utvidelser kan slutte å svare, oftest på Intel.

Motoren er Chromium, og følger med.

Skjoldet viser hvor mye som er stoppet på siden. Klikk på det for å se hvem det var, eller for å slå av
blokkeringen på et nettsted som ikke virker.

Store filer hentes i flere deler samtidig når nettstedet tillater det. Nedlastinger kan settes på pause, og
fortsetter etter at Nattugle har vært lukket.

| Tast | Gjør |
| --- | --- |
| Ctrl+T / Ctrl+W / Ctrl+Skift+T | Ny fane / lukk fane / åpne lukket fane |
| Ctrl+Tab, Ctrl+1–9 | Bytt fane |
| Ctrl+L | Gå til adressefeltet |
| Alt+PageDown / Alt+PageUp, Alt+1–9 | Bytt arbeidsområde |
| Ctrl+D / Ctrl+Skift+O | Lagre bokmerke / alle bokmerker |
| Ctrl+H / Ctrl+J | Historikk / nedlastinger |
| Alt+L | Lås arbeidsområder som har PIN eller passord |
| Alt+E | Vis eller skjul e-posten, når du har valgt en tjeneste |
| Alt+S | Skjul fanene på siden til musepekeren er helt til venstre |
| Ctrl+F, Ctrl+P, F11, F12 | Søk på siden, skriv ut, fullskjerm, utviklerverktøy |

På Mac brukes ⌘ der det står Ctrl, og ⌥ der det står Alt. Unntakene er ⌃Tab for neste fane, ⌘← og ⌘→ for tilbake og frem, ⌘Y for
historikk og ⇧⌘F for fullskjerm.

Tastene kan endres. I innstillingene (Ctrl+komma) kan du også velge farger, faner øverst eller på siden, knapper og
rekkefølge i verktøylinjen og bokmerkelinje. Startsiden tilpasser du på siden selv, med knappen Tilpass: klokke, hilsen,
snarveier, notat, bakgrunn og rekkefølge.

## Arbeidsområder

Et arbeidsområde har sine egne faner, innlogginger, bokmerker, nedlastinger, historikk og e-post, så du kan være logget inn med
jobbkontoen i ett og din egen i et annet. De andre innstillingene er felles. Klikk på navnet ved fanene for å bytte eller lage et
nytt. Faner og lenker kan flyttes mellom områdene med høyreklikk, men innloggingen følger ikke med.

Et område kan låses med PIN eller passord under Meny, Arbeidsområder. Det er låst når Nattugle starter, og låses når du går
til et annet område, når PC-en låses, når det ikke er brukt på en stund, eller med Alt+L. Låsen skjuler faner, bokmerker,
historikk, nedlastinger og lagrede passord for andre som bruker nettleseren. Den krypterer ikke dataene på disken, så den
stopper ikke noen som leter i filene dine. Etter fem feil forsøk må man vente, og lenger for hvert nytt. Glemmer du koden,
kan den ikke hentes frem, og området må slettes.

Nederst i sidefeltet er det en prikk for hvert område. Øverst ligger favorittene, som er egne for hvert område: åpne et
nettsted og trykk på stjernen, dra en fane dit, eller høyreklikk på den. En favoritt blir stående når du lukker siden, og
bruker ikke minne før du åpner den igjen.

## Bokmerker fra andre nettlesere

Velkomstsiden henter bokmerker, med mapper, fra Chrome, Edge, Brave, Vivaldi, Opera, Firefox, Zen og LibreWolf, eller fra
en HTML-fil. På Mac hentes de også fra Arc, mens Safari bare kan gi dem fra seg som en fil. De leses rett fra PC-en, og ingenting sendes ut. Historikk hentes ikke. Passord kan hentes fra en fil, se under.

## Passord

Nattugle spør om å lagre passordet når du har logget inn, og foreslår kontoen når du klikker i innloggingsfeltet. Feltene
fylles aldri ut av seg selv, for da kan skript på siden lese dem. Bare nøyaktig samme nettsted får forslaget. Nattugle kan
også lage sterke passord. Alt ligger kryptert i `passord.dat` med nøkkelen Windows har for brukeren din, eller en nøkkel i nøkkelringen på Mac, og hvert
arbeidsområde har sine egne. Passord fra Chrome, Edge, Firefox og andre hentes fra en CSV-fil under Meny, Passord.

## Utvidelser

Utvidelser installeres fra [Chrome Nettmarked](https://chromewebstore.google.com). Nattugle sjekker signaturen, viser hva
utvidelsen får tilgang til, og spør før den installeres. Den er på i alle arbeidsområder, med egne data i hvert av dem.
Siden «Utvidelser» og velkomstsiden foreslår noen mange bruker, blant dem SponsorBlock.
Nye versjoner hentes av seg selv, og Google får da vite hvilke utvidelser du har.

## Inkognito

Ctrl+Skift+N åpner et eget område som bare finnes i minnet. Historikk, informasjonskapsler, hurtiglager og innlogginger derfra
skrives aldri til disken, og slettes når du lukker den siste fanen der. Utvidelser og lagrede passord er av. Filer du laster ned,
bokmerker du lager og innstillinger du endrer, blir værende. Nettstedene og nettleverandøren kan fortsatt se hva du gjør.

## Nytt i Nattugle

Etter en oppdatering åpnes en side med det som er nytt i alle versjonene siden den du hadde. Teksten ligger i `src/nytt.json` og
følger med programmet, så ingenting hentes fra nettet. Siden kan slås av nederst på den, og ligger ellers i menyen.

## Standardnettleser

Velkomstsiden og innstillingene har en knapp som åpner riktig sted i Windows, der du selv gjør valget. På Mac spør systemet deg med en gang. Da åpnes lenker fra
andre programmer i Nattugle. HTML-filer på PC-en kan også åpnes, enten derfra eller ved å skrive plasseringen i adressefeltet.

## Slik holdes minnebruken nede

- Filtermotoren er Rust i WebAssembly og bruker rundt 30 MB, uansett hvor mange faner som er åpne.
  Den bygges i en egen prosess som avsluttes etterpå.
- Bakgrunnsfaner legges i dvale etter 15 minutter (kan endres i innstillingene) og beholder tilbake-historikken.
  De vises med en måne, og du kan også legge dem i dvale selv ved å høyreklikke på fanen.
  Faner med lyd, kamera, mikrofon eller påbegynte skjemaer røres ikke.
- Gjenåpnede faner lastes først når du klikker på dem.
- «Minnesparing» slår seg på av seg selv på maskiner med 8 GB eller mindre. Da hviler ubrukte faner etter 3 minutter, og
  minnegrensen settes til 15 % av minnet på maskinen, mellom 500 og 1200 MB. Du kan slå den av eller på i innstillingene.
- Er maskinen nesten tom for minne, legges den fanen du ikke har brukt på lengst, i dvale, også om Nattugle selv bruker lite.

## Hvis Nattugle krasjer

Neste start sier fra, og krasjet det rett etter start eller i skjermkortdelen, brukes ikke skjermkortet før du velger
«Bruk skjermkortet igjen» i menyen. Feilkoden og navnet på delen som sviktet, står i `feil.log` i `%LOCALAPPDATA%\Nattugle Chromium`.
Ingenting sendes av seg selv. «Meld fra» åpner skjemaet på nettsiden med feilkoden fylt ut, og du velger selv om du vil sende det.

## Slik stoppes annonser og sporing

- uBlock Origins filtre, EasyList, EasyPrivacy, EasyList Cookie og Dandelion Sprouts norske liste, oppdatert annenhver dag.
- Sporingsparametere som `utm_source` og `fbclid` fjernes fra adresser.
- HTTPS prøves først, Global Privacy Control sendes, og WebRTC avslører ikke lokale IP-adresser.
- Nettsteder du aldri har åpnet selv, får verken lese eller lagre informasjonskapsler gjennom andre sider. Unntaket er kapsler merket `Partitioned`, som bare gjelder under nettstedet du er på.
- Nattugle trykker «Avvis» på samtykkebannere som har en slik knapp. Andre bannere skjules.
- Når den siste fanen med et nettsted lukkes, slettes det nettstedet har lagret. Har du skrevet passord der, blir du
  spurt om du vil forbli innlogget. «Husk meg på …» finnes også i skjoldmenyen.
- PC-en blir vanskeligere å kjenne igjen: lerret, lyd, skjermkort og maskinvare gir litt andre svar på hvert nettsted.
  Kan settes til strengt, eller slås av for ett nettsted i skjoldmenyen.
- Ordbøkene til stavekontrollen følger med, og motoren henter ingenting fra Google.

## Slik stoppes svindel

- Adresser sjekkes på PC-en mot HaGeZis lister over falske butikker, svindel og skadelig programvare.
- Du får en advarsel når en adresse etterligner norske banker, Vipps, BankID, Posten, Skatteetaten og andre kjente navn.
- Du blir spurt før programfiler lastes ned, med en tydeligere advarsel for navn som `faktura.pdf.exe`.
- Varsler fra nettsteder og vinduer som åpner seg selv er av som standard.

Ingen liste fanger alt. Nye svindelsider kan slippe gjennom.

## Begrensninger

- Tunge nettsteder bruker mye minne, som i andre Chromium-nettlesere.
- Netflix og andre tjenester med kopisperre (Widevine) virker ikke.
- Ikke alle utvidelser virker, for Electron mangler noen av funksjonene i Chrome. Utvidelser som blokkerer trafikk selv,
  som annonseblokkere, får ikke gjort det. Hurtigtastene til utvidelser og egne skript i Tampermonkey virker heller ikke.
- Passordene beskyttes av Windows-kontoen din. Et program som kjører som deg, kan lese dem, som i andre nettlesere.
- På `accounts.google.com` og `accounts.youtube.com` oppgir Nattugle navnet sitt, og vernet mot gjenkjenning er av. Ellers
  avviser Google innloggingen. Andre nettsteder ser en vanlig Chromium.
- På Mac ligger informasjonskapslene ukryptert i datamappen. Motorens kryptering er knyttet til en betalt Apple-signatur.
- Vernet mot gjenkjenning gjelder selve siden, ikke bakgrunnsskript (workers).

Alle data ligger i `%LOCALAPPDATA%\Nattugle Chromium`, og på Mac i `~/Library/Application Support/Nattugle Chromium`.

## Oppbygning

- `src/` er kjernen i Rust: filtre, svindelvern, innstillinger, bokmerker og nettleserens egne sider. Den bygges til WebAssembly.
- `app/` er vinduet, fanene og alt som snakker med Chromium, gjennom Electron. `net.js` har vernet, `ui.*` er grensesnittet.
- Sidene kjører i Chromiums sandkasse, uten tilgang til Node eller nettleserens egne sider.

## Bygge selv

Krever Rust med `wasm32-unknown-unknown`, og Node 24.

```
npm ci && npm ci --prefix app
npm run core    # bygger kjernen
npm start       # starter Nattugle
npm test        # kjører hele nettleseren mot en lokal nettserver
npm run dist    # lager installeren for Windows
npm run dist:mac # lager diskfilene for Mac, på en Mac
```

GitHub Actions kjører testene på Windows og Mac ved hver endring. `gi-ut.yml` gir ut av seg selv når en ny versjon
ligger på hovedgrenen og alle testene består.
Installerte Nattugler henter den selv. `oppdater.yml` ser hver natt etter rettelser til motoren, prøver dem på Windows og Mac og gir
dem ut når alt består. Nye hovedversjoner av motoren tas inn for hånd.

## Lisens

GPL-3.0-or-later. `assets/resources.json` er laget fra uBlock Origin (GPLv3) med `tools/gen.mjs`. Filterlistene har egne
lisenser, se toppen av hver liste.
