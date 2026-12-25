# Innhold fra andre

Nattugle er lisensiert under GPL-3.0-or-later (se `LICENSE.txt`). Disse delene kommer fra andre:

| Del | Hvor | Lisens |
| --- | --- | --- |
| Skript og erstatningsfiler fra [uBlock Origin](https://github.com/gorhill/uBlock) | `assets/resources.json`, laget med `tools/gen.mjs` | GPL-3.0 |
| [uBlock filters](https://github.com/uBlockOrigin/uAssets) | `assets/lists/{filters,privacy,badware,quick-fixes,unbreak,removeparam}.txt.gz` | GPL-3.0 |
| [EasyList, EasyPrivacy og EasyList Cookie](https://easylist.to/pages/licence.html) | `assets/lists/{easylist,easyprivacy,cookies}.txt.gz` | GPL-3.0-or-later eller CC BY-SA 3.0 |
| [Dandelion Sprouts norske filtre](https://github.com/DandelionSprout/adfilt) | `assets/lists/norwegian.txt.gz` | [Dandelicence](https://github.com/DandelionSprout/adfilt/blob/master/LICENSE.md) |
| [HaGeZi DNS Blocklists](https://github.com/hagezi/dns-blocklists) (Fake, Threat Intelligence Feeds Mini) | `assets/lists/scam-{fake,threats}.txt.gz` | GPL-3.0 |
| [SponsorBlock](https://sponsor.ajay.app)-data | Hentes bare når funksjonen er slått på | CC BY-NC-SA 4.0 |
| [adblock-rust](https://github.com/brave/adblock-rust) fra Brave | Rust-bibliotek | MPL-2.0 |
| [windows-rs](https://github.com/microsoft/windows-rs), [webview2-rs](https://github.com/wravery/webview2-rs) | Rust-bibliotek | MIT eller Apache-2.0 / MIT |
| WebView2Loader.dll fra Microsoft | Følger med programmet, ikke kildekoden | [WebView2 SDK-lisensen](https://www.nuget.org/packages/Microsoft.Web.WebView2) |
| Skriften [Bricolage Grotesque](https://github.com/ateliertriay/bricolage) | `docs/skrift/`, bare på nettsiden | OFL-1.1 |
| [NSIS](https://nsis.sourceforge.io/License) | Installeren er laget med NSIS | zlib/libpng, LZMA-delen CPL-1.0 med unntak |

Resten av Rust-bibliotekene står i `Cargo.lock`.
