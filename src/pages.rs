//! Nettleserens egne sider. De serveres direkte fra programmet og går aldri ut på nettet.
use crate::{
    block, keys,
    store::{decode, encode, host, site, Page, Store, BUTTONS, SEARCH},
};

pub const ORIGIN: &str = "https://nattugle.localhost/";
pub const START: &str = "https://nattugle.localhost/start";
pub const SETTINGS: &str = "https://nattugle.localhost/settings";
pub const BACKGROUND: &str = "https://nattugle.localhost/background";
pub const HISTORY: &str = "https://nattugle.localhost/history";

pub fn is_internal(url: &str) -> bool {
    url.starts_with(ORIGIN)
}

pub fn blocked_url(url: &str) -> String {
    format!("{ORIGIN}blocked?{}", encode(url))
}

fn esc(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;").replace('\'', "&#39;")
}

const CSS: &str = include_str!("pages.css");

fn page(title: &str, class: &str, theme: &str, body: &str, js: &str) -> String {
    format!(
        "<!doctype html><html lang=nb class=\"{class}\" style=\"{theme}\"><meta charset=utf-8><title>{title}</title><style>{CSS}</style>\
         <main>{body}</main><script>const send=m=>chrome.webview.postMessage(m);\
         chrome.webview.addEventListener('message',e=>{{if(e.data.t=='theme')document.documentElement.style.cssText=e.data.css}});{js}</script></html>"
    )
}

/// Innstillingene slik siden trenger dem. `<` skrives om så innholdet ikke kan lukke script-elementet.
fn settings_data(st: &Store) -> String {
    serde_json::json!({
        "settings": st.settings,
        "search": SEARCH.iter().map(|s| s.0).collect::<Vec<_>>(),
        "buttons": BUTTONS,
        "lists": block::LISTS.iter().filter(|l| !l.name.is_empty()).map(|l| (l.file, l.name)).collect::<Vec<_>>(),
        "actions": keys::ACTIONS,
    })
    .to_string()
    .replace('<', "\\u003c")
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
            if set.start_clock {
                body += "<p class=clock id=clock></p>";
            }
            body += &format!("<form id=f><input id=q autocomplete=off aria-label=Søk placeholder=\"Søk med {} eller skriv en adresse\"></form>", esc(set.search_engine().0));
            if set.start_count {
                body += &format!("<p class=count><strong>{}</strong> annonser og sporere blokkert til nå</p>", thousands(set.total_blocked));
            }
            if set.start_marks {
                let tiles: String = st
                    .bookmarks
                    .iter()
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
                if set.start_image { "start image" } else { "start" },
                theme,
                &body,
                "f.onsubmit=e=>{e.preventDefault();if(q.value.trim())send({t:'go',q:q.value})};\
                 const c=document.getElementById('clock');if(c){const u=()=>{const d=new Date;c.textContent=d.toLocaleTimeString('nb',{hour:'2-digit',minute:'2-digit'});setTimeout(u,60000-d%60000)};u()}",
            )
        }
        "settings" => page("Innstillinger", "settings", theme, include_str!("settings.html"), &format!("const DATA={};{}", settings_data(st), include_str!("settings.js"))),
        "history" => {
            let rows: String = st.history.iter().rev().take(1000).map(row).collect();
            let body = if rows.is_empty() { "<p class=dim>Ingen historikk.</p>".into() } else { format!("<button id=c>Slett historikken</button><nav class=list>{rows}</nav>") };
            page("Historikk", "", theme, &format!("<h1>Historikk</h1>{body}"), "const c=document.getElementById('c');if(c)c.onclick=()=>send({t:'clear-history'})")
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
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn escapes_everything_from_outside() {
        let mut s = Store::open(std::env::temp_dir().join(format!("nattugle-pages-{}", std::process::id())));
        s.visit("https://x.no/\"><script>1</script>", "<img onerror=1>", 0);
        s.toggle_bookmark("https://x.no/\"><script>1</script>", "<img onerror=1>");
        s.settings.my_filters = "</script><script>1".into();
        for u in [START.to_string(), SETTINGS.to_string(), HISTORY.to_string(), blocked_url("https://x.no/\"><script>1</script>")] {
            let h = render(&u, &s, "").unwrap();
            assert!(!h.contains("<script>1") && !h.contains("<img"), "{u}");
        }
        assert_eq!(thousands(1234567), "1\u{a0}234\u{a0}567");
        let _ = std::fs::remove_dir_all(&s.dir);
    }
}
