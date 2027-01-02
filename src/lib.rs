//! Kjernen i Nattugle: filtre, svindelvern, innstillinger, bokmerker og nettleserens egne sider.
//! Alt er uavhengig av operativsystemet. app/core.js laster det som WebAssembly og snakker JSON med `call`.
pub mod i18n;
pub mod block;
pub mod keys;
pub mod pages;
pub mod scam;
pub mod store;
pub mod theme;

use block::{Blocker, Builder, Extras, Verdict, LISTS};
use scam::ScamList;
use serde_json::{json, Value};
use std::collections::BTreeSet;
use store::{host, Store};

pub struct Core {
    store: Store,
    blocker: Option<Blocker>,
    scam: ScamList,
    builder: Option<Builder>,
    /// Tilfeldig tall for denne økten, brukt av vernet mot gjenkjenning.
    seed: u32,
    /// Nettsteder brukeren har valgt å åpne tross en advarsel.
    proceed: BTreeSet<String>,
    /// Nettsteder som ikke virker over https.
    http_ok: BTreeSet<String>,
}

impl Default for Core {
    fn default() -> Core {
        Core { store: Store::open("", "", ""), blocker: None, scam: ScamList::load(&[]), builder: None, seed: 0, proceed: BTreeSet::new(), http_ok: BTreeSet::new() }
    }
}

/// Verktøyet for å skjule elementer kjører inne i nettsiden, så tekstene settes inn her.
fn picker(l: i18n::Lang) -> String {
    let code = include_str!("picker.js");
    let mut out = code.to_string();
    for part in code.split("tr('").skip(1) {
        let Some((text, _)) = part.split_once("')") else { continue };
        out = out.replace(&format!("tr('{text}')"), &json!(l.t(text)).to_string());
    }
    out
}

fn is_web(u: &str) -> bool {
    u.starts_with("https://") || u.starts_with("http://")
}

fn flip(set: &mut BTreeSet<String>, v: String) {
    if !set.remove(&v) {
        set.insert(v);
    }
}

/// Googles innlogging avviser nettlesere som skjuler hva de er. Der oppgir Nattugle seg som seg selv, se app/google.js.
fn google_login(url: &str) -> bool {
    url.starts_with("https://") && matches!(host(url), "accounts.google.com" | "accounts.youtube.com")
}

/// Egne sider der Google spør om informasjonskapsler før de slipper brukeren videre.
fn asks_consent(url: &str) -> bool {
    url.starts_with("https://") && matches!(host(url), "consent.google.com" | "consent.youtube.com")
}

impl Core {
    fn theme(&self, dark: bool) -> theme::Theme {
        let s = &self.store.settings;
        // Inkognito ser likt ut for alle, så ingen er i tvil om hvor de er.
        if self.store.room == store::SECRET {
            return theme::theme(true, Some(0x1d1630), Some(0xb79bff));
        }
        // Arbeidsområdets egen farge går foran, så det er lett å se hvor man er.
        let own = s.rooms.iter().find(|r| r.id == self.store.room).and_then(|r| store::parse_color(&r.color));
        theme::theme(dark, store::parse_color(&s.base), own.or(store::parse_color(&s.accent)))
    }

    fn is_scam(&self, host: &str) -> bool {
        self.store.settings.scam_guard && self.scam.contains(host)
    }

    /// Hva som skal skje når en hel side åpnes: `{to}` sender videre, `{page}` viser en egen side i stedet.
    fn nav(&mut self, url: &str, form: bool, upgraded: &str) -> Value {
        if !is_web(url) {
            return json!({});
        }
        let h = host(url).to_string();
        let known = self.proceed.contains(&h);
        if self.store.settings.scam_guard && !known && (self.scam.contains(&h) || scam::impersonates(&h).is_some()) {
            return json!({"page": pages::warning_url(url)});
        }
        if url.starts_with("http://") && upgraded == h {
            self.http_ok.insert(h.clone()); // nettstedet insisterer på http
        }
        // Skjemaer som sendes må ikke avbrytes, for da går innholdet tapt.
        if form {
            return json!({});
        }
        if self.store.settings.https_first && store::upgradeable(url) && !self.http_ok.contains(&h) {
            return json!({"to": url.replacen("http://", "https://", 1), "upgraded": h});
        }
        if !self.open(url) {
            if let Some(b) = &self.blocker {
                if let Some(clean) = b.clean_url(url, url).filter(|_| self.store.settings.clean_links) {
                    return json!({"to": clean});
                }
                if !known && !matches!(b.check(url, url, "document", "GET"), Verdict::Allow) {
                    return json!({"page": pages::blocked_url(url)});
                }
            }
        }
        json!({})
    }

    /// null = slipp gjennom, true = blokker, tekst = send til denne ufarlige erstatningen.
    fn check(&mut self, url: &str, top: &str, source: &str, kind: &str, method: &str) -> Value {
        let r = if self.is_scam(host(url)) && !self.proceed.contains(host(top)) {
            true.into()
        } else if self.open(top) {
            Value::Null
        } else {
            match self.blocker.as_ref().map(|b| b.check(url, source, kind, method)) {
                None | Some(Verdict::Allow) => Value::Null,
                Some(Verdict::Block) => true.into(),
                Some(Verdict::Replace(data)) => data.into(),
            }
        };
        if !r.is_null() {
            self.store.settings.total_blocked += 1;
            self.store.touch();
        }
        r
    }

    /// Sider der ingenting stoppes: de brukeren har valgt, og samtykkesidene til Google. De godtar ikke svaret når noe er
    /// blokkert, og da kommer brukeren verken inn på Chrome Nettmarked eller YouTube.
    fn open(&self, url: &str) -> bool {
        self.store.is_allowed(url) || asks_consent(url)
    }

    /// Skal denne tredjeparten få bruke informasjonskapsler på siden?
    fn foreign(&self, url: &str, top: &str) -> bool {
        let (r, t) = (scam::root(host(url)), scam::root(host(top)));
        self.store.settings.strict
            && r != t
            && !self.open(top)
            && !scam::is_official(r)
            && !self.store.settings.keep.contains(r)
            && !self.store.seen().any(|p| scam::root(host(&p.url)) == r)
    }

    pub fn op(&mut self, name: &str, m: &Value) -> Value {
        let s = |k: &str| m[k].as_str().unwrap_or("");
        let on = |k: &str| m[k].as_bool().unwrap_or(false);
        let n = |k: &str| m[k].as_u64().unwrap_or(0);
        let strings = |k: &str| -> Vec<String> { m[k].as_array().map(|v| v.iter().take(3000).filter_map(|s| s.as_str().map(String::from)).collect()).unwrap_or_default() };
        let st = &mut self.store;
        st.room = n("room") as u32;
        match name {
            "open" => {
                keys::set_mac(on("mac"));
                *st = Store::open(s("settings"), s("bookmarks"), s("history"));
                st.system_english(!["nb", "nn", "no"].contains(&s("system").split(['-', '_']).next().unwrap_or("")) && !s("system").is_empty());
                if s("settings").is_empty() && st.lang().0 {
                    st.settings.rooms[0].name = "Private".into();
                }
                self.seed = n("seed") as u32;
                serde_json::to_value(store::session(s("session"))).unwrap_or_default()
            }
            "save" => st.save().unwrap_or_default(),
            "settings" => st.shown_settings(),
            "words" => st.lang().words(),
            "set" => {
                let ok = if s("key") == "mail" { m["value"].as_str().is_some_and(|v| st.set_mail(v)) } else { st.settings.set(s("key"), m["value"].clone()) };
                if ok {
                    // Det første arbeidsområdet får navnet på det nye språket, så lenge brukeren ikke har gitt det et eget.
                    if s("key") == "language" && !st.settings.welcomed {
                        let (from, to) = if st.lang().0 { ("Privat", "Private") } else { ("Private", "Privat") };
                        if let Some(r) = st.settings.rooms.first_mut().filter(|r| r.name == from) {
                            r.name = to.into();
                        }
                    }
                    st.touch();
                }
                ok.into()
            }
            "reset" => {
                st.reset();
                Value::Null
            }
            "welcomed" => {
                st.settings.welcomed = true;
                st.settings.mail_told = true;
                st.touch();
                Value::Null
            }
            "mail_told" => {
                st.settings.mail_told = true;
                st.touch();
                Value::Null
            }
            "window" => {
                st.settings.window = serde_json::from_value(m["value"].clone()).ok();
                st.touch();
                Value::Null
            }
            // Av og på for ett nettsted
            "flip" => {
                let url = s("url");
                match s("list") {
                    "allow" => flip(&mut st.settings.allow, store::site(url).into()),
                    "keep" => {
                        flip(&mut st.settings.keep, scam::root(host(url)).into());
                        st.settings.tidy();
                    }
                    "fingerprint_off" => flip(&mut st.settings.fingerprint_off, scam::root(host(url)).into()),
                    _ => {}
                }
                st.touch();
                Value::Null
            }
            "remember" => {
                let site = s("site").to_string();
                match s("list") {
                    "logins" => st.settings.logins.insert(site),
                    "keep" => st.settings.keep.insert(site),
                    "not_keep" => st.settings.not_keep.insert(site),
                    _ => false,
                };
                st.touch();
                Value::Null
            }
            "rule" => {
                let sel = s("sel");
                // Bare én enkel skjuleregel for nettstedet, aldri noe som kan tolkes som en annen type regel.
                if sel.is_empty() || sel.len() >= 500 || sel.contains(['\n', '\r']) || sel.starts_with(['+', '^']) || host(s("url")).is_empty() {
                    return false.into();
                }
                let mine = &mut st.settings.my_filters;
                if !mine.is_empty() && !mine.ends_with('\n') {
                    mine.push('\n');
                }
                *mine += &format!("{}##{sel}\n", host(s("url")));
                st.touch();
                true.into()
            }
            "unrule" => {
                let start = format!("{}##", host(s("url")));
                let mut lines: Vec<&str> = st.settings.my_filters.lines().collect();
                let found = lines.last().is_some_and(|l| l.starts_with(&start));
                if found {
                    lines.pop();
                    let mut new = lines.join("\n");
                    if !new.is_empty() {
                        new.push('\n');
                    }
                    st.settings.my_filters = new;
                    st.touch();
                }
                found.into()
            }
            "site" => json!({
                "site": store::site(s("url")), "host": host(s("url")), "root": scam::root(host(s("url"))),
                "bank": scam::is_bank(scam::root(host(s("url")))),
                "off": st.is_allowed(s("url")), "marked": st.is_bookmarked(s("url")),
            }),
            "visit" => {
                st.visit(s("url"), s("title"), n("time"));
                Value::Null
            }
            "retitle" => {
                st.retitle(s("url"), s("title"));
                Value::Null
            }
            "visited_sites" => json!(st.seen().map(|p| scam::root(host(&p.url))).collect::<BTreeSet<_>>()),
            "base" => {
                st.base = n("id") as u32;
                Value::Null
            }
            "clear_history" => {
                let room = st.room;
                st.history.retain(|p| p.room != room);
                st.touch();
                Value::Null
            }
            "marks" => json!(st.marks().collect::<Vec<_>>()),
            // Det bokmerkelinjen viser: løse bokmerker med plassen i listen, og mappene på øverste nivå.
            "bar" => {
                let loose: Vec<Value> = st.marks().enumerate().filter(|(_, p)| p.folder.is_empty()).map(|(i, p)| json!({"i": i, "name": if p.title.is_empty() { store::site(&p.url) } else { &p.title }})).collect();
                let mut folders: Vec<&str> = vec![];
                for f in st.marks().filter_map(|p| p.folder.split('/').next()).filter(|f| !f.is_empty()) {
                    if !folders.contains(&f) {
                        folders.push(f);
                    }
                }
                loose.into_iter().chain(folders.into_iter().map(|f| json!({"folder": f, "name": f}))).collect()
            }
            "import" => st.import(serde_json::from_value(m["pages"].clone()).unwrap_or_default()).into(),
            "delete_folder" => {
                st.delete_folder(s("folder"));
                Value::Null
            }
            "room_add" => st.add_room(n("id") as u32, s("name"), s("color")).into(),
            "room_set" => {
                if let Some(r) = st.settings.rooms.iter_mut().find(|r| r.id as u64 == n("id")) {
                    if let Some(name) = m["name"].as_str() {
                        r.name = name.into();
                    }
                    if let Some(color) = m["color"].as_str() {
                        r.color = color.into();
                    }
                }
                st.settings.tidy();
                st.touch();
                Value::Null
            }
            // Låsen på et arbeidsområde. Selve kontrollen gjøres i app/lock.js.
            "lock_get" => st.settings.rooms.iter().find(|r| r.id as u64 == n("id")).map_or(Value::Null, |r| json!({"lock": r.lock, "tries": r.tries, "tried": r.tried})),
            "lock_set" => st.set_lock(n("id") as u32, s("lock")).into(),
            "lock_tried" => {
                if let Some(r) = st.settings.rooms.iter_mut().find(|r| r.id as u64 == n("id")) {
                    (r.tries, r.tried) = (n("tries") as u32, n("time"));
                }
                st.touch();
                Value::Null
            }
            "room_open" => st.shut.remove(&(n("id") as u32)).into(),
            "room_shut" => (st.settings.rooms.iter().any(|r| r.id as u64 == n("id") && !r.lock.is_empty()) && st.shut.insert(n("id") as u32)).into(),
            "room_remove" => st.remove_room(n("id") as u32).into(),
            "mark" => {
                st.toggle_bookmark(s("url"), s("title"));
                Value::Null
            }
            "move_mark" => {
                st.move_mark(n("from") as usize, n("to") as usize);
                Value::Null
            }
            "delete_mark" => {
                st.delete_mark(n("i") as usize);
                Value::Null
            }
            "resolve" => st.resolve(s("q")).into(),
            "suggest" => {
                let typed = s("typed").trim();
                if typed.is_empty() {
                    return json!({"rows": []});
                }
                let full = if on("complete") { st.complete(typed) } else { None };
                let first = full.clone().unwrap_or_else(|| typed.into());
                let mut rows = vec![];
                let l = st.lang();
                if st.settings.suggest {
                    rows.push(match store::to_url(&first) {
                        Some(_) => json!({"icon": "page", "text": first, "side": l.t("Gå til siden"), "go": first}),
                        None => json!({"icon": "search", "text": first, "side": l.t("Søk med {0}").replace("{0}", l.t(st.settings.search_engine().0)), "go": first}),
                    });
                    rows.extend(st.suggest(typed, 6).into_iter().map(|(p, mark)| json!({
                        "icon": if mark { "star" } else { "clock" }, "text": if p.title.is_empty() { &p.url } else { &p.title }, "side": store::site(&p.url), "go": p.url,
                    })));
                }
                json!({"full": full, "rows": rows})
            }
            "action" => keys::action(s("combo"), &st.settings.keys, keys::mac()).into(),
            "keys" => keys::ACTIONS.iter().map(|a| (a.0.to_string(), Value::from(keys::shown_in(keys::current(a.0, &st.settings.keys, keys::mac()), keys::mac(), st.lang().0)))).collect::<serde_json::Map<_, _>>().into(),
            "defaults" => json!(keys::actions(keys::mac()).map(|a| (a.0, a.2)).collect::<Vec<_>>()),
            "buttons" => json!(store::BUTTONS.iter().map(|b| (b.0, st.lang().t(b.1))).collect::<Vec<_>>()),
            "is_scam" => self.is_scam(host(s("url"))).into(),
            "shown" => keys::shown_in(s("combo"), keys::mac(), st.lang().0).into(),
            "file_risk" => json!(scam::file_risk(s("name"), keys::mac())),
            "proceed" => {
                let url = store::decode(s("page").split_once('?').map_or("", |x| x.1));
                self.proceed.insert(host(&url).into());
                url.into()
            }
            "http_ok" => {
                let h = s("host");
                let ok = !scam::is_official(scam::root(h));
                if ok {
                    self.http_ok.insert(h.into());
                }
                ok.into()
            }
            "nav" => self.nav(s("url"), on("form"), s("upgraded")),
            "check" => self.check(s("url"), s("top"), s("source"), s("kind"), s("method")),
            "foreign" => self.foreign(s("url"), s("top")).into(),
            "script" => {
                let (url, top) = (s("url"), s("top"));
                if asks_consent(top) && !self.store.is_allowed(top) {
                    return if self.store.settings.reject_cookies { block::consent_script(host(url)).into() } else { Value::Null };
                }
                let Some(b) = self.blocker.as_ref().filter(|_| is_web(url) && !self.store.is_allowed(top)) else { return Value::Null };
                let set = &self.store.settings;
                let known = google_login(url) || set.fingerprint_off.contains(scam::root(host(top)));
                let x = Extras { gpc: set.gpc, reject_cookies: set.reject_cookies, fingerprint: if known { 0 } else { set.fingerprint }, seed: self.seed ^ self.store.room.wrapping_mul(0x9e37_79b9) };
                b.page_script(url, host(url), x).into()
            }
            "css" => self.blocker.as_ref().map(|b| b.generic_css(s("url"), &strings("classes"), &strings("ids"))).unwrap_or_default().into(),
            "picker" => picker(st.lang()).into(),
            "news" => (self.store.settings.news && pages::has_news(s("from"))).into(),
            "page" => json!(pages::render(s("url"), &self.store, &self.theme(on("dark")).css())),
            "theme" => {
                let t = self.theme(on("dark"));
                json!({"css": t.css(), "dark": t.dark, "accent": format!("#{:06x}", t.accent), "strip": format!("#{:06x}", t.strip), "bar": format!("#{:06x}", t.bar), "text": format!("#{:06x}", t.text)})
            }
            // Filterlister. `build_*` kjøres bare i app/builder.js.
            "lists" => {
                let off = &st.settings.lists_off;
                LISTS.iter().map(|l| json!({"file": l.file, "url": l.url, "used": Builder::wants(l, off)})).collect()
            }
            "explain" => {
                let all: Vec<[&str; 4]> = m["requests"].as_array().map(|v| v.iter().map(|r| ["url", "source", "kind", "method"].map(|k| r[k].as_str().unwrap_or(""))).collect()).unwrap_or_default();
                json!(block::explain(s("text"), &all))
            }
            "build_add" => {
                let Some(l) = LISTS.iter().find(|l| l.file == s("file")) else { return false.into() };
                self.builder.get_or_insert_with(Builder::new).add(l, s("text").into());
                true.into()
            }
            _ => Value::Null,
        }
    }

    /// Operasjoner med rene byte: filtermotoren er for stor til å gå gjennom JSON.
    pub fn load_filters(&mut self, engine: &[u8], scam: &[u8]) -> bool {
        self.blocker = Blocker::load(engine);
        self.scam = ScamList::load(scam);
        self.blocker.is_some() && !self.scam.is_empty()
    }

    pub fn build_finish(&mut self, mine: &str) -> (Vec<u8>, Vec<u8>) {
        self.builder.take().unwrap_or_else(Builder::new).finish(mine)
    }
}

// ---- Grensen mot JavaScript ----

#[cfg(target_arch = "wasm32")]
mod wasm {
    use super::*;
    use std::cell::RefCell;

    thread_local!(static CORE: RefCell<Core> = RefCell::default());
    thread_local!(static FAULT: RefCell<String> = RefCell::default());

    /// Hva som gikk galt sist, som en buffer.
    #[no_mangle]
    pub extern "C" fn fault() -> u64 {
        give(FAULT.with(|f| f.take()).into_bytes())
    }

    #[no_mangle]
    pub extern "C" fn init() {
        std::panic::set_hook(Box::new(|p| FAULT.with(|f| *f.borrow_mut() = p.to_string())));
    }

    /// Gir fra seg en buffer. Adressen ligger i de øvre 32 bitene, lengden i de nedre.
    fn give(b: Vec<u8>) -> u64 {
        let b = b.into_boxed_slice();
        let len = b.len() as u64;
        (Box::into_raw(b) as *mut u8 as u64) << 32 | len
    }

    unsafe fn take(p: *mut u8, len: usize) -> Vec<u8> {
        Box::from_raw(std::ptr::slice_from_raw_parts_mut(p, len)).into_vec()
    }

    #[no_mangle]
    pub extern "C" fn alloc(len: usize) -> *mut u8 {
        Box::into_raw(vec![0u8; len].into_boxed_slice()) as *mut u8
    }

    /// # Safety
    /// `p` og `len` må komme fra `alloc` eller fra et svar som ikke er frigitt før.
    #[no_mangle]
    pub unsafe extern "C" fn release(p: *mut u8, len: usize) {
        drop(take(p, len));
    }

    /// Tar over bufferen med `["navn", {…}]` og gir svaret som JSON.
    ///
    /// # Safety
    /// Se `release`.
    #[no_mangle]
    pub unsafe extern "C" fn call(p: *mut u8, len: usize) -> u64 {
        let m: Value = serde_json::from_slice(&take(p, len)).unwrap_or_default();
        let r = CORE.with(|c| c.borrow_mut().op(m[0].as_str().unwrap_or(""), &m[1]));
        give(serde_json::to_vec(&r).unwrap_or_default())
    }

    /// # Safety
    /// Se `release`.
    #[no_mangle]
    pub unsafe extern "C" fn load_filters(e: *mut u8, en: usize, s: *mut u8, sn: usize) -> bool {
        let (e, s) = (take(e, en), take(s, sn));
        CORE.with(|c| c.borrow_mut().load_filters(&e, &s))
    }

    /// Svaret er fire byte med lengden på filtermotoren, så motoren, så svindellisten.
    ///
    /// # Safety
    /// Se `release`.
    #[no_mangle]
    pub unsafe extern "C" fn build_finish(p: *mut u8, len: usize) -> u64 {
        let mine = String::from_utf8(take(p, len)).unwrap_or_default();
        let (e, s) = CORE.with(|c| c.borrow_mut().build_finish(&mine));
        let mut out = (e.len() as u32).to_le_bytes().to_vec();
        out.extend(e);
        out.extend(s);
        give(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn core() -> Core {
        let mut c = Core::default();
        let mut b = Builder::new();
        b.add(LISTS.iter().find(|l| l.trusted).unwrap(), "||sporer.test^\n||ond.test^$document\n$removeparam=utm_source".into());
        b.add(LISTS.iter().find(|l| l.scam).unwrap(), "||svindel.test^".into());
        let (e, s) = b.finish("");
        assert!(c.load_filters(&e, &s));
        c
    }

    #[test]
    fn navigation() {
        let mut c = core();
        let nav = |c: &mut Core, u: &str| c.op("nav", &json!({"url": u}));
        assert_eq!(nav(&mut c, "https://a.no/"), json!({}));
        assert_eq!(nav(&mut c, "http://a.no/x")["to"], "https://a.no/x");
        assert_eq!(nav(&mut c, "https://a.no/?utm_source=b&c=1")["to"], "https://a.no/?c=1");
        // Nettstedet sender tilbake til http: ikke gå i ring.
        assert_eq!(c.op("nav", &json!({"url": "http://a.no/x", "upgraded": "a.no"})), json!({}));
        for u in ["https://www.svindel.test/", "https://vipps-betaling.com/", "https://ond.test/"] {
            let page = nav(&mut c, u)["page"].as_str().unwrap().to_string();
            assert!(pages::is_internal(&page), "{u}");
            assert_eq!(c.op("proceed", &json!({"page": page})), u);
            assert_eq!(nav(&mut c, u), json!({}), "{u}");
        }
        assert_eq!((c.op("site", &json!({"url": "https://nettbank.dnb.no/"}))["bank"].clone(), c.op("site", &json!({"url": "https://dnb.no.test/"}))["bank"].clone()), (json!(true), json!(false)));
        // Svarer ikke banken over https, prøves den ikke ukryptert.
        assert_eq!((c.op("http_ok", &json!({"host": "www.dnb.no"})), c.op("http_ok", &json!({"host": "c.no"}))), (json!(false), json!(true)));
        // Innsendte skjemaer stoppes bare av svindelvernet.
        assert_eq!(c.op("nav", &json!({"url": "http://b.no/", "form": true})), json!({}));
        assert!(c.op("nav", &json!({"url": "https://dnb-login.com/", "form": true}))["page"].is_string());
    }

    #[test]
    fn requests_and_cookies() {
        let mut c = core();
        let check = |c: &mut Core, u: &str| c.op("check", &json!({"url": u, "top": "https://a.no/", "source": "https://a.no/", "kind": "script", "method": "GET"}));
        assert_eq!(check(&mut c, "https://sporer.test/a.js"), true);
        assert_eq!(check(&mut c, "https://cdn.no/a.js"), Value::Null);
        assert_eq!(check(&mut c, "https://svindel.test/a.js"), true);
        c.op("flip", &json!({"list": "allow", "url": "https://a.no/"}));
        assert_eq!(check(&mut c, "https://sporer.test/a.js"), Value::Null);
        assert_eq!(check(&mut c, "https://svindel.test/a.js"), true, "svindelvernet gjelder også der annonser er tillatt");
        c.op("flip", &json!({"list": "allow", "url": "https://a.no/"}));
        let foreign = |c: &mut Core, u: &str| c.op("foreign", &json!({"url": u, "top": "https://a.no/"}));
        assert_eq!(foreign(&mut c, "https://ukjent.com/"), true);
        assert_eq!(foreign(&mut c, "https://img.a.no/"), false);
        assert_eq!(foreign(&mut c, "https://auth.bankid.no/"), false, "innlogging med BankID må virke");
        c.op("visit", &json!({"url": "https://www.ukjent.com/", "title": "", "time": 1}));
        assert_eq!(foreign(&mut c, "https://ukjent.com/"), false);
    }

    #[test]
    fn locked_rooms_show_nothing() {
        let mut c = core();
        let see = |c: &mut Core, room: u64| {
            let mut asks = vec![("suggest", json!({"room": room, "typed": "hemmelig", "complete": true})), ("marks", json!({"room": room})), ("bar", json!({"room": room})), ("site", json!({"room": room, "url": "https://hemmelig.no/"}))];
            asks.extend(["history", "bookmarks", "start"].map(|p| ("page", json!({"room": room, "url": format!("{}{p}", pages::ORIGIN)}))));
            asks.iter().map(|(n, a)| c.op(n, a).to_string()).filter(|x| x.contains("hemmelig.no\"") && !x.contains("marked") || x.contains("hemmelig.no/") || x.contains("\"marked\":true")).count()
        };
        c.op("room_add", &json!({"id": 5, "name": "Jobb"}));
        c.op("visit", &json!({"room": 5, "url": "https://hemmelig.no/", "title": "Hemmelig side", "time": 1}));
        c.op("mark", &json!({"room": 5, "url": "https://hemmelig.no/", "title": "hemmelig.no"}));
        c.op("base", &json!({"id": 5}));
        let secret = store::SECRET as u64;
        assert_eq!(see(&mut c, 5), 7);
        assert!(see(&mut c, secret) > 0);
        assert_eq!(c.op("room_shut", &json!({"id": 5})), false, "uten kode kan området ikke låses");
        c.op("lock_set", &json!({"id": 5, "lock": "pin kontrollverdi"}));
        assert_eq!(c.op("room_shut", &json!({"id": 5})), true);
        assert_eq!((see(&mut c, 5), see(&mut c, secret)), (0, 0));
        // Kontrollverdien er bare med i det som lagres, aldri i det sidene får.
        assert_eq!(c.op("settings", &json!({}))["rooms"][1], json!({"id": 5, "name": "Jobb", "color": "", "lock": "pin", "shut": true, "mail": "", "mail_off": false, "mail_shared": false}));
        for p in ["settings", "welcome", "rooms", "start"] {
            assert!(!c.op("page", &json!({"url": format!("{}{p}", pages::ORIGIN)})).to_string().contains("kontrollverdi"), "{p}");
        }
        assert_eq!(c.op("set", &json!({"key": "rooms", "value": []})), false);
        c.op("set", &json!({"key": "density", "value": 2}));
        c.op("reset", &json!({}));
        let saved = c.op("save", &json!({}))["settings.json"].to_string();
        assert!(saved.contains("pin kontrollverdi"));
        // Etter omstart er området låst igjen.
        let mut c = core();
        c.op("open", &json!({"settings": saved}));
        assert_eq!(c.op("settings", &json!({}))["rooms"][1]["shut"], true);
        assert_eq!(c.op("room_open", &json!({"id": 5})), true);
        assert_eq!(c.op("settings", &json!({}))["rooms"][1]["shut"], false);
    }

    #[test]
    fn hiding_rules() {
        let mut c = core();
        let u = "https://a.no/x";
        assert_eq!(c.op("rule", &json!({"url": u, "sel": ".boks"})), true);
        assert_eq!(c.op("rule", &json!({"url": u, "sel": "+js(noe)"})), false);
        assert_eq!(c.op("rule", &json!({"url": u, "sel": "a\n||b.no^"})), false);
        assert_eq!(c.store.settings.my_filters, "a.no##.boks\n");
        assert_eq!(c.op("unrule", &json!({"url": "https://b.no/"})), false);
        assert_eq!(c.op("unrule", &json!({"url": u})), true);
        assert_eq!(c.store.settings.my_filters, "");
    }
}
