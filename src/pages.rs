//! Nettleserens egne sider. De serveres direkte fra programmet og går aldri ut på nettet.
use crate::{
    block,
    i18n::Lang,
    keys, scam,
    store::{decode, encode, host, Page, Store, BUTTONS, SEARCH},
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

fn page(l: Lang, title: &str, class: &str, theme: &str, body: &str, js: &str) -> String {
    let words = words(l).to_string().replace('<', "\\u003c");
    let (lang, title) = (l.code(), l.t(title));
    format!(
        "<!doctype html><html lang={lang} class=\"{class}\" style=\"{theme}\"><meta charset=utf-8><title>{title}</title><style>{CSS}</style>\
         <main>{body}</main><script>const WORDS={words};const tr=(s,...a)=>String(WORDS[s]??s).replace(/\\{{(\\d)\\}}/g,(all,i)=>(i<a.length?a[i]:all));const send=m=>nattugle.post(m);\
         nattugle.on(m=>{{if(m.t=='theme')document.documentElement.style.cssText=m.css}});{js}</script></html>"
    )
}

/// Data til et skript i siden. `<` skrives om så innholdet ikke kan lukke script-elementet.
fn data(v: serde_json::Value) -> String {
    format!("const DATA={};", v.to_string().replace('<', "\\u003c"))
}

/// Tekster og skript som følger med. På Mac nevner de Mac og ikke Windows. `english` sier hvilket språk teksten er på.
fn own_text(english: bool, text: &str) -> String {
    if !keys::mac() {
        return text.into();
    }
    let en = [("Windows user", "Mac user"), ("Windows", "macOS"), ("the PC", "the Mac"), ("this PC", "this Mac"), ("your PC", "your Mac"), ("another PC", "another Mac"), ("Ctrl+Shift+N", "⇧⌘N"), ("bookmarks exported from a browser.", "bookmarks exported from a browser. In Safari you find this under File and Export.")];
    let nb = [("Windows-bruker", "Mac-bruker"), ("Windows", "macOS"), ("PC-en", "Mac-en"), ("annen PC", "annen Mac"), ("Ctrl+Skift+N", "⇧⌘N"), ("bokmerker, eksportert fra en nettleser.", "bokmerker, eksportert fra en nettleser. I Safari ligger det under Arkiv og Eksporter.")];
    let swap: &[(&str, &str)] = if english { &en } else { &nb };
    swap.iter().fold(text.to_string(), |t, (a, b)| t.replace(a, b))
}

fn own(l: Lang, text: &str) -> String {
    own_text(l.0, text)
}

/// Ordlisten til skriptene. På Mac er skriptene skrevet om av `own`, så nøklene må skrives om likt.
fn words(l: Lang) -> serde_json::Value {
    let all = l.words();
    if !keys::mac() {
        return all;
    }
    all.as_object().into_iter().flatten().map(|(k, v)| (own_text(false, k), serde_json::Value::from(own_text(true, v.as_str().unwrap_or(""))))).collect::<serde_json::Map<_, _>>().into()
}

/// Innstillingene slik siden trenger dem.
fn settings_data(st: &Store) -> String {
    let l = st.lang();
    data(serde_json::json!({
        "settings": st.page_settings(),
        "search": SEARCH.iter().map(|s| s.0).collect::<Vec<_>>(),
        "buttons": BUTTONS.iter().map(|b| (b.0, l.t(b.1))).collect::<Vec<_>>(),
        "lists": block::LISTS.iter().filter(|l| !l.name.is_empty()).map(|x| (x.file, l.t(x.name), l.t(x.about))).collect::<Vec<_>>(),
        "actions": keys::actions(keys::mac()).map(|a| (a.0, l.t(a.1), a.2)).collect::<Vec<_>>(),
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
    let l = st.lang();
    let path = url.strip_prefix(ORIGIN)?.split('#').next()?;
    let (name, query) = path.split_once('?').unwrap_or((path, ""));
    Some(match name {
        "start" => {
            let secret = st.room == crate::store::SECRET;
            // Bare det som gjelder startsiden. Resten av innstillingene har den ikke bruk for.
            let own_part = |s: &crate::store::Settings| -> serde_json::Map<String, serde_json::Value> {
                let all = serde_json::to_value(s).unwrap_or_default();
                all.as_object().into_iter().flatten().filter(|(k, _)| k.starts_with("start_") || k.starts_with("clock_")).map(|(k, v)| (k.clone(), v.clone())).collect()
            };
            let mut settings = own_part(&st.settings);
            if secret {
                settings.retain(|k, _| !["start_name", "start_greeting", "start_link_list", "start_text"].contains(&k.as_str()));
            }
            let marks: Vec<_> = st.marks().filter(|p| p.folder.is_empty() && !secret).take(60).map(|p| serde_json::json!({"url": p.url, "title": p.title})).collect();
            page(
                l,
                "Ny fane",
                "start",
                theme,
                concat!("<template id=logo>", include_str!("../assets/logo/nattugle-liten.svg"), "</template><div id=page></div>"),
                &[
                    &data(serde_json::json!({
                        "settings": settings, "standard": own_part(&Default::default()), "marks": marks, "secret": secret,
                        "blocked": thousands(st.settings.total_blocked), "search": st.settings.search_engine().0,
                    })),
                    include_str!("clock.js"),
                    &own(l, include_str!("start.js")),
                ]
                .concat(),
            )
        }
        "settings" => page(l, "Innstillinger", "settings", theme, &own(l, &l.html(include_str!("settings.html"))), &[&settings_data(st), include_str!("presets.js"), &own(l, include_str!("standard.js")), include_str!("settings.js")].concat()),
        "history" => {
            let rows: String = st.visible().rev().take(1000).map(row).collect();
            let body = if rows.is_empty() { l.html("<p class=dim>Ingen historikk.</p>") } else { format!("{}<nav class=list>{rows}</nav>", l.html("<button id=c>Slett historikken</button>")) };
            page(l, "Historikk", "", theme, &format!("<h1>{}</h1>{body}", l.t("Historikk")), "const c=document.getElementById('c');if(c)c.onclick=()=>send({t:'clear-history'})")
        }
        "welcome" => {
            let keys: serde_json::Map<_, _> = keys::ACTIONS.iter().map(|a| (a.0.to_string(), keys::shown_in(keys::current(a.0, &st.settings.keys, keys::mac()), keys::mac(), l.0).into())).collect();
            let known: Vec<u32> = st.settings.rooms.iter().map(|r| r.id).collect();
            page(
                l,
                "Velkommen",
                "welcome",
                theme,
                &own(l, &l.html(&include_str!("welcome.html").replace("EPOST", include_str!("mail.html")))).replace("LOGO", include_str!("../assets/logo/nattugle-liten.svg")),
                &[&data(serde_json::json!({"mac": keys::mac(), "lang": l.code(), "settings": st.page_settings(), "keys": keys, "first": known, "search": SEARCH.iter().map(|s| s.0).collect::<Vec<_>>()})), include_str!("presets.js"), include_str!("rooms.js"), &own(l, include_str!("standard.js")), include_str!("anbefalt.js"), &own(l, include_str!("mail.js")), &own(l, include_str!("welcome.js"))].concat(),
            )
        }
        "rooms" => page(
            l,
            "Arbeidsområder",
            "rooms",
            theme,
            &l.html("<h1>Arbeidsområder</h1><p class=dim>Hvert område har egne faner, innlogginger, bokmerker, historikk og e-post. De andre innstillingene er felles. Deler du maskinen med noen, kan dere ha hvert deres område med lås.</p><div id=list></div><div id=autolock hidden></div>\
             <form id=add class=pick><input type=text id=fresh maxlength=30 placeholder=\"Navn på nytt område\" aria-label=\"Navn på nytt område\"><button>Lag nytt</button></form>"),
            &[&data(serde_json::json!({"rooms": st.rooms(), "room": st.room, "lock_leave": st.settings.lock_leave, "lock_minutes": st.settings.lock_minutes})), include_str!("rooms.js"), &own(l, include_str!("rooms-page.js"))].concat(),
        ),
        "bookmarks" => page(
            l,
            "Bokmerker",
            "bookmarks",
            theme,
            &l.html("<h1>Bokmerker</h1><div class=pick><input type=text id=find placeholder=\"Søk i bokmerkene\" aria-label=\"Søk i bokmerkene\" autocomplete=off><a class=\"button plain\" href=\"nattugle://app/welcome#import\">Hent fra en annen nettleser</a></div><div id=list></div><p id=none class=dim></p>"),
            &[&data(serde_json::json!({"marks": st.marks().collect::<Vec<_>>()})), include_str!("bookmarks.js")].concat(),
        ),
        "nytt" => {
            // `fra` er versjonen brukeren hadde. Uten den er siden åpnet fra menyen, og viser den nyeste versjonen,
            // eller de nyeste til og med den første som er mer enn en ny motor. Resten kommer frem med en knapp.
            // `epost` viser e-postpanelet, også for dem som ikke vil se nyhetene ellers.
            let mail = query.split('&').any(|q| q == "epost");
            let from = query.split('&').find_map(|q| q.strip_prefix("fra=")).map(version);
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
                            let image = if part(2).is_empty() { String::new() } else { format!("<img src=\"nattugle://app/nytt/{}?__BILDE__\" alt=\"\" loading=lazy>", esc(part(2))) };
                            format!("<li><b>{}</b><span>{}</span>{image}</li>", esc(l.t(part(0))), esc(&own(l, l.t(part(1)))))
                        })
                        .collect();
                    let old = if from.is_none() && i >= latest { " class=old hidden" } else { "" };
                    format!("<section{old}><h2>{} {}</h2><ul>{points}</ul></section>", l.t("Versjon"), esc(&n.v))
                })
                .collect();
            let lead = l.html(if from.is_some() { "<p class=lead>Nattugle er oppdatert.</p>" } else { "" });
            let rest = l.html(if from.is_none() && latest < all.len() { "<button id=eldre class=plain>Vis eldre versjoner</button>" } else { "" });
            let off = l.html("<label class=row><div><b>Vis denne siden etter en oppdatering</b></div><input type=checkbox id=vis></label>");
            let more = l.html("<p class=dim>Alle utgivelsene ligger på <a href=\"https://github.com/on200w/Nattugle-/releases\">GitHub</a>.</p>");
            let intro = if mail { l.html(&format!("<section class=mailnews><h2>E-posten rett i nettleseren</h2><p class=dim>Velg tjenesten du bruker. Du kan bytte eller slå det av under E-post i innstillingene.</p>{}</section>", include_str!("mail.html"))) } else { String::new() };
            let js = format!("vis.checked={};vis.onchange=()=>send({{t:'news',on:vis.checked}});const e=document.getElementById('eldre');if(e)e.onclick=()=>{{const o=document.querySelectorAll('.old');for(const x of o)x.hidden=false;e.remove();o[0].tabIndex=-1;o[0].focus({{preventScroll:true}})}}", st.settings.news);
            page(l, "Nytt i Nattugle", "nytt", theme, &format!("<div class=logo>{}</div><h1>{}</h1>{lead}{intro}{new}{rest}{off}{more}", include_str!("../assets/logo/nattugle-liten.svg"), l.t("Nytt i Nattugle")), &if mail { [&data(serde_json::json!({"mail": st.mail()})), &own(l, include_str!("mail.js")), "mailPicker(DATA.mail);", &js].concat() } else { js })
        }
        "passwords" => page(l, "Passord", "bookmarks", theme, &own(l, &l.html(include_str!("passwords.html"))), &own(l, include_str!("passwords.js"))),
        "traffic" => page(l, "Blokkert på siden", "traffic", theme, &l.html(include_str!("traffic.html")), include_str!("traffic.js")),
        "extensions" => page(l, "Utvidelser", "extensions", theme, &l.html(include_str!("extensions.html")), &[include_str!("anbefalt.js"), include_str!("extensions.js")].concat()),
        "warning" => {
            let target = decode(query);
            let h = host(&target);
            let (text, official) = match scam::impersonates(h) {
                Some(b) => (
                    l.t("Adressen ligner på <b>{0}</b>, men den tilhører ikke {0}. Slike sider brukes ofte til å lure til seg passord, BankID-koder og kortnummer.").replace("{0}", &esc(b.name)),
                    format!("<a class=button id=o href=\"https://{0}/\">{1}</a> ", b.official[0], l.t("Gå til den ekte siden, {0}").replace("{0}", b.official[0])),
                ),
                None => (l.t("Adressen står på en liste over kjente svindelsider, falske butikker og sider med skadelig programvare.").into(), String::new()),
            };
            page(
                l,
                "Mulig svindel",
                "warning",
                theme,
                &format!(
                    "<h1>{}</h1><p class=url>{}</p><p>{text}</p><p>{}</p>\
                     <p class=acts>{official}<button id=b{}>{}</button> <button id=p class=plain>{}</button></p>",
                    l.t("Dette kan være svindel"),
                    esc(h),
                    l.t("Ikke skriv inn passord, koder eller kortnummer her."),
                    if official.is_empty() { "" } else { " class=plain" },
                    l.t("Gå tilbake"),
                    l.t("Jeg er sikker, åpne siden")
                ),
                "b.onclick=()=>history.length>1?history.back():send({t:'home'});p.onclick=()=>send({t:'proceed'})",
            )
        }
        "blocked" => {
            let target = decode(query);
            page(
                l,
                "Siden er blokkert",
                "",
                theme,
                &format!(
                    "<h1>{}</h1><p>{}</p><p class=url>{}</p><button id=b>{}</button> <button id=p class=plain>{}</button>",
                    l.t("Siden er blokkert"),
                    l.t("<b>{0}</b> står på en av filterlistene, vanligvis fordi den sporer deg, viser annonser eller er skadelig.").replace("{0}", &esc(host(&target))),
                    esc(&target),
                    l.t("Gå tilbake"),
                    l.t("Åpne likevel")
                ),
                "b.onclick=()=>history.length>1?history.back():send({t:'home'});p.onclick=()=>send({t:'proceed'})",
            )
        }
        "downloads" => page(l, "Nedlastinger", "", theme, &l.html("<h1>Nedlastinger</h1><div id=d class=downloads></div>"), include_str!("downloads.js")),
        "error" => {
            let (code, target) = query.split_once('&').unwrap_or((query, ""));
            let target = decode(target);
            let code = decode(code);
            let h = esc(host(&target));
            let (title, text) = match code.as_str() {
                "ERR_NAME_NOT_RESOLVED" | "ERR_NAME_RESOLUTION_FAILED" => ("Fant ikke nettstedet", "Det finnes ikke noe nettsted på <b>{0}</b>. Sjekk at adressen er riktig skrevet."),
                "ERR_INTERNET_DISCONNECTED" | "ERR_NETWORK_CHANGED" | "ERR_ADDRESS_UNREACHABLE" => ("Ingen nettforbindelse", "Sjekk nettverket eller det trådløse nettet, og prøv igjen."),
                c if c.starts_with("ERR_CERT") || c.starts_with("ERR_SSL") => ("Forbindelsen er ikke trygg", "Nattugle kunne ikke bekrefte at dette virkelig er <b>{0}</b>. Noen kan prøve å lese det du sender, eller nettstedet er satt opp feil. Siden er derfor ikke åpnet."),
                "ERR_CONNECTION_TIMED_OUT" | "ERR_TIMED_OUT" => ("Nettstedet svarer ikke", "<b>{0}</b> brukte for lang tid på å svare. Prøv igjen om litt."),
                _ => ("Siden kunne ikke åpnes", "Noe gikk galt da Nattugle hentet siden fra <b>{0}</b>."),
            };
            let text = l.t(text).replace("{0}", &h);
            page(l, title, "", theme, &format!("<h1>{}</h1><p>{text}</p><p class=url>{}</p><p class=dim>{}</p><button id=r>{}</button>", l.t(title), esc(&target), esc(&code), l.t("Prøv igjen")), "r.onclick=()=>send({t:'retry'})")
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
        s.settings.start_text = "</script><script>1".into();
        s.settings.start_link_list = vec![crate::store::Link { url: "https://x.no/\"><script>1</script>".into(), title: "<img onerror=1>".into() }];
        s.settings.rooms[0].name = "</script><script>1".into();
        for u in [format!("{ORIGIN}welcome"), format!("{ORIGIN}rooms"), format!("{ORIGIN}bookmarks"), START.to_string(), SETTINGS.to_string(), warning_url("https://x.no/\"><script>1</script>"), HISTORY.to_string(), blocked_url("https://x.no/\"><script>1</script>"), error_url("ERR_<script>1", "https://x.no/\"><script>1</script>")] {
            let h = render(&u, &s, "").unwrap();
            assert!(!h.contains("<script>1") && !h.contains("<img"), "{u}");
        }
        // tests/ui.mjs åpner de ferdige sidene i en ekte nettleser.
        if let Ok(dir) = std::env::var("NATTUGLE_PAGES") {
            let st = Store::open("", "", "");
            let css = crate::theme::theme(false, None, None).css();
            for (name, u) in [("start", START.to_string()), ("settings", SETTINGS.to_string()), ("warning", warning_url("https://vipps-betaling.com/x")), ("listed", warning_url("https://falsk.example/")), ("error", error_url("ERR_NAME_NOT_RESOLVED", "https://finnesikke.no/")), ("downloads", DOWNLOADS.to_string()), ("welcome", format!("{ORIGIN}welcome")), ("rooms", format!("{ORIGIN}rooms")), ("bookmarks", format!("{ORIGIN}bookmarks")), ("passwords", format!("{ORIGIN}passwords")), ("extensions", format!("{ORIGIN}extensions")), ("traffic", format!("{ORIGIN}traffic"))] {
                std::fs::write(format!("{dir}/{name}.html"), render(&u, &st, &css).unwrap()).unwrap();
            }
        }
        assert_eq!(thousands(1234567), "1\u{a0}234\u{a0}567");
    }
}
