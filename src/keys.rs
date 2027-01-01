//! Hurtigtaster. Hver handling har en standardtast som brukeren kan bytte.
//!
//! «Ctrl» er hovedtasten. På Mac er det Cmd (⌘), bortsett fra sammen med Tab, der Mac også bruker Ctrl.
use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};

/// Settes ved oppstart når Nattugle kjører på en Mac.
static MAC: AtomicBool = AtomicBool::new(false);
pub fn set_mac(on: bool) {
    MAC.store(on, Ordering::Relaxed);
}
pub fn mac() -> bool {
    MAC.load(Ordering::Relaxed)
}

pub const ACTIONS: &[(&str, &str, &str)] = &[
    ("newtab", "Ny fane", "Ctrl+T"),
    ("secret", "Åpne inkognito", "Ctrl+Shift+N"),
    ("close", "Lukk fanen", "Ctrl+W"),
    ("reopen", "Åpne lukket fane igjen", "Ctrl+Shift+T"),
    ("next", "Neste fane", "Ctrl+Tab"),
    ("prev", "Forrige fane", "Ctrl+Shift+Tab"),
    ("nextroom", "Neste arbeidsområde", "Alt+PageDown"),
    ("prevroom", "Forrige arbeidsområde", "Alt+PageUp"),
    ("lock", "Lås arbeidsområdet", "Alt+L"),
    ("pin", "Legg til eller fjern favoritt", "Alt+P"),
    ("mute", "Demp eller slå på lyd i fanen", "Alt+M"),
    ("address", "Gå til adressefeltet", "Ctrl+L"),
    ("back", "Tilbake", "Alt+Left"),
    ("forward", "Frem", "Alt+Right"),
    ("reload", "Last på nytt", "Ctrl+R"),
    ("home", "Gå til startsiden", "Alt+Home"),
    ("bookmark", "Lagre eller fjern bokmerke", "Ctrl+D"),
    ("marksbar", "Vis eller skjul bokmerkelinjen", "Ctrl+Shift+B"),
    ("sidetabs", "Bytt mellom faner øverst og på siden", "Ctrl+Shift+S"),
    ("sidehide", "Skjul fanene på siden, eller vis dem hele tiden", "Alt+S"),
    ("bookmarks", "Alle bokmerker", "Ctrl+Shift+O"),
    ("history", "Historikk", "Ctrl+H"),
    ("downloads", "Nedlastinger", "Ctrl+J"),
    ("mail", "Vis eller skjul e-post", "Alt+E"),
    ("hide", "Skjul et element på siden", "Alt+X"),
    ("shield", "Slå blokkering av eller på for nettstedet", "Alt+B"),
    ("settings", "Innstillinger", "Ctrl+,"),
    ("fullscreen", "Fullskjerm", "F11"),
];

/// På Mac er noen av standardtastene opptatt av systemet eller finnes ikke på tastaturet.
const MAC_KEYS: &[(&str, &str)] = &[("back", "Ctrl+Left"), ("forward", "Ctrl+Right"), ("home", "Ctrl+Shift+H"), ("history", "Ctrl+Y"), ("fullscreen", "Ctrl+Shift+F")];

/// Handlingene med tastene som er standard på denne maskinen.
pub fn actions(mac: bool) -> impl Iterator<Item = (&'static str, &'static str, &'static str)> {
    ACTIONS.iter().map(move |a| (a.0, a.1, MAC_KEYS.iter().find(|k| mac && k.0 == a.0).map_or(a.2, |k| k.1)))
}

/// Faste ekstrataster som alltid virker, med mindre brukeren har gitt dem til noe annet.
const EXTRA: &[(&str, &str)] = &[("F5", "reload"), ("F6", "address"), ("Alt+D", "address"), ("Ctrl+F4", "close"), ("Ctrl+PageDown", "next"), ("Ctrl+PageUp", "prev")];

/// Redigeringstaster som må få virke i tekstfelt.
const RESERVED: &[&str] = &["Ctrl+A", "Ctrl+C", "Ctrl+V", "Ctrl+X", "Ctrl+Z", "Ctrl+Y", "Alt+F4"];
const MAC_RESERVED: &[&str] = &["Ctrl+A", "Ctrl+C", "Ctrl+V", "Ctrl+X", "Ctrl+Z", "Ctrl+Shift+Z", "Ctrl+Q", "Ctrl+H", "Ctrl+M"];

pub fn key_name(vk: u16) -> Option<String> {
    Some(match vk {
        0x30..=0x39 | 0x41..=0x5a => (vk as u8 as char).to_string(),
        0x70..=0x7b => format!("F{}", vk - 0x6f),
        0x09 => "Tab".into(),
        0x20 => "Space".into(),
        0x21 => "PageUp".into(),
        0x22 => "PageDown".into(),
        0x23 => "End".into(),
        0x24 => "Home".into(),
        0x25 => "Left".into(),
        0x26 => "Up".into(),
        0x27 => "Right".into(),
        0x28 => "Down".into(),
        0xbc => ",".into(),
        0xbe => ".".into(),
        _ => return None,
    })
}

pub fn combo(vk: u16, ctrl: bool, shift: bool, alt: bool) -> Option<String> {
    let k = key_name(vk)?;
    Some(format!("{}{}{}{k}", if ctrl { "Ctrl+" } else { "" }, if alt { "Alt+" } else { "" }, if shift { "Shift+" } else { "" }))
}

fn normal(c: &str) -> bool {
    // Skriv rekkefølgen likt overalt: Ctrl, Alt, Shift, tast.
    let (mods, key) = c.rsplit_once('+').map_or(("", c), |(m, k)| (m, k));
    let known = (0u16..256).filter_map(key_name).any(|k| k == key);
    let f_key = key.len() > 1 && key.starts_with('F') && key[1..].parse::<u8>().is_ok();
    // AltGr sendes som Ctrl+Alt og brukes til å skrive @, { og lignende.
    known && ["Ctrl", "Alt", "Ctrl+Shift", "Alt+Shift"].contains(&mods) || f_key && (mods.is_empty() || mods == "Shift")
}

pub fn valid(c: &str, mac: bool) -> bool {
    normal(c) && !(if mac { MAC_RESERVED } else { RESERVED }).contains(&c)
}

/// Tom streng betyr at brukeren har fjernet tasten.
pub fn current<'a>(id: &str, user: &'a BTreeMap<String, String>, mac: bool) -> &'a str {
    user.get(id).map(|s| s.as_str()).unwrap_or_else(|| actions(mac).find(|a| a.0 == id).map_or("", |a| a.2))
}

pub fn action(c: &str, user: &BTreeMap<String, String>, mac: bool) -> Option<&'static str> {
    // En tast brukeren selv har valgt, går foran en standardtast som er lik.
    actions(mac)
        .find(|a| user.get(a.0).is_some_and(|u| u == c))
        .or_else(|| actions(mac).find(|a| a.2 == c && !user.contains_key(a.0)))
        .map(|a| a.0)
        // Alt lager tegn på Mac, så der er det ingen skjulte Alt-taster.
        .or_else(|| EXTRA.iter().find(|e| e.0 == c && !(mac && c.starts_with("Alt"))).map(|e| e.1))
}

/// Tasten slik den vises i menyer på norsk, eller med tegnene Mac bruker.
/// Som `shown`, men med tastene på engelsk når Nattugle er det.
pub fn shown_in(c: &str, mac: bool, english: bool) -> String {
    match (english, mac) {
        (true, false) => c.into(),
        (true, true) => shown(c, true).replace("Mellomrom", "Space"),
        _ => shown(c, mac),
    }
}

pub fn shown(c: &str, mac: bool) -> String {
    if mac {
        let (mods, key) = c.rsplit_once('+').unwrap_or(("", c));
        let sign = |name: &str, s: &'static str| if mods.split('+').any(|m| m == name) { s } else { "" };
        let key = match key {
            "Left" => "←",
            "Right" => "→",
            "Up" => "↑",
            "Down" => "↓",
            "Space" => "Mellomrom",
            k => k,
        };
        let tab = key == "Tab";
        return [sign("Ctrl", if tab { "⌃" } else { "" }), sign("Alt", "⌥"), sign("Shift", "⇧"), sign("Ctrl", if tab { "" } else { "⌘" }), key].concat();
    }
    c.replace("Shift", "Skift").replace("Left", "Venstre").replace("Right", "Høyre").replace("Space", "Mellomrom")
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn mac_keys() {
        let mut u = BTreeMap::new();
        assert_eq!((action("Ctrl+Y", &u, true), action("Ctrl+H", &u, true), action("Alt+Left", &u, true)), (Some("history"), None, None));
        assert_eq!((action("Ctrl+T", &u, true), action("Ctrl+Tab", &u, true), action("Alt+D", &u, true)), (Some("newtab"), Some("next"), None));
        assert_eq!((shown("Ctrl+Shift+T", true), shown("Ctrl+Shift+Tab", true), shown("Alt+Left", true), shown("F5", true)), ("⇧⌘T".into(), "⌃⇧Tab".into(), "⌥←".into(), "F5".into()));
        assert!(valid("Ctrl+Y", true) && !valid("Ctrl+Q", true) && !valid("Ctrl+H", true));
        for a in actions(true) {
            assert!(valid(a.2, true), "{}", a.2);
            assert_eq!(actions(true).filter(|b| b.2 == a.2).count(), 1, "{}", a.2);
        }
        u.insert("back".into(), "F9".into());
        assert_eq!((action("Ctrl+Left", &u, true), current("back", &u, true)), (None, "F9"));
    }
    #[test]
    fn rebinding() {
        let mut u = BTreeMap::new();
        assert_eq!(action("Ctrl+T", &u, false), Some("newtab"));
        assert_eq!(action("F5", &u, false), Some("reload"));
        u.insert("history".into(), "Ctrl+T".into());
        assert_eq!(action("Ctrl+T", &u, false), Some("history"));
        assert_eq!(action("Ctrl+H", &u, false), None);
        u.insert("newtab".into(), "".into());
        assert_eq!(current("newtab", &u, false), "");
        assert_eq!(combo(0x54, true, true, false).as_deref(), Some("Ctrl+Shift+T"));
        assert!(valid("Ctrl+Shift+T", false) && valid("F9", false) && valid("Alt+,", false));
        assert!(!valid("T", false) && !valid("Ctrl+C", false) && !valid("Ctrl+Alt+2", false) && !valid("Shift+Ctrl+T", false) && !valid("Ctrl+<b>", false));
        for a in ACTIONS {
            assert!(valid(a.2, false), "{}", a.2);
        }
    }
}
