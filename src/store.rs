//! Innstillinger, bokmerker, historikk og økt. Alt ligger lokalt i JSON-filer.
use serde::{Deserialize, Serialize};
use std::{collections::{BTreeMap, BTreeSet}, fs, path::PathBuf};

#[derive(Serialize, Deserialize, Clone)]
#[serde(default)]
pub struct Settings {
    // Utseende
    /// "auto", "light" eller "dark"
    pub mode: String,
    /// Grunnfarge og uthevingsfarge som #rrggbb. Tom = standard.
    pub base: String,
    pub accent: String,
    /// 0 kompakt, 1 normal, 2 romslig
    pub density: u8,
    pub side_tabs: bool,
    pub side_width: i32,
    pub tab_width: i32,
    /// "never", "start" eller "always"
    pub marks_bar: String,
    pub full_url: bool,
    /// Knappene i verktøylinjen, i rekkefølge.
    pub toolbar: Vec<String>,

    // Startsiden
    /// Egen startside. Tom = Nattugles egen.
    pub home: String,
    pub newtab_home: bool,
    pub restore: bool,
    pub start_clock: bool,
    pub start_count: bool,
    pub start_marks: bool,
    pub start_image: bool,

    // Søk
    pub search: usize,
    pub search_custom: String,
    pub suggest: bool,

    // Blokkering og personvern
    /// Filterlister som er slått av.
    pub lists_off: BTreeSet<String>,
    pub my_filters: String,
    /// Nettsteder der blokkeringen er slått av.
    pub allow: BTreeSet<String>,
    pub block_popups: bool,
    pub clean_links: bool,
    pub https_first: bool,
    pub gpc: bool,
    pub strict: bool,
    pub smartscreen: bool,
    pub save_passwords: bool,
    pub clear_on_exit: bool,
    pub scam_guard: bool,
    pub check_downloads: bool,
    pub reject_cookies: bool,
    /// Slett det et nettsted har lagret når den siste fanen med det lukkes.
    pub forget_sites: bool,
    /// Nettsteder som får huske brukeren.
    pub keep: BTreeSet<String>,
    pub notifications: bool,
    /// Vern mot gjenkjenning: 0 av, 1 vanlig, 2 strengt
    pub fingerprint: u8,
    pub fingerprint_off: BTreeSet<String>,
    pub sponsorblock: bool,

    // Minne
    /// Minutter før en ubrukt fane lukkes ned og frigjør minnet. 0 = aldri.
    pub sleep_minutes: u32,

    pub keys: BTreeMap<String, String>,

    // Ikke innstillinger, men tilstand
    /// Nettsteder brukeren har skrevet passord på, og dem som ikke skal huskes.
    pub logins: BTreeSet<String>,
    pub not_keep: BTreeSet<String>,
    pub total_blocked: u64,
    /// venstre, topp, høyre, bunn, maksimert
    pub window: Option<(i32, i32, i32, i32, bool)>,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            mode: "auto".into(),
            base: String::new(),
            accent: String::new(),
            density: 1,
            side_tabs: false,
            side_width: 220,
            tab_width: 220,
            marks_bar: "start".into(),
            full_url: false,
            toolbar: ["back", "forward", "reload", "field", "shield", "downloads", "menu"].map(String::from).to_vec(),
            home: String::new(),
            newtab_home: false,
            restore: true,
            start_clock: true,
            start_count: true,
            start_marks: true,
            start_image: false,
            search: 0,
            search_custom: String::new(),
            suggest: true,
            lists_off: BTreeSet::new(),
            my_filters: String::new(),
            allow: BTreeSet::new(),
            block_popups: true,
            clean_links: true,
            https_first: true,
            gpc: true,
            strict: true,
            smartscreen: true,
            save_passwords: true,
            clear_on_exit: false,
            scam_guard: true,
            check_downloads: true,
            reject_cookies: true,
            forget_sites: true,
            keep: BTreeSet::new(),
            notifications: false,
            fingerprint: 1,
            fingerprint_off: BTreeSet::new(),
            sponsorblock: false,
            sleep_minutes: 15,
            keys: BTreeMap::new(),
            logins: BTreeSet::new(),
            not_keep: BTreeSet::new(),
            total_blocked: 0,
            window: None,
        }
    }
}

/// Alt som kan stå i verktøylinjen. Adressefeltet og menyen kan flyttes, men ikke fjernes.
pub const BUTTONS: &[(&str, &str)] = &[
    ("back", "Tilbake"),
    ("forward", "Frem"),
    ("reload", "Last på nytt"),
    ("home", "Startside"),
    ("field", "Adressefelt"),
    ("shield", "Skjold"),
    ("hide", "Skjul element"),
    ("marks", "Bokmerker"),
    ("history", "Historikk"),
    ("downloads", "Nedlastinger"),
    ("newtab", "Ny fane"),
    ("settings", "Innstillinger"),
    ("menu", "Meny"),
];

impl Settings {
    /// Setter én verdi fra innstillingssiden. Returnerer false hvis nøkkelen eller verdien ikke er gyldig.
    pub fn set(&mut self, key: &str, value: serde_json::Value) -> bool {
        if ["total_blocked", "window", "logins", "not_keep"].contains(&key) {
            return false;
        }
        let Ok(mut all) = serde_json::to_value(&*self) else { return false };
        match all.get_mut(key) {
            Some(v) => *v = value,
            None => return false,
        }
        let Ok(mut new) = serde_json::from_value::<Settings>(all) else { return false };
        let color = |c: &str| c.is_empty() || parse_color(c).is_some();
        if !color(&new.base) || !color(&new.accent) || !new.keys.iter().all(|(id, k)| crate::keys::ACTIONS.iter().any(|a| a.0 == id) && (k.is_empty() || crate::keys::valid(k))) {
            return false;
        }
        new.tidy();
        *self = new;
        true
    }

    /// Retter opp verdier som ikke gir mening, for eksempel etter at noen har redigert filen for hånd.
    pub fn tidy(&mut self) {
        let mut seen = BTreeSet::new();
        self.toolbar.retain(|b| BUTTONS.iter().any(|x| x.0 == b) && seen.insert(b.clone()));
        for must in ["field", "menu"] {
            if !seen.contains(must) {
                self.toolbar.push(must.into());
            }
        }
        self.density = self.density.min(2);
        self.fingerprint = self.fingerprint.min(2);
        // Informasjonskapsler gjelder hele domenet, så listene gjør det også.
        self.keep = self.keep.iter().map(|h| crate::scam::root(h).to_string()).collect();
        self.not_keep = self.not_keep.difference(&self.keep).cloned().collect();
        self.side_width = self.side_width.clamp(56, 400);
        self.tab_width = self.tab_width.clamp(90, 360);
        self.search = self.search.min(SEARCH.len());
        if self.search == SEARCH.len() && !self.search_custom.starts_with("https://") {
            self.search = 0;
        }
    }

    pub fn search_engine(&self) -> (&str, &str) {
        SEARCH.get(self.search).copied().unwrap_or(("egen søkemotor", &self.search_custom))
    }
}

pub fn parse_color(c: &str) -> Option<u32> {
    let h = c.strip_prefix('#')?;
    (h.len() == 6 && h.bytes().all(|b| b.is_ascii_hexdigit())).then(|| u32::from_str_radix(h, 16).ok())?
}

pub const SEARCH: &[(&str, &str)] = &[
    ("DuckDuckGo", "https://duckduckgo.com/?q="),
    ("Startpage", "https://www.startpage.com/do/search?q="),
    ("Brave Search", "https://search.brave.com/search?q="),
    ("Google", "https://www.google.com/search?q="),
];

#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
pub struct Page {
    pub url: String,
    pub title: String,
    #[serde(default)]
    pub time: u64,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub pinned: bool,
}

#[derive(Serialize, Deserialize, Default)]
pub struct Session {
    pub tabs: Vec<Page>,
    pub active: usize,
    /// Nettsteder som er lukket, men ikke ryddet ennå.
    #[serde(default)]
    pub leftover: Vec<String>,
}

pub struct Store {
    pub dir: PathBuf,
    pub settings: Settings,
    pub bookmarks: Vec<Page>,
    pub history: Vec<Page>,
    dirty: bool,
}

const MAX_HISTORY: usize = 3000;

fn read<T: for<'a> Deserialize<'a> + Default>(p: PathBuf) -> T {
    fs::read(p).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

/// Flytter dataene fra et tidligere navn. Er mappen i bruk, kopieres det som lar seg kopiere.
pub fn migrate(old: &std::path::Path, new: &std::path::Path) {
    if new.join("settings.json").exists() || new.join("session.json").exists() || !old.exists() {
        return;
    }
    let _ = fs::remove_dir(new); // bare hvis den er tom
    if fs::rename(old, new).is_err() {
        let _ = fs::create_dir_all(new);
        for f in ["settings.json", "bookmarks.json", "history.json", "session.json"] {
            let _ = fs::copy(old.join(f), new.join(f));
        }
    }
    let session = new.join("session.json");
    if let Ok(s) = fs::read_to_string(&session) {
        let _ = fs::write(session, s.replace("https://vern.localhost/", crate::pages::ORIGIN));
    }
}

impl Store {
    pub fn open(dir: PathBuf) -> Store {
        let _ = fs::create_dir_all(&dir);
        let mut settings: Settings = read(dir.join("settings.json"));
        settings.tidy();
        Store {
            settings,
            bookmarks: read(dir.join("bookmarks.json")),
            history: read(dir.join("history.json")),
            dir,
            dirty: false,
        }
    }

    fn write<T: Serialize>(&self, name: &str, v: &T) {
        // Skriv ved siden av og bytt navn, så en krasj aldri gir en halv fil.
        let tmp = self.dir.join(format!("{name}.tmp"));
        if let Ok(b) = serde_json::to_vec(v) {
            if fs::write(&tmp, b).is_ok() {
                let _ = fs::rename(tmp, self.dir.join(name));
            }
        }
    }

    pub fn touch(&mut self) {
        self.dirty = true;
    }

    pub fn save(&mut self) {
        if std::mem::take(&mut self.dirty) {
            self.write("settings.json", &self.settings);
            self.write("bookmarks.json", &self.bookmarks);
            self.write("history.json", &self.history);
        }
    }

    pub fn load_session(&self) -> Session {
        read(self.dir.join("session.json"))
    }

    pub fn save_session(&self, s: &Session) {
        self.write("session.json", s);
    }

    pub fn visit(&mut self, url: &str, title: &str, time: u64) {
        self.history.retain(|p| p.url != url);
        self.history.push(Page { url: url.into(), title: title.into(), time, pinned: false });
        if self.history.len() > MAX_HISTORY {
            self.history.drain(..self.history.len() - MAX_HISTORY);
        }
        self.dirty = true;
    }

    pub fn retitle(&mut self, url: &str, title: &str) {
        if let Some(p) = self.history.iter_mut().rev().take(20).find(|p| p.url == url) {
            p.title = title.into();
            self.dirty = true;
        }
    }

    pub fn toggle_bookmark(&mut self, url: &str, title: &str) {
        let n = self.bookmarks.len();
        self.bookmarks.retain(|b| b.url != url);
        if self.bookmarks.len() == n {
            self.bookmarks.push(Page { url: url.into(), title: title.into(), time: 0, pinned: false });
        }
        self.dirty = true;
    }

    pub fn is_bookmarked(&self, url: &str) -> bool {
        self.bookmarks.iter().any(|b| b.url == url)
    }

    /// Fullfører det brukeren skriver i adressefeltet ut fra bokmerker og historikk.
    pub fn complete(&self, typed: &str) -> Option<String> {
        if typed.len() < 2 || typed.contains(' ') {
            return None;
        }
        let low = typed.to_lowercase();
        self.bookmarks.iter().chain(self.history.iter().rev()).find_map(|p| {
            let rest = p.url.split_once("://")?.1;
            let rest = if low.starts_with("www.") { rest } else { rest.strip_prefix("www.").unwrap_or(rest) };
            let host_end = rest.find('/').unwrap_or(rest.len());
            // Bare vertsnavn, til brukeren selv har skrevet seg forbi det.
            let cand = if low.len() <= host_end { &rest[..host_end] } else { rest };
            (cand.len() > low.len() && cand.to_lowercase().starts_with(&low) && cand.is_char_boundary(low.len()))
                .then(|| format!("{typed}{}", &cand[low.len()..]))
        })
    }

    /// Forslag under adressefeltet: alle ordene må finnes i tittel eller adresse. Bokmerker først.
    pub fn suggest(&self, typed: &str, max: usize) -> Vec<(Page, bool)> {
        let words: Vec<String> = typed.to_lowercase().split_whitespace().map(String::from).collect();
        if words.is_empty() {
            return vec![];
        }
        let mut seen = std::collections::HashSet::new();
        let marks = self.bookmarks.iter().map(|p| (p, true));
        let mut out: Vec<(i32, Page, bool)> = marks
            .chain(self.history.iter().rev().map(|p| (p, false)))
            .filter_map(|(p, mark)| {
                let hay = format!("{} {}", p.title, p.url.split_once("://").map_or("", |x| x.1)).to_lowercase();
                if !words.iter().all(|w| hay.contains(w)) || !seen.insert(&p.url) {
                    return None;
                }
                let rank = if site(&p.url).starts_with(&words[0]) { 0 } else if mark { 1 } else { 2 };
                Some((rank, p.clone(), mark))
            })
            .take(200)
            .collect();
        out.sort_by_key(|x| x.0);
        out.into_iter().take(max).map(|(_, p, m)| (p, m)).collect()
    }

    pub fn resolve(&self, input: &str) -> String {
        to_url(input).unwrap_or_else(|| {
            let (base, q) = (self.settings.search_engine().1, encode(input.trim()));
            if base.contains("%s") { base.replace("%s", &q) } else { format!("{base}{q}") }
        })
    }

    pub fn is_allowed(&self, url: &str) -> bool {
        self.settings.allow.contains(site(url))
    }
}

/// Tolker teksten som en adresse, eller None hvis den er et søk.
pub fn to_url(input: &str) -> Option<String> {
    let s = input.trim();
    let low = s.to_ascii_lowercase();
    if ["http://", "https://", "file://"].iter().any(|p| low.starts_with(p)) || low.starts_with("about:blank") {
        return Some(s.into());
    }
    if s.is_empty() || s.contains(char::is_whitespace) {
        return None;
    }
    let hostport = s.split(['/', '?', '#']).next()?;
    let (h, port) = hostport.split_once(':').unwrap_or((hostport, ""));
    if hostport.contains('@') || !port.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    if h.eq_ignore_ascii_case("localhost") {
        return Some(format!("http://{s}"));
    }
    if h.parse::<std::net::Ipv4Addr>().is_ok() {
        return Some(format!("http://{s}"));
    }
    let tld = h.rsplit_once('.')?.1;
    let ok = tld.chars().count() >= 2 && tld.chars().all(char::is_alphabetic) || tld.starts_with("xn--");
    (ok && !h.starts_with('.') && h.chars().all(|c| c.is_alphanumeric() || c == '-' || c == '.')).then(|| format!("https://{s}"))
}

pub fn host(url: &str) -> &str {
    let Some((_, rest)) = url.split_once("://") else { return "" };
    let auth = rest.split(['/', '?', '#']).next().unwrap_or("");
    let h = auth.rsplit('@').next().unwrap_or("");
    if h.starts_with('[') { h.split_inclusive(']').next().unwrap_or(h) } else { h.split(':').next().unwrap_or("") }
}

pub fn site(url: &str) -> &str {
    let h = host(url);
    h.strip_prefix("www.").unwrap_or(h)
}

/// Kan denne http-adressen prøves over https? Lokale adresser og egne porter får være i fred.
pub fn upgradeable(url: &str) -> bool {
    let h = host(url);
    let auth = url.split("://").nth(1).unwrap_or("").split(['/', '?', '#']).next().unwrap_or("");
    url.starts_with("http://") && h.contains('.') && !h.starts_with('[') && h.parse::<std::net::Ipv4Addr>().is_err()
        && ![".local", ".lan", ".home", ".internal", ".localhost", ".test"].iter().any(|s| h.ends_with(s))
        && !auth.contains(':')
}

pub fn encode(s: &str) -> String {
    s.bytes()
        .map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect()
}

pub fn decode(s: &str) -> String {
    let b = s.as_bytes();
    let (mut out, mut i) = (vec![], 0);
    while i < b.len() {
        let hex = |c: u8| (c as char).to_digit(16);
        match (b[i], b.get(i + 1).copied().and_then(hex), b.get(i + 2).copied().and_then(hex)) {
            (b'%', Some(h), Some(l)) => {
                out.push((h * 16 + l) as u8);
                i += 3;
            }
            (c, _, _) => {
                out.push(c);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn addresses() {
        assert_eq!(to_url("vg.no").as_deref(), Some("https://vg.no"));
        assert_eq!(to_url("blåbær.no/a b"), None);
        assert_eq!(to_url("blåbær.no/a").as_deref(), Some("https://blåbær.no/a"));
        assert_eq!(to_url("localhost:3000/x").as_deref(), Some("http://localhost:3000/x"));
        assert_eq!(to_url("192.168.1.1").as_deref(), Some("http://192.168.1.1"));
        for q in ["hva er 3.5", "3.5", "node.js?", "javascript:alert(1)", "c++", "", "ola@vg.no"] {
            assert!(to_url(q).is_none() || q == "node.js?", "{q}");
        }
        assert_eq!(host("https://a@www.vg.no:443/x?y"), "www.vg.no");
        assert_eq!(site("https://www.vg.no/x"), "vg.no");
        assert!(upgradeable("http://example.com/a") && !upgradeable("http://192.168.0.1/") && !upgradeable("http://nas/") && !upgradeable("http://a.no:8080/"));
        assert_eq!(decode(&encode("æ &/=%")), "æ &/=%");
    }

    #[test]
    fn settings_are_validated() {
        let mut k = Settings::default();
        assert!(k.set("keep", serde_json::json!(["mail.eksempel.no"])) && k.keep.contains("eksempel.no"));
        assert!(!k.set("logins", serde_json::json!(["x.no"])) && k.set("fingerprint", 9.into()) && k.fingerprint == 2);
        let mut s = Settings::default();
        assert!(s.set("base", "#102030".into()) && !s.set("base", "red;}".into()) && s.base == "#102030");
        assert!(!s.set("total_blocked", 5.into()) && !s.set("finnes_ikke", 5.into()) && !s.set("density", "x".into()));
        assert!(s.set("toolbar", serde_json::json!(["shield", "shield", "tull"])));
        assert_eq!(s.toolbar, ["shield", "field", "menu"]);
        assert!(s.set("search", 4.into()) && s.search == 0);
        s.set("search_custom", "https://x.no/s?q=%s&l=no".into());
        assert!(s.set("search", 4.into()) && s.search == 4);
        assert!(!s.set("keys", serde_json::json!({"newtab": "Ctrl+C"})) && s.set("keys", serde_json::json!({"newtab": "F9"})));
        let old: Settings = serde_json::from_str(r#"{"sleep_minutes":60,"allow":["a.no"]}"#).unwrap();
        assert!(old.sleep_minutes == 60 && old.block_popups && old.allow.contains("a.no"));
    }

    #[test]
    fn moves_data_from_old_name() {
        let d = std::env::temp_dir().join(format!("nattugle-flytt-{}", std::process::id()));
        fs::create_dir_all(d.join("Vern")).unwrap();
        fs::write(d.join("Vern/session.json"), r#"{"tabs":[{"url":"https://vern.localhost/start","title":""}],"active":0}"#).unwrap();
        fs::write(d.join("Vern/bookmarks.json"), r#"[{"url":"https://a.no/","title":"A"}]"#).unwrap();
        migrate(&d.join("Vern"), &d.join("Nattugle"));
        let s = Store::open(d.join("Nattugle"));
        assert!(s.is_bookmarked("https://a.no/") && !d.join("Vern").exists());
        assert_eq!(s.load_session().tabs[0].url, crate::pages::START);
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn completion_and_bookmarks() {
        let d = std::env::temp_dir().join(format!("nattugle-store-{}", std::process::id()));
        let mut s = Store::open(d.clone());
        s.visit("https://www.nrk.no/sport/ski", "Ski", 1);
        assert_eq!(s.complete("nr").as_deref(), Some("nrk.no"));
        assert_eq!(s.complete("nrk.no/sp").as_deref(), Some("nrk.no/sport/ski"));
        assert_eq!(s.complete("zz"), None);
        s.visit("https://annet.no/om-nrk", "Annet", 2);
        let g = s.suggest("nrk", 5);
        assert_eq!((g.len(), g[0].0.title.as_str()), (2, "Ski"));
        assert_eq!(s.suggest("ski nrk", 5).len(), 1);
        s.history.pop();
        s.toggle_bookmark("https://a.no/", "A");
        s.save();
        let mut s = Store::open(d.clone());
        assert!(s.is_bookmarked("https://a.no/") && s.history.len() == 1);
        s.toggle_bookmark("https://a.no/", "A");
        assert!(!s.is_bookmarked("https://a.no/"));
        fs::remove_dir_all(d).unwrap();
    }
}
