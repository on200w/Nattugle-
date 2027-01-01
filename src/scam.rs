//! Svindelvern: kjente svindeladresser, og adresser som etterligner kjente merker.
//! Listen lagres som sorterte 64-bits tall, så over hundre tusen adresser bare tar rundt 1 MB.

fn hash(s: &str) -> u64 {
    s.bytes().fold(0xcbf29ce484222325, |h, b| (h ^ b as u64).wrapping_mul(0x100000001b3))
}

/// Plukker vertsnavnene ut av regler på formen `||navn^`.
pub fn build(texts: &[String]) -> Vec<u8> {
    let mut v: Vec<u64> = texts
        .iter()
        .flat_map(|t| t.lines())
        .filter_map(|l| l.trim().strip_prefix("||")?.strip_suffix('^'))
        .filter(|d| d.contains('.') && !d.contains(['/', '*']))
        .map(hash)
        .collect();
    v.sort_unstable();
    v.dedup();
    v.iter().flat_map(|h| h.to_le_bytes()).collect()
}

pub struct ScamList(Vec<u64>);

impl ScamList {
    pub fn load(b: &[u8]) -> ScamList {
        ScamList(b.chunks_exact(8).map(|c| u64::from_le_bytes(c.try_into().unwrap())).collect())
    }

    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    /// Står adressen, eller et domene over den, på listen?
    pub fn contains(&self, host: &str) -> bool {
        let mut h = host;
        while h.contains('.') {
            if self.0.binary_search(&hash(h)).is_ok() {
                return true;
            }
            h = h.split_once('.').map_or("", |x| x.1);
        }
        false
    }
}

/// Domenet noen faktisk eier: `nettbank.dnb.no` gir `dnb.no`, `a.b.co.uk` gir `b.co.uk`.
pub fn root(host: &str) -> &str {
    let Ok(name) = addr::parse_domain_name(host) else { return host };
    let Some(r) = name.root() else { return host };
    &host[host.len() - r.len().min(host.len())..]
}

pub struct Brand {
    pub name: &'static str,
    /// Den første adressen er den vi viser vei til.
    pub official: &'static [&'static str],
    key: &'static str,
    /// Navnet er langt og særpreget nok til at én feil bokstav er mistenkelig.
    fuzzy: bool,
}

const fn b(name: &'static str, key: &'static str, fuzzy: bool, official: &'static [&'static str]) -> Brand {
    Brand { name, key, fuzzy, official }
}

pub static BRANDS: &[Brand] = &[
    b("Vipps", "vipps", false, &["vipps.no", "vippsmobilepay.com"]),
    b("BankID", "bankid", false, &["bankid.no", "bankid.com"]),
    b("Posten", "posten", false, &["posten.no", "postennorge.no", "postenbring.no"]),
    b("Bring", "bring", false, &["bring.no", "bring.com", "bring.se", "bring.dk"]),
    b("PostNord", "postnord", true, &["postnord.no", "postnord.com", "postnord.se", "postnord.dk"]),
    b("Digipost", "digipost", true, &["digipost.no"]),
    b("HeltHjem", "helthjem", true, &["helthjem.no"]),
    b("DHL", "dhl", false, &["dhl.com", "dhl.no", "dhl.de"]),
    b("DNB", "dnb", false, &["dnb.no"]),
    b("SpareBank 1", "sparebank1", true, &["sparebank1.no"]),
    b("Nordea", "nordea", false, &["nordea.no", "nordea.com", "nordea.se", "nordea.fi", "nordea.dk"]),
    b("Handelsbanken", "handelsbanken", true, &["handelsbanken.no", "handelsbanken.com", "handelsbanken.se"]),
    b("Sbanken", "sbanken", false, &["sbanken.no"]),
    b("Danske Bank", "danskebank", true, &["danskebank.no", "danskebank.com", "danskebank.dk", "danskebank.se", "danskebank.fi"]),
    b("Santander", "santander", true, &["santander.no", "santander.com", "santanderbank.com", "usantander.edu.pa", "santanderconsumer.no", "santanderconsumer.com", "santanderconsumer.se", "santanderconsumer.dk", "santander.co.uk", "santander.es", "santander.de"]),
    b("Eika", "eika", false, &["eika.no"]),
    b("Storebrand", "storebrand", true, &["storebrand.no", "storebrand.com"]),
    b("Klarna", "klarna", false, &["klarna.com", "klarna.no"]),
    b("Skatteetaten", "skatteetaten", true, &["skatteetaten.no"]),
    b("NAV", "nav", false, &["nav.no"]),
    b("Altinn", "altinn", false, &["altinn.no"]),
    b("Helsenorge", "helsenorge", true, &["helsenorge.no"]),
    b("Lånekassen", "lanekassen", true, &["lanekassen.no"]),
    b("Politiet", "politiet", true, &["politiet.no", "politie.nl", "politie.be"]),
    b("Statens vegvesen", "vegvesen", true, &["vegvesen.no"]),
    b("AutoPASS", "autopass", true, &["autopass.no"]),
    b("Tolletaten", "tolletaten", true, &["toll.no", "tolletaten.no"]),
    b("Ruter", "ruter", false, &["ruter.no"]),
    b("Vy", "vy", false, &["vy.no", "vy.se"]),
    b("Fjordkraft", "fjordkraft", true, &["fjordkraft.no"]),
    b("Telenor", "telenor", true, &["telenor.no", "telenor.com", "telenor.se", "telenor.dk"]),
    b("Telia", "telia", false, &["telia.no", "telia.com", "telia.se", "teliacompany.com"]),
    b("FINN.no", "finn", false, &["finn.no"]),
    b("Elkjøp", "elkjop", false, &["elkjop.no"]),
    b("PayPal", "paypal", true, &["paypal.com", "paypal.me"]),
    b("Microsoft", "microsoft", true, &["microsoft.com", "microsoftonline.com", "live.com", "office.com"]),
    b("Apple", "apple", false, &["apple.com", "icloud.com"]),
    b("Google", "google", false, &["google.com", "google.no", "google.ru", "youtube.com"]),
    b("Netflix", "netflix", true, &["netflix.com"]),
    b("Facebook", "facebook", true, &["facebook.com", "fb.com"]),
    b("Instagram", "instagram", true, &["instagram.com"]),
    b("Amazon", "amazon", false, &["amazon.com", "amazon.se", "amazon.de", "amazon.co.uk"]),
    b("Steam", "steamcommunity", true, &["steamcommunity.com", "steampowered.com"]),
    b("Spotify", "spotify", true, &["spotify.com", "spotify.link"]),
    b("WhatsApp", "whatsapp", true, &["whatsapp.com", "whatsapp.net", "wa.me"]),
    b("Discord", "discord", false, &["discord.com", "discord.gg"]),
];

/// Ord svindlere setter sammen med et merkenavn.
const BAIT: &[&str] = &[
    "account", "aktiver", "aktivering", "bank", "bekreft", "bekreftelse", "betal", "betaling", "billing", "fornye", "fornyelse", "gebyr", "gift",
    "gratis", "help", "hjelp", "id", "innlogging", "konto", "kunde", "kundeservice", "levering", "login", "logginn", "minside", "nitro", "no",
    "norge", "omlevering", "oppdater", "oppdatering", "pakke", "pay", "payment", "premie", "refund", "refusjon", "retur", "secure", "security",
    "sikker", "sikkerhet", "signin", "skattemelding", "sporing", "support", "toll", "track", "tracking", "update", "utlevering", "varsel",
    "verifiser", "verifisering", "verify",
];

/// Ord som også brukes av ekte sider, som «discord-bot». De teller bare sammen med norske merker som ikke er vanlige ord.
const WEAK: &[&str] = &["adresse", "app", "bot", "faktura", "skatt"];

/// Merkenavn som også er vanlige ord: «finn hjelp», «bring kaffe».
const WORDS: &[&str] = &["finn", "bring", "ruter", "vy"];

/// Det svindlere skriver rett etter de helt korte navnene: «dnbbank», «navrefusjon».
const JOINED: &[&str] = &[
    "aktivering", "bank", "bekreft", "betaling", "innlogging", "logginn", "login", "minside", "omlevering", "refusjon", "sikkerhet", "skattemelding",
    "sporing", "verifiser", "verifisering",
];

/// Toppdomener som koster lite og brukes mye til svindel.
const CHEAP: &[&str] = &["bond", "buzz", "cc", "cfd", "click", "cyou", "icu", "info", "link", "live", "lol", "monster", "online", "pw", "rest", "ru", "sbs", "shop", "site", "space", "store", "su", "top", "vip", "win", "world", "xyz"];

/// Skriver om tegn som ligner på hverandre til samme tegn.
fn skeleton(s: &str) -> String {
    let t: String = s
        .chars()
        .map(|c| match c {
            '0' | 'о' | 'ο' | 'ö' | 'ó' | 'ò' | 'ô' | 'ø' => 'o',
            '1' | 'і' | 'ı' | 'í' | 'ì' | 'ï' | 'ι' | 'l' | 'i' => 'l',
            '3' | 'е' | 'é' | 'è' | 'ê' | 'ë' | 'ε' => 'e',
            '5' | 'ѕ' | 'ś' | 'š' => 's',
            'а' | 'á' | 'à' | 'â' | 'ä' | 'å' | 'ã' | 'α' | '4' => 'a',
            'р' | 'ρ' => 'p',
            'с' | 'ç' | 'ć' => 'c',
            'ԁ' => 'd',
            'к' | 'κ' => 'k',
            'т' | 'τ' => 't',
            'ν' => 'v',
            'х' | 'χ' => 'x',
            'у' | 'ý' => 'y',
            'ñ' | 'ń' => 'n',
            c => c,
        })
        .collect();
    t.replace("rn", "m").replace("vv", "w")
}

/// Nøyaktig én bokstav byttet, lagt til, fjernet, eller to naboer i feil rekkefølge.
fn one_off(a: &str, b: &str) -> bool {
    let (a, b): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
    let same = a.iter().zip(&b).take_while(|(x, y)| x == y).count();
    let (x, y) = (&a[same..], &b[same..]);
    if x.is_empty() && y.is_empty() {
        return false;
    }
    x.get(1..) == y.get(1..) && !x.is_empty() && !y.is_empty()
        || !x.is_empty() && x[1..] == *y
        || !y.is_empty() && y[1..] == *x
        || x.len() > 1 && y.len() > 1 && x[0] == y[1] && x[1] == y[0] && x[2..] == y[2..]
}

/// Adressene til kjente merker, som BankID og Vipps. De brukes ofte inne i andre nettsteder.
pub fn is_official(root: &str) -> bool {
    BRANDS.iter().any(|b| b.official.contains(&root))
}

/// Banker der passordet ikke bør ligge i nettleseren, og BankID og Vipps.
const BANKS: &[&str] = &[
    "bankid.no", "bankid.com", "vipps.no", "vippsmobilepay.com", "dnb.no", "sparebank1.no", "sbanken.no", "skandiabanken.no", "bulder.no", "spv.no", "sor.no",
    "nordea.no", "nordea.com", "nordea.se", "nordea.fi", "nordea.dk", "handelsbanken.no", "handelsbanken.com", "handelsbanken.se",
    "danskebank.no", "danskebank.com", "danskebank.dk", "danskebank.se", "danskebank.fi", "santander.no", "santanderconsumer.no", "santander.com",
    "eika.no", "storebrand.no", "landkredittbank.no", "banknorwegian.no", "nordnet.no", "seb.se", "swedbank.se", "revolut.com", "wise.com", "n26.com",
];

pub fn is_bank(root: &str) -> bool {
    BANKS.contains(&root)
}

/// Merket adressen utgir seg for å være, hvis den ligner uten å tilhøre det.
pub fn impersonates(host: &str) -> Option<&'static Brand> {
    let host = host.trim_end_matches('.').to_lowercase();
    let root = root(&host).to_string();
    if is_official(&root) {
        return None;
    }
    let (label, tld) = root.split_once('.')?;
    let label = idna::domain_to_unicode(label).0;
    let bone = skeleton(&label);
    let last = tld.rsplit('.').next().unwrap_or(tld);
    // «posten.no.pakke-123.com»: den ekte adressen foran den falske
    let front = format!(".{}", &host[..host.len() - root.len()]);
    BRANDS.iter().find(|b| {
        if b.official.iter().any(|o| front.contains(&format!(".{o}."))) {
            return true;
        }
        let key = skeleton(b.key);
        if label == b.key {
            return CHEAP.contains(&last);
        }
        // «elka» er ikke «eika»: i korte navn må det være et tall eller et fremmed tegn før likheten er mistenkelig.
        let named = |part: &str| skeleton(part) == key && (key.len() >= 5 || part == b.key || part.chars().any(|c| !c.is_ascii_lowercase()));
        if named(&label) {
            return true;
        }
        let word = WORDS.contains(&b.key);
        let weak = !word && b.official[0].ends_with(".no");
        let has = |list: &[&str], w: &str| list.iter().any(|x| skeleton(x) == w);
        let bait = |w: &str| has(BAIT, w) || weak && has(WEAK, w);
        if label.split('-').any(named) && bone.split('-').any(bait) {
            return true;
        }
        // Sammenskrevet: «vippsbetaling». De korteste navnene finnes inni for mange vanlige ord, så der må resten være tydelig.
        if key.len() < 5 {
            return !word && [label.strip_prefix(b.key), label.strip_suffix(b.key)].into_iter().flatten().any(|r| JOINED.contains(&r));
        }
        if bone.strip_prefix(&key).is_some_and(|r| r.len() > 2 && bait(r)) || bone.strip_suffix(&key).is_some_and(|r| r.len() > 2 && bait(r)) {
            return true;
        }
        b.fuzzy && one_off(&label, b.key)
    })
}

/// Filtyper som kan kjøre noe på PC-en.
const RISKY: &[&str] = &[
    "apk", "appinstaller", "application", "appref-ms", "appx", "appxbundle", "bat", "chm", "cmd", "com", "cpl", "diagcab", "dll", "docm", "dotm",
    "exe", "gadget", "hta", "img", "inf", "iqy", "iso", "jar", "js", "jse", "library-ms", "lnk", "msc", "msi", "msix", "msixbundle", "msp", "msu",
    "one", "pif", "ppam", "ppsm", "pptm", "ps1", "psm1", "rdp", "reg", "scf", "scr", "search-ms", "settingcontent-ms", "slk", "url", "vb", "vbe",
    "vbs", "vhd", "vhdx", "ws", "wsc", "wsf", "wsh", "xlam", "xll", "xlsb", "xlsm", "xltm",
];
/// Det samme på Mac.
const MAC_RISKY: &[&str] = &[
    "action", "app", "applescript", "command", "dmg", "fileloc", "inetloc", "kext", "mobileconfig", "mpkg", "osax", "pkg", "prefpane", "scpt", "scptd", "terminal", "tool",
    "webloc", "workflow",
];
const HARMLESS: &[&str] = &["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "jpg", "jpeg", "png", "gif", "txt", "mp3", "mp4", "zip", "csv"];

#[derive(PartialEq, Debug, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum FileRisk {
    None,
    Program,
    /// Navnet later som om filen er noe annet, som `faktura.pdf.exe`.
    Disguised,
}

pub fn file_risk(name: &str, mac: bool) -> FileRisk {
    // Usynlige tegn som snur leseretningen brukes til å skjule endelsen.
    let tricky = name.chars().any(|c| matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}' | '\u{200e}' | '\u{200f}'));
    let low = name.trim_end_matches(['.', ' ']).to_lowercase();
    let mut parts = low.rsplit('.');
    let (ext, before) = (parts.next().unwrap_or("").trim().to_string(), parts.next().unwrap_or("").trim());
    if !low.contains('.') || !(RISKY.contains(&ext.as_str()) || mac && MAC_RISKY.contains(&ext.as_str())) {
        return if tricky { FileRisk::Disguised } else { FileRisk::None };
    }
    if tricky || HARMLESS.contains(&before) || low.contains("      ") { FileRisk::Disguised } else { FileRisk::Program }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lookalikes() {
        let who = |h: &str| impersonates(h).map(|b| b.name);
        for (h, n) in [
            ("vipps-betaling.com", "Vipps"), ("vippsbetaling.no", "Vipps"), ("v1pps.no", "Vipps"), ("vipps.xyz", "Vipps"),
            ("posten.no.pakke-8123.com", "Posten"), ("www.posten.no.sporing.net", "Posten"), ("posten-levering.info", "Posten"),
            ("dnb-sikkerhet.com", "DNB"), ("dnb-login.web.app", "DNB"), ("sparebankl.no", "SpareBank 1"), ("skatteeteten.no", "Skatteetaten"),
            ("rnicrosoft.com", "Microsoft"), ("paypa1.com", "PayPal"), ("xn--pypal-4ve.com", "PayPal"), ("netfliix.com", "Netflix"),
            ("nav-refusjon.top", "NAV"), ("stearncommunity.com", "Steam"), ("steamcommunlty.com", "Steam"), ("bankid-oppdater.no", "BankID"),
            ("posten-omlevering.com", "Posten"), ("minside-posten.com", "Posten"), ("bankid-aktivering.com", "BankID"), ("bankid-fornyelse.com", "BankID"),
            ("vipps-verifiser.com", "Vipps"), ("skatteetaten-skattemelding.com", "Skatteetaten"), ("altinn-minside.com", "Altinn"),
            ("autopass-faktura.com", "AutoPASS"), ("dnbbank.com", "DNB"), ("navrefusjon.com", "NAV"), ("minsidenav.com", "NAV"), ("vegvesen-bot.com", "Statens vegvesen"),
            ("posten-app.com", "Posten"), ("posten-adresse.com", "Posten"), ("sbanken-login.com", "Sbanken"), ("danskebank-sikkerhet.com", "Danske Bank"),
            ("santander-innlogging.com", "Santander"), ("eika-innlogging.com", "Eika"), ("e1ka.no", "Eika"), ("tolletaten-gebyr.com", "Tolletaten"),
            ("fjordkraft-refusjon.com", "Fjordkraft"), ("ruter-refusjon.com", "Ruter"), ("vy-refusjon.com", "Vy"), ("spotify-payment.com", "Spotify"),
            ("whatsapp-verify.com", "WhatsApp"),
        ] {
            assert_eq!(who(h), Some(n), "{h}");
        }
        for h in [
            "vipps.no", "www.posten.no", "nettbank.dnb.no", "login.microsoftonline.com", "apple.stackexchange.com", "amazon.fr", "google.de",
            "postensrestaurant.no", "posteo.de", "nav.com", "navigasjon.no", "finnair.com", "finn-fisk.no", "telenorarena.no", "github.com",
            "brage.nav.no", "discordapp.com", "klarnakonsern.no", "dnbeiendom.no", "apple-juice.com", "nrk.no", "vg.no", "bringebaer.no",
            "applebees.com", "googleusercontent.com", "nordealiv.no", "localhost", "192.168.1.1", "aftenposten.no", "finn.com", "translate.google.com",
            // Ekte sider, og vanlige ord, som ligger nær merkene og lokkeordene.
            "elka.no", "elka.com", "dhi.com", "erika.no", "banken.no", "skandiabanken.no", "shopify.com", "router.com", "discord-bot.com", "whatsapp-bot.com",
            "finn-app.no", "finnhjelp.no", "finnbank.no", "bring-app.com", "navigator.no", "navneskilt.no", "navyapp.com", "vyapp.com", "utsikt-vy.no", "ruter.se",
            "sandnesposten.no", "bergensposten.no", "eikabygg.no", "toll.no", "www.vy.no", "www.sbanken.no", "open.spotify.com", "web.whatsapp.com", "santanderconsumer.no",
            "danskebank.dk", "santanderbank.com", "usantander.edu.pa", "politie.nl", "minside.no", "faktura.no", "verifiser.no", "skattemelding.no", "robot.no", "tolldeklarasjon.no", "adresse.no",
            "dnbnyheter.no", "eiendomsmeglervest.no", "sparebanken.no", "ruteplan.no", "bot.no", "telenorarena.no",
        ] {
            assert_eq!(who(h), None, "{h}");
        }
    }

    #[test]
    fn list_and_root() {
        let l = ScamList::load(&build(&["! x\n||ond.no^\n||a.b.com^\n||c.no/sti^".into()]));
        assert!(l.contains("ond.no") && l.contains("www.ond.no") && l.contains("a.b.com"));
        assert!(!l.contains("b.com") && !l.contains("tond.no") && !l.contains("no") && !l.contains("c.no"));
        assert_eq!((root("nettbank.dnb.no"), root("a.b.co.uk"), root("localhost")), ("dnb.no", "b.co.uk", "localhost"));
    }

    #[test]
    fn downloads() {
        for f in ["faktura.pdf.exe", "bilde.jpg.scr", "Faktura.PDF .exe", "cv\u{202e}fdp.exe", "faktura.pdf.xll", "kvittering.pdf.settingcontent-ms", "a.pdf              .exe"] {
            assert_eq!(file_risk(f, false), FileRisk::Disguised, "{f}");
        }
        for f in ["VSCodeSetup-x64-1.99.0.exe", "tillegg.xll", "app.msixbundle", "app.appxbundle", "oppsett.application", "a.wsc", "a.library-ms", "a.diagcab", "a.psm1", "notat.one", "ark.xlsb", "pc.rdp"] {
            assert_eq!(file_risk(f, false), FileRisk::Program, "{f}");
        }
        for f in ["bilde.png", "faktura.pdf", "exe", "arkiv.tar.gz", "bok.zip"] {
            assert_eq!(file_risk(f, false), FileRisk::None, "{f}");
        }
    }
}
