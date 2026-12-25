![Nattugle](assets/logo/github-forhandsvisning.png)

# Nattugle

En lett nettleser for Windows med innebygd annonse- og sporingsblokkering.

[Nettside og nedlasting](https://on200w.github.io/Nattugle-/)

## Bruk

Kjør `Nattugle-installer.exe`, eller start `nattugle.exe` rett fra en mappe der også `WebView2Loader.dll` ligger.
Installeren legger Nattugle i `%LOCALAPPDATA%\Programs\Nattugle` og trenger ikke administratortilgang. Nattugle trenger
WebView2 fra Microsoft Edge, som følger med Windows 11 og de fleste Windows 10-maskiner.

Skjoldet viser hvor mye som er stoppet på siden. Klikk på det for å se hvem det var, eller for å slå av
blokkeringen på et nettsted som ikke virker.

| Tast | Gjør |
| --- | --- |
| Ctrl+T / Ctrl+W / Ctrl+Skift+T | Ny fane / lukk fane / åpne lukket fane |
| Ctrl+Tab, Ctrl+1–9 | Bytt fane |
| Ctrl+L | Gå til adressefeltet |
| Ctrl+D / Ctrl+H / Ctrl+J | Bokmerke / historikk / nedlastinger |
| Ctrl+F, Ctrl+P, F11, F12 | Søk på siden, skriv ut, fullskjerm, utviklerverktøy |

Tastene kan endres. I innstillingene (Ctrl+komma) kan du også velge farger, faner øverst eller på siden, knapper og
rekkefølge i verktøylinjen, bokmerkelinje og innholdet på startsiden.

## Slik holdes minnebruken nede

- Fanelinje og meny tegnes direkte av programmet, ikke som en nettside.
- Filtrene ligger i en ferdig kompilert tabell på rundt 12 MB. Den bygges i en egen prosess som avsluttes etterpå.
- Bakgrunnsfaner fryses etter ett minutt og lukkes ned etter 15 (kan endres i innstillingene). Faner med lyd eller
  påbegynte skjemaer lukkes ikke. En fane som er lukket ned, lastes på nytt og mister tilbake-historikken.
- Gjenåpnede faner lastes først når du klikker på dem.

## Slik stoppes annonser og sporing

- uBlock Origins filtre, EasyList, EasyPrivacy, EasyList Cookie og Dandelion Sprouts norske liste, oppdatert annenhver dag.
- Sporingsparametere som `utm_source` og `fbclid` fjernes fra adresser.
- HTTPS prøves først, Global Privacy Control sendes, og WebRTC avslører ikke lokale IP-adresser.
- Edges strenge sporingsvern er på.
- Nattugle trykker «Avvis» på samtykkebannere som har en slik knapp. Andre bannere skjules.
- Når den siste fanen med et nettsted lukkes, slettes det nettstedet har lagret. Har du skrevet passord der, blir du
  spurt om du vil forbli innlogget. «Husk meg på …» finnes også i skjoldmenyen.
- PC-en blir vanskeligere å kjenne igjen: lerret, lyd, skjermkort og maskinvare gir litt andre svar på hvert nettsted.
  Kan settes til strengt, eller slås av for ett nettsted i skjoldmenyen.
- SponsorBlock kan slås på for YouTube. Tjenesten får IP-adressen din og fire tegn av en kontrollsum, ikke hvilken video du ser.

## Slik stoppes svindel

- Adresser sjekkes på PC-en mot HaGeZis lister over falske butikker, svindel og skadelig programvare.
- Du får en advarsel når en adresse etterligner norske banker, Vipps, BankID, Posten, Skatteetaten og andre kjente navn.
- Du blir spurt før programfiler lastes ned, med en tydeligere advarsel for navn som `faktura.pdf.exe`.
- Varsler fra nettsteder og vinduer som åpner seg selv er av som standard.

Ingen liste fanger alt. Nye svindelsider kan slippe gjennom.

## Begrensninger

- Motoren er Chromium via WebView2, så tunge nettsteder bruker fortsatt mye minne.
- Microsoft SmartScreen er på som standard og beskytter mot svindelsider, men kan sende adresser til Microsoft. Den kan slås av i innstillingene.
- Vernet mot gjenkjenning gjelder selve siden, ikke bakgrunnsskript (workers).
- WebSocket-trafikk kan ikke filtreres gjennom WebView2.

Alle data ligger i `%LOCALAPPDATA%\Nattugle`.

## Bygge selv

På Windows med Rust: `cargo build --release`. Fra Linux: `cargo build --release --target x86_64-pc-windows-gnu` med mingw-w64.
Tester: `cargo test`, og `cargo build --release --example filterserver && node tests/page.mjs` (krever Playwright).
Nettleserens egne sider: `NATTUGLE_PAGES=/tmp/sider cargo test pages && node tests/ui.mjs /tmp/sider`, etter at mappen er laget.

Installeren: `installer/bygg.sh <mappe med nattugle.exe og WebView2Loader.dll>` (krever NSIS). Nettsiden ligger i `docs/`,
og installeren den tilbyr, i `docs/last-ned/`.

## Lisens

GPL-3.0-or-later. `assets/resources.json` er laget fra uBlock Origin (GPLv3) med `tools/gen.mjs`. Filterlistene har egne
lisenser, se toppen av hver liste.
