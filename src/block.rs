//! Filtermotoren: laster lister, avgjør hva som blokkeres og lager koden som skjuler annonser på sidene.
use adblock::{
    lists::{FilterSet, ParseOptions},
    request::Request,
    resources::{InMemoryResourceStorage, PermissionMask, Resource},
    Engine,
};
use std::collections::{BTreeSet, HashSet};

pub struct List {
    pub file: &'static str,
    /// Navn på innstillingssiden. Tomt = hører til grunnpakken og kan ikke slås av alene.
    pub name: &'static str,
    /// Hva listen gjør, vist under navnet i innstillingene.
    pub about: &'static str,
    pub url: &'static str,
    /// Bare uBlock Origins egne lister får bruke de kraftigste skriptene.
    pub trusted: bool,
    /// Bare vertsnavn til svindelvernet, ikke vanlige filterregler.
    pub scam: bool,
}

/// Hva som skal legges inn på en side i tillegg til filtrene.
#[derive(Clone, Copy, Default)]
pub struct Extras {
    pub gpc: bool,
    pub reject_cookies: bool,
    /// 0 av, 1 vanlig, 2 strengt
    pub fingerprint: u8,
    pub seed: u32,
}

macro_rules! list {
    (scam $file:literal, $url:literal) => {
        List { file: $file, name: "", about: "", url: $url, trusted: false, scam: true }
    };
    ($file:literal, $name:literal, $about:literal, $url:literal, $trusted:literal) => {
        List { file: $file, name: $name, about: $about, url: $url, trusted: $trusted, scam: false }
    };
}

pub static LISTS: &[List] = &[
    list!("filters.txt", "", "", "https://ublockorigin.github.io/uAssets/filters/filters.min.txt", true),
    list!("privacy.txt", "", "", "https://ublockorigin.github.io/uAssets/filters/privacy.min.txt", true),
    list!("badware.txt", "Skadelige nettsteder", "Stopper sider og filer som er kjent for svindel og skadelig programvare.", "https://ublockorigin.github.io/uAssets/filters/badware.min.txt", true),
    list!("quick-fixes.txt", "", "", "https://ublockorigin.github.io/uAssets/filters/quick-fixes.min.txt", true),
    list!("unbreak.txt", "", "", "https://ublockorigin.github.io/uAssets/filters/unbreak.min.txt", true),
    list!("removeparam.txt", "", "", "https://ublockorigin.github.io/uAssets/filters/privacy-removeparam.txt", true),
    list!("easylist.txt", "Annonser (EasyList)", "Fjerner reklame på de fleste nettsider i verden.", "https://ublockorigin.github.io/uAssets/thirdparties/easylist.txt", false),
    list!("easyprivacy.txt", "Sporing (EasyPrivacy)", "Stopper usynlig måling som følger deg fra side til side.", "https://ublockorigin.github.io/uAssets/thirdparties/easyprivacy.txt", false),
    list!("cookies.txt", "Bokser om informasjonskapsler", "Skjuler boksene som spør om du godtar informasjonskapsler.", "https://ublockorigin.github.io/uAssets/thirdparties/easylist-cookies.txt", false),
    list!("norwegian.txt", "Annonser på norske nettsider", "Fjerner reklame og sporing på norske sider, som de andre listene ofte overser. Sidene åpnes som før.", "https://raw.githubusercontent.com/DandelionSprout/adfilt/master/NorwegianList.txt", false),
    list!(scam "scam-fake.txt", "https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/fake.txt"),
    list!(scam "scam-threats.txt", "https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/tif.mini.txt"),
];

/// Byttes ut med et tilfeldig navn i app/preload.js. Der henter skriptet forbindelsen til nettleseren,
/// og sletter den før siden får kjøre noe selv.
pub const KEY: &str = "\"__NATTUGLE_PORT__\"";

const TRUSTED: PermissionMask = PermissionMask::from_bits(1);

/// Bygger filtermotoren ferdig serialisert. Kjøres i en egen, kortlevd prosess
/// slik at minnet byggingen trenger, aldri blir liggende i nettleseren.
pub struct Builder {
    set: FilterSet,
    scam: Vec<String>,
}

impl Builder {
    pub fn new() -> Builder {
        Builder { set: FilterSet::new(false), scam: vec![] }
    }

    pub fn wants(l: &List, off: &BTreeSet<String>) -> bool {
        l.name.is_empty() || !off.contains(l.file)
    }

    pub fn add(&mut self, l: &List, text: String) {
        if l.scam {
            return self.scam.push(text);
        }
        let permissions = if l.trusted { TRUSTED } else { PermissionMask::default() };
        self.set.add_filter_list(text, ParseOptions { permissions, ..Default::default() });
    }

    /// Gir filtermotoren og svindellisten.
    pub fn finish(mut self, mine: &str) -> (Vec<u8>, Vec<u8>) {
        let scam = crate::scam::build(&self.scam);
        self.set.add_filter_list(mine.to_string(), ParseOptions::default());
        (Engine::new_with_filter_set(self.set).serialize(), scam)
    }
}

/// Regelen i `text` som stopper hver forespørsel, gitt som adresse, side, type og metode. Bare til listen over
/// det som er blokkert: motoren bygges med reglene som tekst, og det koster for mye minne til daglig bruk.
pub fn explain(text: &str, requests: &[[&str; 4]]) -> Vec<Option<String>> {
    let mut set = FilterSet::new(true);
    set.add_filter_list(text.to_string(), ParseOptions { permissions: TRUSTED, ..Default::default() });
    let engine = Engine::new_with_filter_set(set);
    requests
        .iter()
        .map(|[url, source, kind, method]| {
            let req = Request::new(url, source, kind, method).ok()?;
            engine.check_network_request(&req).filter?.raw_line
        })
        .collect()
}

pub struct Blocker {
    engine: Engine,
}

pub enum Verdict {
    Allow,
    Block,
    /// Ufarlig erstatning som data-adresse.
    Replace(String),
}

/// Bare avslaget, for sider der ingenting annet skal endres.
pub fn consent_script(host: &str) -> String {
    format!("(()=>{{delete window[{KEY}];if(location.hostname!=={})return;\n{}\n}})();", serde_json::Value::from(host), include_str!("consent.js"))
}

impl Blocker {
    pub fn load(data: &[u8]) -> Option<Blocker> {
        let mut engine = Engine::default();
        engine.deserialize(data).ok()?;
        let res: Vec<Resource> = serde_json::from_slice(include_bytes!("../assets/resources.json")).ok()?;
        engine.use_resource_storage(InMemoryResourceStorage::from_resources(res));
        Some(Blocker { engine })
    }

    pub fn check(&self, url: &str, source: &str, kind: &str, method: &str) -> Verdict {
        let Ok(req) = Request::new(url, source, kind, method) else { return Verdict::Allow };
        let r = self.engine.check_network_request(&req);
        if !r.should_block() {
            return Verdict::Allow;
        }
        r.redirect.filter(|u| u.starts_with("data:")).map(Verdict::Replace).unwrap_or(Verdict::Block)
    }

    /// Adressen uten sporingsparametere, hvis noe ble fjernet.
    pub fn clean_url(&self, url: &str, source: &str) -> Option<String> {
        let req = Request::new(url, source, "document", "GET").ok()?;
        self.engine.check_network_request(&req).rewritten_url.filter(|u| u != url)
    }

    /// Skript som legges inn før siden rekker å kjøre noe selv.
    pub fn page_script(&self, url: &str, host: &str, x: Extras) -> String {
        let r = self.engine.url_cosmetic_resources(url);
        let mut css = String::new();
        for s in &r.hide_selectors {
            css.push_str(s);
            css.push_str("{display:none!important}\n");
        }
        let proc: Vec<serde_json::Value> =
            r.procedural_actions.iter().filter_map(|p| serde_json::from_str(p).ok()).collect();
        let js = |v: serde_json::Value| v.to_string();
        let mut first = String::new();
        if x.fingerprint > 0 {
            // Eget frø per nettsted, så to nettsteder ikke kan sammenligne hva de ser.
            let seed = host.bytes().fold(x.seed, |h, b| (h ^ b as u32).wrapping_mul(0x01000193));
            first = format!("{}({},{seed});\n", include_str!("fingerprint.js").trim_end(), x.fingerprint > 1);
        }
        let mut last = String::new();
        if x.reject_cookies {
            last += include_str!("consent.js");
        }
        // Skriptene fra uBlock Origin venter `scriptletGlobals`. Uten den stopper det første av dem på hver side.
        format!(
            "(()=>{{const port=window[{key}];delete window[{key}];if(location.hostname!=={host})return;\n{first}{core}\n({{css:{css},proc:{proc},generic:{generic},gpc:{gpc}}},port);\n(()=>{{const scriptletGlobals={{}};\n{script}\n}})();\n{last}\n}})();",
            key = KEY,
            host = js(host.into()),
            core = include_str!("inject.js").trim_end().trim_end_matches(';'),
            css = js(css.into()),
            proc = js(proc.into()),
            generic = !r.generichide,
            gpc = x.gpc,
            script = r.injected_script,
        )
    }

    /// Skjuleregler for klasser og id-er som faktisk finnes på siden.
    pub fn generic_css(&self, url: &str, classes: &[String], ids: &[String]) -> String {
        let exceptions: HashSet<String> = self.engine.url_cosmetic_resources(url).exceptions;
        self.engine
            .hidden_class_id_selectors(classes, ids, &exceptions)
            .iter()
            .map(|s| format!("{s}{{display:none!important}}\n"))
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    pub fn bundled(l: &List) -> String {
        let mut s = String::new();
        let data = std::fs::read(format!("assets/lists/{}.gz", l.file)).unwrap();
        std::io::Read::read_to_string(&mut flate2::read::GzDecoder::new(&data[..]), &mut s).unwrap();
        s
    }

    fn blocker() -> Blocker {
        let mut b = Builder::new();
        for l in LISTS {
            let t = bundled(l);
            assert!(t.trim_start_matches('\u{feff}').starts_with(['!', '[', '#']), "{}", l.file);
            b.add(l, t);
        }
        let (engine, scam) = b.finish("||min-regel.test^\nskjul.test##.boks");
        eprintln!("filtre: {} kB, svindel: {} kB", engine.len() / 1024, scam.len() / 1024);
        assert!(!crate::scam::ScamList::load(&scam).contains("example.com"));
        Blocker::load(&engine).unwrap()
    }

    #[test]
    fn network() {
        let b = blocker();
        let blocked = |u: &str, k: &str| !matches!(b.check(u, "https://www.vg.no/", k, "GET"), Verdict::Allow);
        assert!(blocked("https://securepubads.g.doubleclick.net/tag/js/gpt.js", "script"));
        assert!(blocked("https://www.google-analytics.com/analytics.js", "script"));
        assert!(blocked("https://connect.facebook.net/en_US/fbevents.js", "script"));
        assert!(blocked("https://static.hotjar.com/c/hotjar-1.js", "script"));
        assert!(blocked("https://min-regel.test/x.js", "script"), "egne regler");
        assert!(b.page_script("https://skjul.test/", "skjul.test", Extras::default()).contains(".boks{display:none!important}"));
        assert!(!blocked("https://www.vg.no/app.js", "script"));
        assert!(!blocked("https://cdn.jsdelivr.net/npm/vue", "script"));
        for u in ["https://www.nrk.no/", "https://github.com/", "https://www.dnb.no/", "https://duckduckgo.com/?q=a", "https://www.google.com/"] {
            assert!(matches!(b.check(u, u, "document", "GET"), Verdict::Allow), "{u}");
        }
        assert!(matches!(
            b.check("https://www.googletagservices.com/tag/js/gpt.js", "https://example.com/", "script", "GET"),
            Verdict::Replace(..)
        ));
    }

    #[test]
    fn explains() {
        let r = [["https://min-regel.test/x.js", "https://a.no/", "script", "GET"], ["https://a.no/app.js", "https://a.no/", "script", "GET"]];
        assert_eq!(explain("||min-regel.test^$script", &r), vec![Some("||min-regel.test^$script".to_string()), None]);
    }

    #[test]
    fn params() {
        let b = blocker();
        for p in ["utm_source=x", "fbclid=abc", "gclid=abc"] {
            assert_eq!(b.clean_url(&format!("https://example.com/a?id=1&{p}"), "").as_deref(), Some("https://example.com/a?id=1"), "{p}");
        }
        assert_eq!(b.clean_url("https://example.com/a?id=1", ""), None);
    }

    #[test]
    fn cosmetic() {
        let b = blocker();
        let yt = b.page_script("https://www.youtube.com/watch?v=x", "www.youtube.com", Extras::default());
        eprintln!("youtube-skript: {} kB", yt.len() / 1024);
        assert!(yt.contains("adPlacements"));
        assert!(!b.generic_css("https://example.com/", &["a-dserver".into(), "above-header-advert".into()], &[]).is_empty());
        assert!(b.generic_css("https://example.com/", &["content".into()], &[]).is_empty());
    }
}
