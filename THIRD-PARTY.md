# Innhold fra andre

Nattugle er lisensiert under GPL-3.0-or-later (se `LICENSE.txt`). Disse delene kommer fra andre:

| Del | Hvor | Lisens |
| --- | --- | --- |
| Skript og erstatningsfiler fra [uBlock Origin](https://github.com/gorhill/uBlock) | `assets/resources.json`, laget med `tools/gen.mjs` | GPL-3.0 |
| [uBlock filters](https://github.com/uBlockOrigin/uAssets) | `assets/lists/{filters,privacy,badware,quick-fixes,unbreak,removeparam}.txt.gz` | GPL-3.0 |
| [EasyList, EasyPrivacy og EasyList Cookie](https://easylist.to/pages/licence.html) | `assets/lists/{easylist,easyprivacy,cookies}.txt.gz` | GPL-3.0-or-later eller CC BY-SA 3.0 |
| [Dandelion Sprouts norske filtre](https://github.com/DandelionSprout/adfilt) | `assets/lists/norwegian.txt.gz` | [Dandelicence](https://github.com/DandelionSprout/adfilt/blob/master/LICENSE.md) |
| [HaGeZi DNS Blocklists](https://github.com/hagezi/dns-blocklists) (Fake, Threat Intelligence Feeds Mini) | `assets/lists/scam-{fake,threats}.txt.gz` | GPL-3.0 |
| [Electron](https://www.electronjs.org/), med [Chromium](https://www.chromium.org/) og Node.js | Følger med programmet | MIT. Chromiums lisenser ligger i `resources/lisenser/LICENSES.chromium.html` og åpnes med «Lisenser» i menyen |
| [electron-updater](https://www.electron.build/) | Følger med programmet | MIT |
| [electron-chrome-extensions](https://github.com/samuelmaddock/electron-browser-shell) av Samuel Maddock | Følger med programmet | MIT |
| Ordbøker for bokmål og engelsk, fra [Chromium](https://chromium.googlesource.com/chromium/deps/hunspell_dictionaries/) | `assets/ordbok` | Se `assets/ordbok/LICENSE.txt` |
| [adblock-rust](https://github.com/brave/adblock-rust) fra Brave | Rust-bibliotek | MPL-2.0 |
| Skriften [Bricolage Grotesque](https://github.com/ateliertriay/bricolage) | `docs/skrift/`, bare på nettsiden | OFL-1.1 |
| [NSIS](https://nsis.sourceforge.io/License) | Installeren er laget med NSIS | zlib/libpng, LZMA-delen CPL-1.0 med unntak |
| Logoene til de foreslåtte utvidelsene | `app/logoer`, for å vise hvilken utvidelse det er | Tilhører lagerne av hver utvidelse. Nattugle er ikke knyttet til dem |

Resten av Rust-bibliotekene står i `Cargo.lock`, og resten av JavaScript-bibliotekene i `app/package-lock.json`.
