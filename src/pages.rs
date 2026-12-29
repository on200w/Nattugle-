//! Nettleserens egne sider. De serveres direkte fra programmet og går aldri ut på nettet.
use crate::{
    block, keys, scam,
    store::{decode, encode, host, site, Page, Store, BUTTONS, SEARCH},
};

pub const ORIGIN: &str = "nattugle://app/";
pub const START: &str = "nattugle://app/start";
pub const SETTINGS: &str = "nattugle://app/settings";
pub const BACKGROUND: &str = "nattugle://app/background";
pub const DOWNLOADS: &str = "nattugle://app/downloads";
pub const HISTORY: &str = "nattugle://app/history";

pub fn is_internal(url: &str) -> bool {
    url.starts_with(ORIGIN)
}

pub fn blocked_url(url: &str) -> String {
    format!("{ORIGIN}blocked?{}", encode(url))
}

pub fn error_url(code: &str, url: &str) -> String {
    format!("{ORIGIN}error?{}&{}", encode(code), encode(url))
}

/// Advarsel før en side som står på svindellisten eller etterligner et kjent merke.
pub fn warning_url(url: &str) -> String {
    format!("{ORIGIN}warning?{}", encode(url))
}

fn esc(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;").replace('\'', "&#39;")
}

/// Teksten om hver versjon. Den brukes også i utgivelsen på GitHub, se gi-ut.yml.
#[derive(serde::Deserialize)]
struct News {
    v: String,
    /// Bare en ny motor. Legges til av tools/motor.mjs.
    #[serde(default)]
    engine: bool,
    /// Overskrift, tekst og navnet på et bilde i app/nytt, når nyheten endrer utseendet. Bildene lages av tools/nytt-bilder.mjs.
    points: Vec<Vec<String>>,
}

fn news() -> Vec<News> {
    serde_json::from_str(include_str!("nytt.json")).unwrap_or_default()
}

fn version(v: &str) -> (u32, u32, u32) {
    let mut n = v.split('.').map(|x| x.parse().unwrap_or(0));
    let mut next = || n.next().unwrap_or(0);
    (next(), next(), next())
}

/// Finnes det noe å fortelle en som hadde versjonen `from`? Rene motorrettelser åpner ikke siden, men står der sammen med resten.
pub fn has_news(from: &str) -> bool {
    news().iter().any(|n| !n.engine && version(&n.v) > version(from))
}

const CSS: &str = include_str!("pages.css");

fn page(title: &str, class: &str, theme: &str, body: &str, js: &str) -> String {
    format!(
        "<!doctype html><html lang=nb class=\"{class}\" style=\"{theme}\"><meta charset=utf-8><title>{title}</title><style>{CSS}</style>\
         <main>{body}</main><script>const send=m=>nattugle.post(m);\
         nattugle.on(m=>{{if(m.t=='theme')document.documentElement.style.cssText=m.css}});{js}</script></html>"
    )
}

/// Data til et skript i siden. `<` skrives om så innholdet ikke kan lukke script-elementet.
fn data(v: serde_json::Value) -> String {
    format!("const DATA={};", v.to_string().replace('<', "\\u003c"))
}

/// Tekster og skript som følger med. På Mac nevner de Mac og ikke Windows.
fn own(text: &str) -> String {
    if !keys::mac() {
        return text.into();
    }
    let swap = [("Windows-bruker", "Mac-bruker"), ("Windows", "macOS"), ("PC-en", "Mac-en"), ("annen PC", "annen Mac"), ("Ctrl+Skift+N", "⇧⌘N"), ("bokmerker, eksportert fra en nettleser.", "bokmerker, eksportert fra en nettleser. I Safari ligger det under Arkiv og Eksporter.")];
    swap.iter().fold(text.to_string(), |t, (a, b)| t.replace(a, b))
}

/// Innstillingene slik siden trenger dem.
fn settings_data(st: &Store) -> String {
    data(serde_json::json!({
        "settings": st.settings,
        "search": SEARCH.iter().map(|s| s.0).collect::<Vec<_>>(),
        "buttons": BUTTONS,
        "lists": block::LISTS.iter().filter(|l| !l.name.is_empty()).map(|l| (l.file, l.name)).collect::<Vec<_>>(),
        "actions": keys::actions(keys::mac()).collect::<Vec<_>>(),
        "mac": keys::mac(),
    }))
}

fn thousands(n: u64) -> String {
    let s = n.to_string();
    s.as_bytes().rchunks(3).rev().map(|c| std::str::from_utf8(c).unwrap()).collect::<Vec<_>>().join("\u{a0}")
}

fn row(p: &Page) -> String {
    format!("<a href=\"{}\"><b>{}</b><span>{}</span></a>", esc(&p.url), esc(if p.title.is_empty() { &p.url } else { &p.title }), esc(host(&p.url)))
}

pub fn render(url: &str, st: &Store, theme: &str) -> Option<String> {
    let path = url.strip_prefix(ORIGIN)?.split('#').next()?;
    let (name, query) = path.split_once('?').unwrap_or((path, ""));
    Some(match name {
        "start" => {
            let set = &st.settings;
            let mut body = String::new();
            body += concat!("<div class=logo>", include_str!("../assets/logo/nattugle-liten.svg"), "</div>");
            if set.start_clock {
                body += &format!(
                    "<a class=\"clock size{}{}\" id=clock href=\"nattugle://app/settings#klokke\" title=\"Endre klokka\"></a>",
                    set.clock_size.clamp(0, 2),
                    if set.clock_accent { " accent" } else { "" }
                );
            }
            body += &format!("<form id=f><input id=q autocomplete=off aria-label=Søk placeholder=\"Søk med {} eller skriv en adresse\"></form>", esc(set.search_engine().0));
            let secret = st.room == crate::store::SECRET;
            if secret {
                body += "<div class=secret><h2>Du er i inkognito</h2><p>Når du lukker inkognito, slettes historikken, informasjonskapslene og innloggingene herfra. Utvidelser og lagrede passord er av.</p><p>Filer du laster ned og bokmerker du lager, blir værende. Nettstedene, jobben eller skolen og nettleverandøren kan fortsatt se hva du gjør.</p></div>";
            }
            if set.start_count && !secret {
                body += &format!("<p class=count><strong>{}</strong> annonser og sporere blokkert til nå</p>", thousands(set.total_blocked));
            }
            if set.start_marks && !secret {
                let tiles: String = st
                    .marks()
                    .filter(|p| p.folder.is_empty())
                    .take(60)
                    .map(|p| {
                        let first = site(&p.url).chars().next().unwrap_or('?').to_uppercase().to_string();
                        let name = if p.title.is_empty() { site(&p.url) } else { &p.title };
                        format!("<a href=\"{}\" title=\"{}\"><i>{}</i><b>{}</b></a>", esc(&p.url), esc(name), esc(&first), esc(name))
                    })
                    .collect();
                body += &if tiles.is_empty() { "<p class=dim style=margin-top:32px>Trykk på stjernen i adressefeltet for å lagre en side her.</p>".into() } else { format!("<nav class=tiles>{tiles}</nav>") };
            }
            page(
                "Ny fane",
                if set.start_image && !secret { "start image" } else { "start" },
                theme,
                &body,
                &[
                    &data(serde_json::json!({"style": set.clock_style, "date": set.clock_date})),
                    include_str!("clock.js"),
                    "f.onsubmit=e=>{e.preventDefault();if(q.value.trim())send({t:'go',q:q.value})};\
                     const c=document.getElementById('clock');if(c){const u=()=>{c.setAttribute('aria-label',`Klokka er ${showClock(c,DATA.style,DATA.date)}. Endre klokka`);setTimeout(u,60000-Date.now()%60000)};u()}",
                ]
                .concat(),
            )
        }
        "settings" => page("Innstillinger", "settings", theme, &own(include_str!("settings.html")), &[&settings_data(st), include_str!("presets.js"), include_str!("clock.js"), &own(include_str!("standard.js")), include_str!("settings.js")].concat()),
        "history" => {
            let rows: String = st.seen().rev().take(1000).map(row).collect();
            let body = if rows.is_empty() { "<p class=dim>Ingen historikk.</p>".into() } else { format!("<button id=c>Slett historikken</button><nav class=list>{rows}</nav>") };
            page("Historikk", "", theme, &format!("<h1>Historikk</h1>{body}"), "const c=document.getElementById('c');if(c)c.onclick=()=>send({t:'clear-history'})")
        }
        "welcome" => {
            let keys: serde_json::Map<_, _> = keys::ACTIONS.iter().map(|a| (a.0.to_string(), keys::shown(keys::current(a.0, &st.settings.keys, keys::mac()), keys::mac()).into())).collect();
            let known: Vec<u32> = st.settings.rooms.iter().map(|r| r.id).collect();
            page(
                "Velkommen",
                "welcome",
                theme,
                &own(include_str!("welcome.html")).replace("LOGO", include_str!("../assets/logo/nattugle-liten.svg")),
                &[&data(serde_json::json!({"mac": keys::mac(), "settings": st.settings, "keys": keys, "first": known, "search": SEARCH.iter().map(|s| s.0).collect::<Vec<_>>()})), include_str!("presets.js"), include_str!("rooms.js"), &own(include_str!("standard.js")), include_str!("anbefalt.js"), &own(include_str!("welcome.js"))].concat(),
            )
        }
        "rooms" => page(
            "Arbeidsområder",
            "rooms",
            theme,
            "<h1>Arbeidsområder</h1><p class=dim>Hvert område har egne faner, innlogginger, bokmerker og historikk. Innstillingene er felles.</p><div id=list></div>\
             <form id=add class=pick><input type=text id=fresh maxlength=30 placeholder=\"Navn på nytt område\" aria-label=\"Navn på nytt område\"><button>Lag nytt</button></form>",
            &[&data(serde_json::json!({"rooms": st.settings.rooms, "room": st.room})), include_str!("rooms.js"), include_str!("rooms-page.js")].concat(),
        ),
        "bookmarks" => page(
            "Bokmerker",
            "bookmarks",
            theme,
            "<h1>Bokmerker</h1><div class=pick><input type=text id=find placeholder=\"Søk i bokmerkene\" aria-label=\"Søk i bokmerkene\" autocomplete=off><a class=\"button plain\" href=\"nattugle://app/welcome#import\">Hent fra en annen nettleser</a></div><div id=list></div><p id=none class=dim></p>",
            &[&data(serde_json::json!({"marks": st.marks().collect::<Vec<_>>()})), include_str!("bookmarks.js")].concat(),
        ),
        "nytt" => {
            // `fra` er versjonen brukeren hadde. Uten den er siden åpnet fra menyen, og viser den nyeste versjonen,
            // eller de nyeste til og med den første som er mer enn en ny motor. Resten kommer frem med en knapp.
            let from = query.strip_prefix("fra=").map(version);
            let all = news();
            let latest = all.iter().position(|n| !n.engine).map_or(all.len(), |i| i + 1);
            let new: String = all
                .iter()
                .enumerate()
                .filter(|(_, n)| from.is_none_or(|f| version(&n.v) > f))
                .map(|(i, n)| {
                    let points: String = n
                        .points
                        .iter()
                        .map(|p| {
                            let part = |i: usize| p.get(i).map_or("", |x| x.as_str());
                            let image = if part(2).is_empty() { String::new() } else { format!("<img src=\"nattugle://app/nytt/{}\" alt=\"\" loading=lazy>", esc(part(2))) };
                            format!("<li><b>{}</b><span>{}</span>{image}</li>", esc(part(0)), esc(&own(part(1))))
                        })
                        .collect();
                    let old = if from.is_none() && i >= latest { " class=old hidden" } else { "" };
                    format!("<section{old}><h2>Versjon {}</h2><ul>{points}</ul></section>", esc(&n.v))
                })
                .collect();
            let lead = if from.is_some() { "<p class=lead>Nattugle er oppdatert.</p>" } else { "" };
            let rest = if from.is_none() && latest < all.len() { "<button id=eldre class=plain>Vis eldre versjoner</button>" } else { "" };
            let off = "<label class=row><div><b>Vis denne siden etter en oppdatering</b></div><input type=checkbox id=vis></label>";
            let more = "<p class=dim>Alle utgivelsene ligger på <a href=\"https://github.com/on200w/Nattugle-/releases\">GitHub</a>.</p>";
            let js = format!("vis.checked={};vis.onchange=()=>send({{t:'news',on:vis.checked}});const e=document.getElementById('eldre');if(e)e.onclick=()=>{{const o=document.querySelectorAll('.old');for(const x of o)x.hidden=false;e.remove();o[0].tabIndex=-1;o[0].focus({{preventScroll:true}})}}", st.settings.news);
            page("Nytt i Nattugle", "nytt", theme, &format!("<div class=logo>{}</div><h1>Nytt i Nattugle</h1>{lead}{new}{rest}{off}{more}", include_str!("../assets/logo/nattugle-liten.svg")), &js)
        }
        "passwords" => page("Passord", "bookmarks", theme, &own(include_str!("passwords.html")), &own(include_str!("passwords.js"))),
        "extensions" => page("Utvidelser", "extensions", theme, include_str!("extensions.html"), &[include_str!("anbefalt.js"), include_str!("extensions.js")].concat()),
        "warning" => {
            let target = decode(query);
            let h = host(&target);
            let (text, official) = match scam::impersonates(h) {
                Some(b) => (
                    format!("Adressen ligner på <b>{0}</b>, men den tilhører ikke {0}. Slike sider brukes ofte til å lure til seg passord, BankID-koder og kortnummer.", esc(b.name)),
                    format!("<a class=button id=o href=\"https://{0}/\">Gå til den ekte siden, {0}</a> ", b.official[0]),
                ),
                None => ("Adressen står på en liste over kjente svindelsider, falske butikker og sider med skadelig programvare.".into(), String::new()),
            };
            page(
                "Mulig svindel",
                "warning",
                theme,
                &format!(
                    "<h1>Dette kan være svindel</h1><p class=url>{}</p><p>{text}</p><p>Ikke skriv inn passord, koder eller kortnummer her.</p>\
                     <p class=acts>{official}<button id=b{}>Gå tilbake</button> <button id=p class=plain>Jeg er sikker, åpne siden</button></p>",
                    esc(h),
                    if official.is_empty() { "" } else { " class=plain" }
                ),
                "b.onclick=()=>history.length>1?history.back():send({t:'home'});p.onclick=()=>send({t:'proceed'})",
            )
        }
        "blocked" => {
            let target = decode(query);
            page(
                "Siden er blokkert",
                "",
                theme,
                &format!(
                    "<h1>Siden er blokkert</h1><p><b>{}</b> står på en av filterlistene, vanligvis fordi den sporer deg, viser annonser eller er skadelig.</p>\
                     <p class=url>{}</p><button id=b>Gå tilbake</button> <button id=p class=plain>Åpne likevel</button>",
                    esc(host(&target)),
                    esc(&target)
                ),
                "b.onclick=()=>history.length>1?history.back():send({t:'home'});p.onclick=()=>send({t:'proceed'})",
            )
        }
        "downloads" => page("Nedlastinger", "", theme, "<h1>Nedlastinger</h1><div id=d class=downloads></div>", include_str!("downloads.js")),
        "error" => {
            let (code, target) = query.split_once('&').unwrap_or((query, ""));
            let target = decode(target);
            let code = decode(code);
            let h = esc(host(&target));
            let (title, text) = match code.as_str() {
                "ERR_NAME_NOT_RESOLVED" | "ERR_NAME_RESOLUTION_FAILED" => ("Fant ikke nettstedet", format!("Det finnes ikke noe nettsted på <b>{h}</b>. Sjekk at adressen er riktig skrevet.")),
                "ERR_INTERNET_DISCONNECTED" | "ERR_NETWORK_CHANGED" | "ERR_ADDRESS_UNREACHABLE" => ("Ingen nettforbindelse", "Sjekk nettverket eller det trådløse nettet, og prøv igjen.".into()),
                c if c.starts_with("ERR_CERT") || c.starts_with("ERR_SSL") => ("Forbindelsen er ikke trygg", format!("Nattugle kunne ikke bekrefte at dette virkelig er <b>{h}</b>. Noen kan prøve å lese det du sender, eller nettstedet er satt opp feil. Siden er derfor ikke åpnet.")),
                "ERR_CONNECTION_TIMED_OUT" | "ERR_TIMED_OUT" => ("Nettstedet svarer ikke", format!("<b>{h}</b> brukte for lang tid på å svare. Prøv igjen om litt.")),
                _ => ("Siden kunne ikke åpnes", format!("Noe gikk galt da Nattugle hentet siden fra <b>{h}</b>.")),
            };
            page(title, "", theme, &format!("<h1>{title}</h1><p>{text}</p><p class=url>{}</p><p class=dim>{}</p><button id=r>Prøv igjen</button>", esc(&target), esc(&code)), "r.onclick=()=>send({t:'retry'})")
        }
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn escapes_everything_from_outside() {
        let mut s = Store::open("", "", "");
        s.visit("https://x.no/\"><script>1</script>", "<img onerror=1>", 0);
        s.toggle_bookmark("https://x.no/\"><script>1</script>", "<img onerror=1>");
        s.settings.my_filters = "</script><script>1".into();
        s.bookmarks[0].folder = "<script>1".into();
        s.settings.rooms[0].name = "</script><script>1".into();
        for u in [format!("{ORIGIN}welcome"), format!("{ORIGIN}rooms"), format!("{ORIGIN}bookmarks"), START.to_string(), SETTINGS.to_string(), warning_url("https://x.no/\"><script>1</script>"), HISTORY.to_string(), blocked_url("https://x.no/\"><script>1</script>"), error_url("ERR_<script>1", "https://x.no/\"><script>1</script>")] {
            let h = render(&u, &s, "").unwrap();
            assert!(!h.contains("<script>1") && !h.contains("<img"), "{u}");
        }
        // tests/ui.mjs åpner de ferdige sidene i en ekte nettleser.
        if let Ok(dir) = std::env::var("NATTUGLE_PAGES") {
            let st = Store::open("", "", "");
            let css = crate::theme::theme(false, None, None).css();
            for (name, u) in [("start", START.to_string()), ("settings", SETTINGS.to_string()), ("warning", warning_url("https://vipps-betaling.com/x")), ("listed", warning_url("https://falsk.example/")), ("error", error_url("ERR_NAME_NOT_RESOLVED", "https://finnesikke.no/")), ("downloads", DOWNLOADS.to_string()), ("welcome", format!("{ORIGIN}welcome")), ("rooms", format!("{ORIGIN}rooms")), ("bookmarks", format!("{ORIGIN}bookmarks")), ("passwords", format!("{ORIGIN}passwords")), ("extensions", format!("{ORIGIN}extensions"))] {
                std::fs::write(format!("{dir}/{name}.html"), render(&u, &st, &css).unwrap()).unwrap();
            }
        }
        assert_eq!(thousands(1234567), "1\u{a0}234\u{a0}567");
    }
}
