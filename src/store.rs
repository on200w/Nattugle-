//! Innstillinger, bokmerker, historikk og økt. Alt ligger lokalt i JSON-filer, som leses og skrives av app/main.js.
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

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
    /// Sidefeltet er skjult til musepekeren er ved kanten.
    pub side_hide: bool,
    /// Nettsiden vises som et kort med luft rundt.
    pub frame: bool,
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
    /// Et av navnene i src/clock.js. En ukjent stil vises som vanlig tekst.
    pub clock_style: String,
    /// 0 = liten, 1 = vanlig, 2 = stor, 3 = kjempestor
    pub clock_size: i32,
    pub clock_date: bool,
    pub clock_seconds: bool,
    /// Klokka får uthevingsfargen.
    pub clock_accent: bool,
    pub start_count: bool,
    pub start_marks: bool,
    pub start_image: bool,
    pub start_logo: bool,
    pub start_search: bool,
    /// Hilsenen: navnet i «God kveld, …», og en egen tekst i stedet for hele hilsenen.
    pub start_hello: bool,
    pub start_name: String,
    pub start_greeting: String,
    /// Brukerens egne snarveier. De er felles for arbeidsområdene, i motsetning til bokmerkene.
    pub start_links: bool,
    pub start_link_list: Vec<Link>,
    pub start_note: bool,
    pub start_text: String,
    /// Delene på siden ovenfra og ned, også dem som er skjult.
    pub start_order: Vec<String>,
    /// "icons", "cards" eller "names"
    pub start_tiles: String,
    pub start_middle: bool,
    pub start_left: bool,
    pub start_wide: bool,
    /// Ferdig bakgrunn, se pages.css. Et eget bilde går foran.
    pub start_back: String,
    /// Feltet bak innholdet når bakgrunnen er et bilde: 0 = ingen, 1 = gjennomsiktig, 2 = tett
    pub start_plate: u8,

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
    pub clear_on_exit: bool,
    pub scam_guard: bool,
    pub check_downloads: bool,
    /// Hent store filer i flere deler samtidig.
    pub split_downloads: bool,
    pub reject_cookies: bool,
    /// Slett det et nettsted har lagret når den siste fanen med det lukkes.
    pub forget_sites: bool,
    /// Nettsteder som får huske brukeren.
    pub keep: BTreeSet<String>,
    pub notifications: bool,
    /// Spør om å lagre passord og foreslår dem i skjemaer.
    pub save_passwords: bool,
    /// Lar være å tilby lagring hos banker.
    pub skip_banks: bool,
    /// Vern mot gjenkjenning: 0 av, 1 vanlig, 2 strengt
    pub fingerprint: u8,
    pub fingerprint_off: BTreeSet<String>,

    // Minne
    /// Minnesparing: auto (på maskiner med lite minne), on, off
    pub saver: String,
    /// Minutter før en ubrukt fane lukkes ned og frigjør minnet. 0 = aldri.
    pub sleep_minutes: u32,
    /// Over så mange MB lukkes de fanene som er minst brukt. 0 = ingen grense.
    pub memory_limit: u32,

    pub keys: BTreeMap<String, String>,

    // E-post
    /// E-posttjenesten fra 0.18, da alle arbeidsområdene delte én. Den flyttes til det første området, se `own_mail`.
    #[serde(skip_serializing)]
    pub mail: String,
    pub mail_notify: bool,
    pub mail_width: i32,

    // Ikke innstillinger, men tilstand
    /// Nettsteder brukeren har skrevet passord på, og dem som ikke skal huskes.
    pub logins: BTreeSet<String>,
    pub not_keep: BTreeSet<String>,
    pub total_blocked: u64,
    /// Arbeidsområdene, i rekkefølge. Det første heter «Privat» til brukeren gir det et annet navn.
    pub rooms: Vec<Room>,
    /// Et arbeidsområde med PIN eller passord låses når brukeren går til et annet.
    pub lock_leave: bool,
    /// Minutter uten bruk før det låses av seg selv. 0 = aldri.
    pub lock_minutes: u32,
    /// Brukeren har sett velkomstsiden.
    pub welcomed: bool,
    /// "auto" (følger PC-en), "nb" eller "en"
    pub language: String,
    /// Fortell hva som er nytt etter en oppdatering.
    pub news: bool,
    /// Brukeren har fått vist e-postpanelet, på velkomstsiden eller etter oppdateringen som hadde det.
    pub mail_told: bool,
    /// PC-geek: husk hver blokkerte forespørsel til en liste. Av, så det ikke koster minne for andre.
    pub geek_requests: bool,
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
            side_tabs: true,
            side_hide: false,
            frame: true,
            side_width: 220,
            tab_width: 220,
            marks_bar: "start".into(),
            full_url: false,
            toolbar: ["back", "forward", "reload", "field", "shield", "downloads", "extensions", "menu"].map(String::from).to_vec(),
            home: String::new(),
            newtab_home: false,
            restore: true,
            start_clock: true,
            clock_style: "thin".into(),
            clock_size: 1,
            clock_date: false,
            clock_seconds: false,
            clock_accent: false,
            start_count: true,
            start_marks: true,
            start_image: false,
            start_logo: true,
            start_search: true,
            start_hello: false,
            start_name: String::new(),
            start_greeting: String::new(),
            start_links: true,
            start_link_list: Vec::new(),
            start_note: false,
            start_text: String::new(),
            start_order: START_PARTS.map(String::from).to_vec(),
            start_tiles: "icons".into(),
            start_middle: false,
            start_left: false,
            start_wide: false,
            start_back: String::new(),
            start_plate: 2,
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
            clear_on_exit: false,
            scam_guard: true,
            check_downloads: true,
            split_downloads: true,
            reject_cookies: true,
            forget_sites: true,
            keep: BTreeSet::new(),
            notifications: false,
            save_passwords: true,
            skip_banks: true,
            fingerprint: 1,
            fingerprint_off: BTreeSet::new(),
            saver: "auto".into(),
            sleep_minutes: 15,
            memory_limit: 1500,
            keys: BTreeMap::new(),
            mail: String::new(),
            mail_notify: true,
            mail_width: 640,
            logins: BTreeSet::new(),
            not_keep: BTreeSet::new(),
            total_blocked: 0,
            rooms: vec![Room::first()],
            lock_leave: true,
            lock_minutes: 15,
            welcomed: false,
            language: "auto".into(),
            news: true,
            mail_told: false,
            geek_requests: false,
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
    ("passwords", "Passord"),
    ("extensions", "Utvidelser"),
    ("newtab", "Ny fane"),
    ("settings", "Innstillinger"),
    ("menu", "Meny"),
];

impl Settings {
    /// Setter én verdi fra innstillingssiden. Returnerer false hvis nøkkelen eller verdien ikke er gyldig.
    pub fn set(&mut self, key: &str, value: serde_json::Value) -> bool {
        if ["total_blocked", "window", "logins", "not_keep", "rooms", "welcomed", "mail_told"].contains(&key) {
            return false;
        }
        let Ok(mut all) = serde_json::to_value(&*self) else { return false };
        match all.get_mut(key) {
            Some(v) => *v = value,
            None => return false,
        }
        let Ok(mut new) = serde_json::from_value::<Settings>(all) else { return false };
        let color = |c: &str| c.is_empty() || parse_color(c).is_some();
        if !color(&new.base) || !color(&new.accent) || !new.keys.iter().all(|(id, k)| crate::keys::ACTIONS.iter().any(|a| a.0 == id) && (k.is_empty() || crate::keys::valid(k, crate::keys::mac()))) {
            return false;
        }
        new.tidy();
        *self = new;
        true
    }

    /// Innloggingen fra 0.18 blir hos det første arbeidsområdet. De andre velger selv, så ingen får se e-posten til noen andre.
    fn own_mail(&mut self) {
        let old = std::mem::take(&mut self.mail);
        if let Some(r) = self.rooms.first_mut().filter(|_| is_service(&old)) {
            (r.mail, r.mail_shared) = (old, true);
        }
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
        let mut ids = BTreeSet::new();
        self.rooms.retain(|r| ids.insert(r.id));
        if self.rooms.is_empty() {
            self.rooms.push(Room::first());
        }
        self.rooms.iter_mut().for_each(Room::tidy);
        self.lock_minutes = self.lock_minutes.min(1440);
        self.density = self.density.min(2);
        self.clock_size = self.clock_size.clamp(0, 3);
        self.start_plate = self.start_plate.min(2);
        let mut parts = BTreeSet::new();
        self.start_order.retain(|p| START_PARTS.contains(&p.as_str()) && parts.insert(p.clone()));
        self.start_order.extend(START_PARTS.iter().filter(|p| !parts.contains(**p)).map(|p| p.to_string()));
        self.start_link_list.retain(|l| (l.url.starts_with("https://") || l.url.starts_with("http://")) && !host(&l.url).is_empty());
        self.start_link_list.truncate(60);
        self.start_link_list.iter_mut().for_each(|l| cut(&mut l.title, 60));
        cut(&mut self.start_name, 40);
        cut(&mut self.start_greeting, 120);
        cut(&mut self.start_text, 5000);
        if !["on", "off"].contains(&self.saver.as_str()) {
            self.saver = "auto".into();
        }
        if !["auto", "nb", "en"].contains(&self.language.as_str()) {
            self.language = "auto".into();
        }
        self.fingerprint = self.fingerprint.min(2);
        // Informasjonskapsler gjelder hele domenet, så listene gjør det også.
        self.keep = self.keep.iter().map(|h| crate::scam::root(h).to_string()).collect();
        self.not_keep = self.not_keep.difference(&self.keep).cloned().collect();
        self.side_width = self.side_width.clamp(56, 400);
        self.mail_width = self.mail_width.clamp(320, 1400);
        self.own_mail();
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

/// Delene startsiden er satt sammen av, i vanlig rekkefølge. Navnet er innstillingen uten `start_`.
pub const START_PARTS: [&str; 8] = ["logo", "hello", "clock", "search", "count", "links", "marks", "note"];

#[derive(Serialize, Deserialize, Clone, Default, PartialEq, Debug)]
#[serde(default)]
pub struct Link {
    pub url: String,
    pub title: String,
}

fn cut(s: &mut String, max: usize) {
    if let Some((i, _)) = s.char_indices().nth(max) {
        s.truncate(i);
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

/// Et arbeidsområde har egne faner, innlogginger, bokmerker og historikk. Innstillingene er felles.
#[derive(Serialize, Deserialize, Clone, Default, PartialEq, Debug)]
#[serde(default)]
pub struct Room {
    pub id: u32,
    pub name: String,
    /// Uthevingsfarge som #rrggbb. Tom = den vanlige.
    pub color: String,
    /// Kontrollverdien til PIN-en eller passordet, laget av app/lock.js. Tom = ingen lås. Den forlater bare kjernen med `lock_get` og `save`.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub lock: String,
    /// Feil forsøk på rad, og når det siste var, i millisekunder.
    #[serde(skip_serializing_if = "zero")]
    pub tries: u32,
    #[serde(skip_serializing_if = "never")]
    pub tried: u64,
    /// Tjenesten i e-postpanelet: "gmail", "outlook" eller "icloud". Tom = ikke valgt, "none" = brukeren vil ikke ha e-post i dette området.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub mail: String,
    /// E-posten bruker innloggingen fra 0.18, som ligger i en mappe uten nummeret til området.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub mail_shared: bool,
}

/// Tjenestene e-postpanelet kjenner.
fn is_service(s: &str) -> bool {
    ["gmail", "outlook", "icloud"].contains(&s)
}

impl Room {
    /// E-posttjenesten, eller tomt.
    fn service(&self) -> &str {
        if is_service(&self.mail) { &self.mail } else { "" }
    }

    fn first() -> Room {
        Room { id: 0, name: "Privat".into(), ..Default::default() }
    }

    fn tidy(&mut self) {
        self.name = self.name.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(30).collect();
        if self.name.is_empty() {
            self.name = "Uten navn".into();
        }
        if parse_color(&self.color).is_none() {
            self.color.clear();
        }
        if !is_service(&self.mail) && self.mail != "none" {
            self.mail.clear();
        }
    }
}

fn zero(n: &u32) -> bool {
    *n == 0
}

fn never(n: &u64) -> bool {
    *n == 0
}

#[derive(Serialize, Deserialize, Clone, Default, PartialEq, Debug)]
pub struct Page {
    pub url: String,
    pub title: String,
    #[serde(default)]
    pub time: u64,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub pinned: bool,
    /// Arbeidsområdet siden hører til.
    #[serde(default, skip_serializing_if = "zero")]
    pub room: u32,
    /// Bokmerkemappen, med `/` mellom nivåene. Tom = rett på bokmerkelinjen.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub folder: String,
}

/// En fane i økten. Ikonet huskes, så det vises mens fanen er i dvale. En favoritt husker også adressen den hører hjemme på.
#[derive(Serialize, Deserialize, Default)]
pub struct Tab {
    #[serde(flatten)]
    pub page: Page,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub home: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub icon: String,
}

#[derive(Serialize, Deserialize, Default)]
pub struct Session {
    pub tabs: Vec<Tab>,
    pub active: usize,
    /// Nettsteder som er lukket, men ikke ryddet ennå.
    #[serde(default)]
    pub leftover: Vec<String>,
    /// Det samme for hvert av de andre arbeidsområdene.
    #[serde(default)]
    pub leftovers: BTreeMap<String, Vec<String>>,
    #[serde(default)]
    pub room: u32,
}

pub struct Store {
    pub settings: Settings,
    /// PC-en står på et annet språk enn norsk.
    system_english: bool,
    pub bookmarks: Vec<Page>,
    pub history: Vec<Page>,
    /// Arbeidsområdet spørsmålet gjelder. Settes av `Core::op`.
    pub room: u32,
    /// Området brukeren var i før inkognito.
    pub base: u32,
    /// Områdene som er låst nå. Alle med PIN eller passord er det ved oppstart.
    pub shut: BTreeSet<u32>,
    dirty: bool,
}

const MAX_HISTORY: usize = 3000;

fn read<T: for<'a> Deserialize<'a> + Default>(text: &str) -> T {
    serde_json::from_str(text).unwrap_or_default()
}

/// Leser en liste. Et element som ikke lar seg lese, tar ikke med seg resten.
fn read_list(text: &str) -> Vec<Page> {
    read::<Vec<serde_json::Value>>(text).into_iter().filter_map(|v| serde_json::from_value(v).ok()).collect()
}

/// Leser innstillingene. En verdi av feil type blir standard, og resten beholdes.
fn read_settings(text: &str) -> Settings {
    if let Ok(s) = serde_json::from_str(text) {
        return s;
    }
    let mut all = serde_json::to_value(Settings::default()).unwrap_or_default();
    for (key, value) in read::<serde_json::Map<String, serde_json::Value>>(text) {
        let Some(old) = all.get_mut(&key).map(|v| std::mem::replace(v, value)) else { continue };
        if serde_json::from_value::<Settings>(all.clone()).is_err() {
            all[&key] = old;
        }
    }
    serde_json::from_value(all).unwrap_or_default()
}

/// Øktfilen, også fra versjoner der startsiden hadde en annen adresse.
pub fn session(text: &str) -> Session {
    let mut s: Session = read(text);
    for t in &mut s.tabs {
        for old in ["https://vern.localhost/", "https://nattugle.localhost/"] {
            if let Some(rest) = t.page.url.strip_prefix(old) {
                t.page.url = format!("{}{rest}", crate::pages::ORIGIN);
            }
        }
    }
    s
}

/// Inkognito er et område som bare finnes i minnet. Det står ikke i innstillingene, og historikken derfra skrives aldri.
pub const SECRET: u32 = u32::MAX;

/// Hvert arbeidsområde kan ha et e-postpanel med egen innlogging. Det har nummeret til området pluss dette, og verken historikk eller bokmerker.
pub const MAIL: u32 = 1 << 31;

impl Store {
    pub fn open(settings: &str, bookmarks: &str, history: &str) -> Store {
        let mut settings = read_settings(settings);
        settings.tidy();
        let shut = settings.rooms.iter().filter(|r| !r.lock.is_empty()).map(|r| r.id).collect();
        Store { system_english: false, settings, bookmarks: read_list(bookmarks), history: read_list(history), room: 0, base: 0, shut, dirty: false }
    }

    /// Arbeidsområdene slik resten av programmet og sidene får se dem: om de har lås og er låst, men aldri kontrollverdien.
    pub fn rooms(&self) -> serde_json::Value {
        self.settings.rooms.iter().map(|r| serde_json::json!({"id": r.id, "name": r.name, "color": r.color, "lock": r.lock.split(' ').next(), "shut": self.shut.contains(&r.id), "mail": r.service(), "mail_off": r.mail == "none", "mail_shared": r.mail_shared})).collect()
    }

    /// Innstillingene til resten av programmet og til sidene.
    pub fn system_english(&mut self, on: bool) {
        self.system_english = on;
    }

    /// Språket Nattugle viser nå.
    pub fn lang(&self) -> crate::i18n::Lang {
        crate::i18n::Lang(match self.settings.language.as_str() {
            "en" => true,
            "nb" => false,
            _ => self.system_english,
        })
    }

    pub fn shown_settings(&self) -> serde_json::Value {
        let mut all = serde_json::to_value(&self.settings).unwrap_or_default();
        all["rooms"] = self.rooms();
        all
    }

    /// Innstillingene til en side, med e-posten i området siden står i. Er området låst, vises den ikke.
    pub fn page_settings(&self) -> serde_json::Value {
        let mut all = self.shown_settings();
        all["mail"] = self.mail().into();
        all
    }

    /// E-posttjenesten i området brukeren er i. Inkognito bruker den til området brukeren kom fra.
    pub fn mail(&self) -> &str {
        let id = self.mark_room();
        self.settings.rooms.iter().find(|r| r.id == id && !self.shut.contains(&id)).map_or("", Room::service)
    }

    pub fn set_mail(&mut self, service: &str) -> bool {
        let id = self.mark_room();
        if self.shut.contains(&id) || !(service.is_empty() || is_service(service)) {
            return false;
        }
        let Some(r) = self.settings.rooms.iter_mut().find(|r| r.id == id) else { return false };
        r.mail = if service.is_empty() { "none" } else { service }.into();
        self.dirty = true;
        true
    }

    /// Setter eller fjerner (tom) låsen. Området er åpent etterpå, for brukeren har nettopp vist at det er deres.
    pub fn set_lock(&mut self, id: u32, lock: &str) -> bool {
        let Some(r) = self.settings.rooms.iter_mut().find(|r| r.id == id) else { return false };
        (r.lock, r.tries, r.tried) = (lock.into(), 0, 0);
        self.shut.remove(&id);
        self.dirty = true;
        true
    }

    pub fn touch(&mut self) {
        self.dirty = true;
    }

    /// Filene som må skrives, hvis noe er endret.
    pub fn save(&mut self) -> Option<serde_json::Value> {
        std::mem::take(&mut self.dirty).then(|| serde_json::json!({
            "settings.json": self.settings, "bookmarks.json": self.bookmarks, "history.json": self.history.iter().filter(|p| p.room != SECRET).collect::<Vec<_>>(),
        }))
    }

    /// Standardinnstillinger. Brukerens egne lister og tellere beholdes.
    pub fn reset(&mut self) {
        let s = &mut self.settings;
        let old = std::mem::take(s);
        s.my_filters = old.my_filters;
        s.allow = old.allow;
        s.keep = old.keep;
        s.not_keep = old.not_keep;
        s.logins = old.logins;
        s.fingerprint_off = old.fingerprint_off;
        s.total_blocked = old.total_blocked;
        s.window = old.window;
        s.rooms = old.rooms;
        s.welcomed = old.welcomed;
        s.mail_told = old.mail_told;
        s.start_link_list = old.start_link_list;
        s.start_text = old.start_text;
        self.dirty = true;
    }

    /// Historikken i dette arbeidsområdet, eldst først.
    pub fn seen(&self) -> impl DoubleEndedIterator<Item = &Page> {
        self.history.iter().filter(|p| p.room == self.room)
    }

    /// Historikken brukeren kan få se. Er området låst, er den tom.
    pub fn visible(&self) -> impl DoubleEndedIterator<Item = &Page> {
        let open = !self.shut.contains(&self.room);
        self.seen().filter(move |_| open)
    }

    /// Området bokmerkene hører til. Fra inkognito er det området brukeren kom fra.
    fn mark_room(&self) -> u32 {
        if self.room == SECRET { self.base } else { self.room }
    }

    /// Bokmerkene i dette arbeidsområdet. Er det låst, er de skjult, også for inkognito.
    pub fn marks(&self) -> impl DoubleEndedIterator<Item = &Page> {
        let room = self.mark_room();
        let open = !self.shut.contains(&room);
        self.bookmarks.iter().filter(move |p| open && p.room == room)
    }

    /// Plassen i hele listen til bokmerke nummer `i` i dette arbeidsområdet.
    fn mark_at(&self, i: usize) -> Option<usize> {
        let room = self.mark_room();
        self.bookmarks.iter().enumerate().filter(|(_, p)| p.room == room).nth(i).map(|x| x.0)
    }

    pub fn move_mark(&mut self, from: usize, to: usize) {
        if let (Some(a), Some(b)) = (self.mark_at(from), self.mark_at(to)) {
            let p = self.bookmarks.remove(a);
            self.bookmarks.insert(b, p);
            self.dirty = true;
        }
    }

    pub fn delete_mark(&mut self, i: usize) {
        if let Some(a) = self.mark_at(i) {
            self.bookmarks.remove(a);
            self.dirty = true;
        }
    }

    /// Sletter en mappe med alt i, også undermappene.
    pub fn delete_folder(&mut self, folder: &str) {
        let (room, below) = (self.mark_room(), format!("{folder}/"));
        self.bookmarks.retain(|p| p.room != room || folder.is_empty() || p.folder != folder && !p.folder.starts_with(&below));
        self.dirty = true;
    }

    /// Legger til bokmerker fra en annen nettleser. Gir antallet som var nye.
    pub fn import(&mut self, pages: Vec<Page>) -> usize {
        let mut known: std::collections::HashSet<String> = self.marks().map(|p| p.url.clone()).collect();
        let (before, room) = (self.bookmarks.len(), self.mark_room());
        for p in pages {
            if (p.url.starts_with("https://") || p.url.starts_with("http://")) && p.url.len() < 4000 && known.insert(p.url.clone()) {
                let title = p.title.chars().take(300).collect();
                let folder = p.folder.split('/').map(str::trim).filter(|f| !f.is_empty()).collect::<Vec<_>>().join("/").chars().take(300).collect();
                self.bookmarks.push(Page { url: p.url, title, folder, room, ..Default::default() });
            }
        }
        self.dirty = true;
        self.bookmarks.len() - before
    }

    /// Nytt arbeidsområde. Nummeret kan ikke være brukt før, for data på disken er merket med det.
    pub fn add_room(&mut self, id: u32, name: &str, color: &str) -> bool {
        if id == 0 || id >= MAIL || self.settings.rooms.len() >= 20 || self.settings.rooms.iter().any(|r| r.id == id) {
            return false;
        }
        self.settings.rooms.push(Room { id, name: name.into(), color: color.into(), ..Default::default() });
        self.settings.tidy();
        self.dirty = true;
        true
    }

    /// Fjerner arbeidsområdet med bokmerker og historikk. Det siste kan ikke fjernes.
    pub fn remove_room(&mut self, id: u32) -> bool {
        if self.settings.rooms.len() < 2 || !self.settings.rooms.iter().any(|r| r.id == id) {
            return false;
        }
        self.settings.rooms.retain(|r| r.id != id);
        self.shut.remove(&id);
        self.bookmarks.retain(|p| p.room != id);
        self.history.retain(|p| p.room != id);
        self.dirty = true;
        true
    }

    pub fn visit(&mut self, url: &str, title: &str, time: u64) {
        let room = self.room;
        self.history.retain(|p| p.room != room || p.url != url);
        self.history.push(Page { url: url.into(), title: title.into(), time, room, ..Default::default() });
        if self.seen().count() > MAX_HISTORY {
            if let Some(i) = self.history.iter().position(|p| p.room == room) {
                self.history.remove(i);
            }
        }
        self.dirty = true;
    }

    pub fn retitle(&mut self, url: &str, title: &str) {
        let room = self.room;
        if let Some(p) = self.history.iter_mut().rev().take(40).find(|p| p.room == room && p.url == url) {
            p.title = title.into();
            self.dirty = true;
        }
    }

    pub fn toggle_bookmark(&mut self, url: &str, title: &str) {
        let (n, room) = (self.bookmarks.len(), self.mark_room());
        self.bookmarks.retain(|b| b.room != room || b.url != url);
        if self.bookmarks.len() == n {
            self.bookmarks.push(Page { url: url.into(), title: title.into(), room, ..Default::default() });
        }
        self.dirty = true;
    }

    pub fn is_bookmarked(&self, url: &str) -> bool {
        self.marks().any(|b| b.url == url)
    }

    /// Fullfører det brukeren skriver i adressefeltet ut fra bokmerker og historikk.
    pub fn complete(&self, typed: &str) -> Option<String> {
        if typed.len() < 2 || typed.contains(' ') {
            return None;
        }
        let low = typed.to_lowercase();
        self.marks().chain(self.visible().rev()).find_map(|p| {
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
        let marks = self.marks().map(|p| (p, true));
        let mut out: Vec<(i32, Page, bool)> = marks
            .chain(self.visible().rev().map(|p| (p, false)))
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
    fn mail_in_each_room() {
        let mut s = Store::open("", "", "");
        assert!(s.mail().is_empty() && s.settings.mail_notify && s.add_room(5, "Jobb", ""));
        assert!(s.set_mail("gmail") && s.mail() == "gmail");
        s.room = 5;
        assert!(s.mail().is_empty(), "et annet område har sin egen");
        assert!(s.set_mail("icloud") && !s.set_mail("https://ond.test") && s.mail() == "icloud", "bare de tre kjente tjenestene");
        assert!(s.set_mail("") && s.mail().is_empty() && s.rooms()[1]["mail_off"] == true && s.rooms()[1]["mail"] == "" && s.set_mail("icloud"));
        s.base = 5;
        s.room = SECRET;
        assert!(s.mail() == "icloud", "inkognito bruker området brukeren kom fra");
        s.set_lock(5, "pin x");
        s.shut.insert(5);
        assert!(s.mail().is_empty() && !s.set_mail("") && s.settings.rooms[1].mail == "icloud", "låsen gjelder også e-posten");
        assert!(!s.settings.set("mail", "gmail".into()) && !s.settings.set("mail_told", true.into()));
        assert!(!s.add_room(MAIL, "E-post", ""), "nummeret til panelet kan ikke bli et arbeidsområde");
    }

    #[test]
    fn mail_from_018_stays_in_the_first_room() {
        let mut s = Store::open(r#"{"mail":"outlook","rooms":[{"id":0,"name":"Privat"},{"id":5,"name":"Jobb"}]}"#, "", "");
        let of = |s: &Store| s.settings.rooms.iter().map(|r| (r.mail.clone(), r.mail_shared)).collect::<Vec<_>>();
        assert_eq!(of(&s), [("outlook".into(), true), (String::new(), false)]);
        s.touch();
        let again = Store::open(&s.save().unwrap()["settings.json"].to_string(), "", "");
        assert_eq!(of(&again), of(&s), "det skjer bare én gang");
    }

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
    fn reads_older_files() {
        let s = session(r#"{"tabs":[{"url":"https://vern.localhost/start","title":""},{"url":"https://nattugle.localhost/settings","title":""}],"active":0}"#);
        assert_eq!((s.tabs[0].page.url.as_str(), s.tabs[1].page.url.as_str()), (crate::pages::START, crate::pages::SETTINGS));
        assert!(session("{ødelagt").tabs.is_empty());
        let s = Store::open(r##"{"smartscreen":true,"accent":"#ff0000"}"##, "[]", "");
        assert_eq!(s.settings.accent, "#ff0000");
        // Én verdi av feil type skal ikke ta med seg resten.
        let s = Store::open(r##"{"accent":"#ff0000","density":"stor","allow":["a.no"],"finnes_ikke":1,"rooms":7}"##, r#"[{"url":"https://a.no/","title":"A"},{"url":5},{"url":"https://b.no/","title":"B"}]"#, "{");
        assert!(s.settings.accent == "#ff0000" && s.settings.density == 1 && s.settings.allow.contains("a.no") && s.settings.rooms.len() == 1);
        assert!(s.bookmarks.len() == 2 && s.history.is_empty());
    }

    #[test]
    fn completion_and_bookmarks() {
        let mut s = Store::open("", "", "");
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
        let f = s.save().unwrap();
        assert!(s.save().is_none());
        let text = |k: &str| f[k].to_string();
        let mut s = Store::open(&text("settings.json"), &text("bookmarks.json"), &text("history.json"));
        assert!(s.is_bookmarked("https://a.no/") && s.history.len() == 1);
        s.toggle_bookmark("https://a.no/", "A");
        assert!(!s.is_bookmarked("https://a.no/"));
    }

    #[test]
    fn incognito_leaves_nothing() {
        let mut s = Store::open("{}", "[]", "[]");
        assert!(s.add_room(7, "Jobb", "") && !s.add_room(SECRET, "x", ""));
        s.base = 7;
        s.room = SECRET;
        s.visit("https://hemmelig.no/", "H", 1);
        assert_eq!(s.seen().count(), 1);
        s.toggle_bookmark("https://spart.no/", "S");
        let files = s.save().unwrap().to_string();
        assert!(!files.contains("hemmelig") && files.contains("spart") && !files.contains(&SECRET.to_string()));
        assert_eq!(s.marks().count(), 1);
        s.room = 7;
        assert!(s.marks().count() == 1 && s.seen().count() == 0);
    }

    #[test]
    fn rooms_are_separate() {
        let mut s = Store::open("", "", "");
        s.visit("https://hjemme.no/", "Hjemme", 1);
        s.toggle_bookmark("https://hjemme.no/", "Hjemme");
        assert!(s.add_room(7, "  Jobb   nå ", "rød") && !s.add_room(7, "x", "") && !s.add_room(0, "x", ""));
        assert_eq!((s.settings.rooms[1].name.as_str(), s.settings.rooms[1].color.as_str()), ("Jobb nå", ""));
        s.room = 7;
        assert!(s.complete("hjem").is_none() && s.suggest("hjemme", 5).is_empty() && !s.is_bookmarked("https://hjemme.no/"));
        s.toggle_bookmark("https://hjemme.no/", "Samme side her");
        let new = |u: &str, f: &str| Page { url: u.into(), title: "T".into(), folder: f.into(), ..Default::default() };
        assert_eq!(s.import(vec![new("https://a.no/", " Lister / Mat "), new("https://a.no/", ""), new("javascript:1", ""), new("https://hjemme.no/", "")]), 1);
        assert_eq!(s.marks().nth(1).unwrap().folder, "Lister/Mat");
        s.move_mark(1, 0);
        assert_eq!(s.marks().next().unwrap().url, "https://a.no/");
        s.delete_folder("Lister");
        assert_eq!(s.marks().count(), 1);
        assert!(s.remove_room(7) && !s.remove_room(0) && !s.settings.set("rooms", serde_json::json!([])));
        s.room = 0;
        assert!(s.bookmarks.len() == 1 && s.is_bookmarked("https://hjemme.no/") && s.complete("hjem").is_some());
    }

    #[test]
    fn start_page_is_kept_tidy() {
        let mut s = Store::open(r#"{"start_order":["search","x","search","clock"],"clock_size":9}"#, "", "");
        assert_eq!(s.settings.start_order, ["search", "clock", "logo", "hello", "count", "links", "marks", "note"]);
        assert_eq!(s.settings.clock_size, 3);
        let links = serde_json::json!([{"url": "https://a.no/", "title": "å".repeat(99)}, {"url": "javascript:alert(1)"}, {"url": "file:///c:/"}, {"url": "https://"}]);
        assert!(s.settings.set("start_link_list", links) && s.settings.set("start_text", "melk".into()));
        assert!(s.settings.start_link_list.len() == 1 && s.settings.start_link_list[0].title.chars().count() == 60);
        s.settings.start_wide = true;
        s.reset();
        assert!(!s.settings.start_wide && s.settings.start_text == "melk" && s.settings.start_link_list.len() == 1);
    }
}
