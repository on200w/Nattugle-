![Nattugle](assets/logo/github-forhandsvisning.png)

# Nattugle

En lett nettleser for Windows med innebygd annonse- og sporingsblokkering.

## Bruk

Start `nattugle.exe`. `WebView2Loader.dll` må ligge i samme mappe. Ingenting installeres. Nattugle trenger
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

## Slik holdes minnebruken nede

- Fanelinje og meny tegnes direkte av programmet, ikke som en nettside.
- Filtrene ligger i en ferdig kompilert tabell på rundt 12 MB. Den bygges i en egen prosess som avsluttes etterpå.
- Bakgrunnsfaner fryses etter ett minutt og lukkes ned etter 15 (kan endres i menyen). Faner med lyd eller
  påbegynte skjemaer lukkes ikke. En fane som er lukket ned, lastes på nytt og mister tilbake-historikken.
- Gjenåpnede faner lastes først når du klikker på dem.

## Slik stoppes annonser og sporing

- uBlock Origins filtre, EasyList, EasyPrivacy, EasyList Cookie og Dandelion Sprouts norske liste, oppdatert annenhver dag.
- Sporingsparametere som `utm_source` og `fbclid` fjernes fra adresser.
- HTTPS prøves først, Global Privacy Control sendes, og WebRTC avslører ikke lokale IP-adresser.
- Edges strenge sporingsvern er på.

## Begrensninger

- Motoren er Chromium via WebView2, så tunge nettsteder bruker fortsatt mye minne.
- Microsoft SmartScreen er på som standard og beskytter mot svindelsider, men kan sende adresser til Microsoft. Den kan slås av i menyen.
- WebSocket-trafikk kan ikke filtreres gjennom WebView2.

Alle data ligger i `%LOCALAPPDATA%\Nattugle`.

## Bygge selv

På Windows med Rust: `cargo build --release`. Fra Linux: `cargo build --release --target x86_64-pc-windows-gnu` med mingw-w64.
Tester: `cargo test`, og `cargo build --release --example filterserver && node tests/page.mjs` (krever Playwright).

## Lisens

GPL-3.0-or-later. `assets/resources.json` er laget fra uBlock Origin (GPLv3) med `tools/gen.mjs`. Filterlistene har egne
lisenser, se toppen av hver liste.
