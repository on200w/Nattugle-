//! Filtermotoren: laster lister, avgjør hva som blokkeres og lager koden som skjuler annonser på sidene.
use adblock::{
    lists::{FilterSet, ParseOptions},
    request::Request,
    resources::{InMemoryResourceStorage, PermissionMask, Resource},
    Engine,
};
use std::{collections::{BTreeSet, HashSet}, fs, io::Read, path::Path};

pub struct List {
    pub file: &'static str,
    /// Navn på innstillingssiden. Tomt = hører til grunnpakken og kan ikke slås av alene.
    pub name: &'static str,
    pub url: &'static str,
    /// Bare uBlock Origins egne lister får bruke de kraftigste skriptene.
    pub trusted: bool,
    /// Bare vertsnavn til svindelvernet, ikke vanlige filterregler.
    pub scam: bool,
    bundled: &'static [u8],
}

/// Hva som skal legges inn på en side i tillegg til filtrene.
#[derive(Clone, Copy, Default)]
pub struct Extras {
    pub gpc: bool,
    pub reject_cookies: bool,
    /// 0 av, 1 vanlig, 2 strengt
    pub fingerprint: u8,
    pub sponsor: bool,
    pub seed: u32,
}

macro_rules! list {
    (scam $file:literal, $url:literal) => {
        List { file: $file, name: "", url: $url, trusted: false, scam: true, bundled: include_bytes!(concat!("../assets/lists/", $file, ".gz")) }
    };
    ($file:literal, $name:literal, $url:literal, $trusted:literal) => {
        List { file: $file, name: $name, url: $url, trusted: $trusted, scam: false, bundled: include_bytes!(concat!("../assets/lists/", $file, ".gz")) }
    };
}

pub static LISTS: &[List] = &[
    list!("filters.txt", "", "https://ublockorigin.github.io/uAssets/filters/filters.min.txt", true),
    list!("privacy.txt", "", "https://ublockorigin.github.io/uAssets/filters/privacy.min.txt", true),
    list!("badware.txt", "Skadelige nettsteder", "https://ublockorigin.github.io/uAssets/filters/badware.min.txt", true),
    list!("quick-fixes.txt", "", "https://ublockorigin.github.io/uAssets/filters/quick-fixes.min.txt", true),
    list!("unbreak.txt", "", "https://ublockorigin.github.io/uAssets/filters/unbreak.min.txt", true),
    list!("removeparam.txt", "", "https://ublockorigin.github.io/uAssets/filters/privacy-removeparam.txt", true),
    list!("easylist.txt", "Annonser (EasyList)", "https://ublockorigin.github.io/uAssets/thirdparties/easylist.txt", false),
    list!("easyprivacy.txt", "Sporing (EasyPrivacy)", "https://ublockorigin.github.io/uAssets/thirdparties/easyprivacy.txt", false),
    list!("cookies.txt", "Informasjonskapselvarsler", "https://ublockorigin.github.io/uAssets/thirdparties/easylist-cookies.txt", false),
    list!("norwegian.txt", "Norske nettsteder", "https://raw.githubusercontent.com/DandelionSprout/adfilt/master/NorwegianList.txt", false),
    list!(scam "scam-fake.txt", "https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/fake.txt"),
    list!(scam "scam-threats.txt", "https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/tif.mini.txt"),
];

const TRUSTED: PermissionMask = PermissionMask::from_bits(1);

pub fn bundled_text(l: &List) -> String {
    let mut s = String::new();
    let _ = flate2::read::GzDecoder::new(l.bundled).read_to_string(&mut s);
    s
}

/// En nedlastet liste brukes bare hvis den ser ut som en filterliste og ikke er mistenkelig kort.
pub fn looks_valid(text: &str, bundled_len: usize) -> bool {
    let head = text.trim_start_matches('\u{feff}').trim_start();
    (head.starts_with('!') || head.starts_with('[')) && text.len() > bundled_len / 3
}

/// Bygger motoren fra listene og skriver den ferdig serialisert. Kjøres i en egen, kortlevd prosess
/// slik at minnet byggingen trenger, aldri blir liggende i nettleseren.
pub fn build(list_dir: &Path, out: &Path, scam_out: &Path, off: &BTreeSet<String>, mine: &str) -> std::io::Result<()> {
    let mut set = FilterSet::new(false);
    let mut scam = vec![];
    for l in LISTS.iter().filter(|l| l.name.is_empty() || !off.contains(l.file)) {
        let bundled = bundled_text(l);
        let text = fs::read(list_dir.join(l.file))
            .ok()
            .map(|b| String::from_utf8_lossy(&b).into_owned())
            .filter(|t| looks_valid(t, bundled.len()))
            .unwrap_or(bundled);
        if l.scam {
            scam.push(text);
            continue;
        }
        let permissions = if l.trusted { TRUSTED } else { PermissionMask::default() };
        set.add_filter_list(text, ParseOptions { permissions, ..Default::default() });
    }
    crate::scam::build(&scam, scam_out)?;
    drop(scam);
    set.add_filter_list(mine.to_string(), ParseOptions::default());
    let data = Engine::new_with_filter_set(set).serialize();
    let tmp = out.with_extension("tmp");
    fs::write(&tmp, data)?;
    fs::rename(tmp, out)
}

pub struct Blocker {
    engine: Engine,
}

pub enum Verdict {
    Allow,
    Block,
    /// Ufarlig erstatning: MIME-type og innhold.
    Replace(String, Vec<u8>),
}

impl Blocker {
    pub fn load(path: &Path) -> Option<Blocker> {
        let mut engine = Engine::default();
        engine.deserialize(&fs::read(path).ok()?).ok()?;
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
        r.redirect.as_deref().and_then(parse_data_url).map(|(m, b)| Verdict::Replace(m, b)).unwrap_or(Verdict::Block)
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
        if x.sponsor && (host == "youtube.com" || host.ends_with(".youtube.com")) {
            last += include_str!("sponsor.js");
        }
        format!(
            "(()=>{{if(location.hostname!=={host})return;\n{first}{core}\n({{css:{css},proc:{proc},generic:{generic},gpc:{gpc}}});\n(()=>{{{script}\n}})();\n{last}\n}})();",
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

fn parse_data_url(u: &str) -> Option<(String, Vec<u8>)> {
    use base64::Engine as _;
    let (mime, data) = u.strip_prefix("data:")?.split_once(";base64,")?;
    Some((mime.to_string(), base64::engine::general_purpose::STANDARD.decode(data).ok()?))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn blocker() -> Blocker {
        // Hver test bygger i sin egen fil, siden testene kjører samtidig.
        let id = format!("{:?}", std::thread::current().id()).replace(['(', ')'], "");
        let d = std::env::temp_dir().join(format!("nattugle-{}-{id}", std::process::id()));
        fs::create_dir_all(&d).unwrap();
        build(&d, &d.join("e.dat"), &d.join("s.dat"), &BTreeSet::new(), "||min-regel.test^\nskjul.test##.boks").unwrap();
        eprintln!("engine.dat: {} kB", fs::metadata(d.join("e.dat")).unwrap().len() / 1024);
        assert!(crate::scam::ScamList::load(&d.join("s.dat")).unwrap().contains("example.com") == false);
        eprintln!("s.dat: {} kB", fs::metadata(d.join("s.dat")).unwrap().len() / 1024);
        let b = Blocker::load(&d.join("e.dat")).unwrap();
        fs::remove_dir_all(d).unwrap();
        b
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
        if let Ok(p) = std::env::var("DUMP") { fs::write(p, yt).unwrap(); }
    }
}
