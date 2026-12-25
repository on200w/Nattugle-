//! Svindelvern: kjente svindeladresser, og adresser som etterligner kjente merker.
//! Listen lagres som sorterte 64-bits tall, så over hundre tusen adresser bare tar rundt 1 MB.
use std::{fs, path::Path};

fn hash(s: &str) -> u64 {
    s.bytes().fold(0xcbf29ce484222325, |h, b| (h ^ b as u64).wrapping_mul(0x100000001b3))
}

/// Plukker vertsnavnene ut av regler på formen `||navn^`.
pub fn build(texts: &[String], out: &Path) -> std::io::Result<()> {
    let mut v: Vec<u64> = texts
        .iter()
        .flat_map(|t| t.lines())
        .filter_map(|l| l.trim().strip_prefix("||")?.strip_suffix('^'))
        .filter(|d| d.contains('.') && !d.contains(['/', '*']))
        .map(hash)
        .collect();
    v.sort_unstable();
    v.dedup();
    let tmp = out.with_extension("tmp");
    fs::write(&tmp, v.iter().flat_map(|h| h.to_le_bytes()).collect::<Vec<u8>>())?;
    fs::rename(tmp, out)
}

pub struct ScamList(Vec<u64>);

impl ScamList {
    pub fn load(path: &Path) -> Option<ScamList> {
        let b = fs::read(path).ok()?;
        Some(ScamList(b.chunks_exact(8).map(|c| u64::from_le_bytes(c.try_into().unwrap())).collect()))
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
    b("Storebrand", "storebrand", true, &["storebrand.no", "storebrand.com"]),
    b("Klarna", "klarna", false, &["klarna.com", "klarna.no"]),
    b("Skatteetaten", "skatteetaten", true, &["skatteetaten.no"]),
    b("NAV", "nav", false, &["nav.no"]),
    b("Altinn", "altinn", false, &["altinn.no"]),
    b("Helsenorge", "helsenorge", true, &["helsenorge.no"]),
    b("Lånekassen", "lanekassen", true, &["lanekassen.no"]),
    b("Politiet", "politiet", true, &["politiet.no"]),
    b("Statens vegvesen", "vegvesen", true, &["vegvesen.no"]),
    b("AutoPASS", "autopass", true, &["autopass.no"]),
    b("Telenor", "telenor", true, &["telenor.no", "telenor.com", "telenor.se", "telenor.dk"]),
    b("Telia", "telia", false, &["telia.no", "telia.com", "telia.se", "teliacompany.com"]),
    b("FINN.no", "finn", false, &["finn.no"]),
    b("Elkjøp", "elkjop", false, &["elkjop.no"]),
    b("PayPal", "paypal", true, &["paypal.com", "paypal.me"]),
    b("Microsoft", "microsoft", true, &["microsoft.com", "microsoftonline.com", "live.com", "office.com"]),
    b("Apple", "apple", false, &["apple.com", "icloud.com"]),
    b("Google", "google", false, &["google.com", "google.no", "youtube.com"]),
    b("Netflix", "netflix", true, &["netflix.com"]),
    b("Facebook", "facebook", true, &["facebook.com", "fb.com"]),
    b("Instagram", "instagram", true, &["instagram.com"]),
    b("Amazon", "amazon", false, &["amazon.com", "amazon.se", "amazon.de", "amazon.co.uk"]),
    b("Steam", "steamcommunity", true, &["steamcommunity.com", "steampowered.com"]),
    b("Discord", "discord", false, &["discord.com", "discord.gg"]),
];

/// Ord svindlere setter sammen med et merkenavn.
const BAIT: &[&str] = &[
    "account", "bank", "betal", "betaling", "bekreft", "billing", "gebyr", "gift", "gratis", "help", "hjelp", "id", "innlogging", "konto",
    "kunde", "kundeservice", "levering", "login", "logginn", "nitro", "no", "norge", "oppdater", "pakke", "pay", "payment", "premie",
    "refund", "refusjon", "retur", "secure", "security", "sikker", "sikkerhet", "signin", "sporing", "support", "toll", "track",
    "tracking", "update", "varsel", "verify", "verifisering",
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

/// Merket adressen utgir seg for å være, hvis den ligner uten å tilhøre det.
pub fn impersonates(host: &str) -> Option<&'static Brand> {
    let host = host.trim_end_matches('.').to_lowercase();
    let root = root(&host).to_string();
    if BRANDS.iter().any(|b| b.official.contains(&root.as_str())) {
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
        if bone == key {
            return true;
        }
        let bait = |w: &str| BAIT.iter().any(|x| skeleton(x) == w);
        let parts: Vec<&str> = bone.split('-').filter(|p| !p.is_empty()).collect();
        if parts.contains(&key.as_str()) && parts.iter().any(|p| bait(p)) {
            return true;
        }
        // Sammenskrevet: «vippsbetaling». Korte navn finnes inni for mange vanlige ord.
        if key.len() >= 5 && (bone.strip_prefix(&key).is_some_and(|r| r.len() > 2 && bait(r)) || bone.strip_suffix(&key).is_some_and(|r| r.len() > 2 && bait(r))) {
            return true;
        }
        b.fuzzy && one_off(&label, b.key)
    })
}

/// Filtyper som kan kjøre noe på PC-en.
const RISKY: &[&str] = &[
    "apk", "appinstaller", "appx", "bat", "chm", "cmd", "com", "cpl", "dll", "docm", "exe", "gadget", "hta", "img", "iso", "jar", "js", "jse",
    "lnk", "msc", "msi", "msix", "msp", "pif", "pptm", "ps1", "reg", "scf", "scr", "url", "vbe", "vbs", "vhd", "vhdx", "wsf", "wsh", "xlam", "xlsm",
];
const HARMLESS: &[&str] = &["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "jpg", "jpeg", "png", "gif", "txt", "mp3", "mp4", "zip", "csv"];

#[derive(PartialEq, Debug)]
pub enum FileRisk {
    None,
    Program,
    /// Navnet later som om filen er noe annet, som `faktura.pdf.exe`.
    Disguised,
}

pub fn file_risk(name: &str) -> FileRisk {
    // Usynlige tegn som snur leseretningen brukes til å skjule endelsen.
    let tricky = name.chars().any(|c| matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}' | '\u{200e}' | '\u{200f}'));
    let low = name.trim_end_matches(['.', ' ']).to_lowercase();
    let mut parts = low.rsplit('.');
    let (ext, before) = (parts.next().unwrap_or("").trim().to_string(), parts.next().unwrap_or("").trim());
    if !low.contains('.') || !RISKY.contains(&ext.as_str()) {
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
        ] {
            assert_eq!(who(h), Some(n), "{h}");
        }
        for h in [
            "vipps.no", "www.posten.no", "nettbank.dnb.no", "login.microsoftonline.com", "apple.stackexchange.com", "amazon.fr", "google.de",
            "postensrestaurant.no", "posteo.de", "nav.com", "navigasjon.no", "finnair.com", "finn-fisk.no", "telenorarena.no", "github.com",
            "brage.nav.no", "discordapp.com", "klarnakonsern.no", "dnbeiendom.no", "apple-juice.com", "nrk.no", "vg.no", "bringebaer.no",
            "applebees.com", "googleusercontent.com", "nordealiv.no", "localhost", "192.168.1.1", "aftenposten.no", "finn.com", "translate.google.com",
        ] {
            assert_eq!(who(h), None, "{h}");
        }
    }

    #[test]
    fn list_and_root() {
        let p = std::env::temp_dir().join(format!("nattugle-scam-{}", std::process::id()));
        build(&["! x\n||ond.no^\n||a.b.com^\n||c.no/sti^".into()], &p).unwrap();
        let l = ScamList::load(&p).unwrap();
        assert!(l.contains("ond.no") && l.contains("www.ond.no") && l.contains("a.b.com"));
        assert!(!l.contains("b.com") && !l.contains("tond.no") && !l.contains("no") && !l.contains("c.no"));
        fs::remove_file(p).unwrap();
        assert_eq!((root("nettbank.dnb.no"), root("a.b.co.uk"), root("localhost")), ("dnb.no", "b.co.uk", "localhost"));
    }

    #[test]
    fn downloads() {
        for f in ["faktura.pdf.exe", "bilde.jpg.scr", "Faktura.PDF .exe", "cv\u{202e}fdp.exe", "a.pdf              .exe"] {
            assert_eq!(file_risk(f), FileRisk::Disguised, "{f}");
        }
        assert_eq!(file_risk("VSCodeSetup-x64-1.99.0.exe"), FileRisk::Program);
        for f in ["bilde.png", "faktura.pdf", "exe", "arkiv.tar.gz", "bok.zip"] {
            assert_eq!(file_risk(f), FileRisk::None, "{f}");
        }
    }
}
