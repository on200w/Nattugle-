//! Hurtigtaster. Hver handling har en standardtast som brukeren kan bytte.
use std::collections::BTreeMap;

pub const ACTIONS: &[(&str, &str, &str)] = &[
    ("newtab", "Ny fane", "Ctrl+T"),
    ("secret", "Åpne inkognito", "Ctrl+Shift+N"),
    ("close", "Lukk fanen", "Ctrl+W"),
    ("reopen", "Åpne lukket fane igjen", "Ctrl+Shift+T"),
    ("next", "Neste fane", "Ctrl+Tab"),
    ("prev", "Forrige fane", "Ctrl+Shift+Tab"),
    ("nextroom", "Neste arbeidsområde", "Alt+PageDown"),
    ("prevroom", "Forrige arbeidsområde", "Alt+PageUp"),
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
    ("hide", "Skjul et element på siden", "Alt+X"),
    ("shield", "Slå blokkering av eller på for nettstedet", "Alt+B"),
    ("settings", "Innstillinger", "Ctrl+,"),
    ("fullscreen", "Fullskjerm", "F11"),
];

/// Faste ekstrataster som alltid virker, med mindre brukeren har gitt dem til noe annet.
const EXTRA: &[(&str, &str)] = &[("F5", "reload"), ("F6", "address"), ("Alt+D", "address"), ("Ctrl+F4", "close"), ("Ctrl+PageDown", "next"), ("Ctrl+PageUp", "prev")];

/// Redigeringstaster som må få virke i tekstfelt.
const RESERVED: &[&str] = &["Ctrl+A", "Ctrl+C", "Ctrl+V", "Ctrl+X", "Ctrl+Z", "Ctrl+Y", "Alt+F4"];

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

pub fn valid(c: &str) -> bool {
    normal(c) && !RESERVED.contains(&c)
}

/// Tom streng betyr at brukeren har fjernet tasten.
pub fn current<'a>(id: &str, user: &'a BTreeMap<String, String>) -> &'a str {
    user.get(id).map(|s| s.as_str()).unwrap_or_else(|| ACTIONS.iter().find(|a| a.0 == id).map_or("", |a| a.2))
}

pub fn action(c: &str, user: &BTreeMap<String, String>) -> Option<&'static str> {
    // En tast brukeren selv har valgt, går foran en standardtast som er lik.
    ACTIONS
        .iter()
        .find(|a| user.get(a.0).is_some_and(|u| u == c))
        .or_else(|| ACTIONS.iter().find(|a| a.2 == c && !user.contains_key(a.0)))
        .map(|a| a.0)
        .or_else(|| EXTRA.iter().find(|e| e.0 == c).map(|e| e.1))
}

/// Tasten slik den vises i menyer på norsk.
pub fn shown(c: &str) -> String {
    c.replace("Shift", "Skift").replace("Left", "Venstre").replace("Right", "Høyre").replace("Space", "Mellomrom")
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rebinding() {
        let mut u = BTreeMap::new();
        assert_eq!(action("Ctrl+T", &u), Some("newtab"));
        assert_eq!(action("F5", &u), Some("reload"));
        u.insert("history".into(), "Ctrl+T".into());
        assert_eq!(action("Ctrl+T", &u), Some("history"));
        assert_eq!(action("Ctrl+H", &u), None);
        u.insert("newtab".into(), "".into());
        assert_eq!(current("newtab", &u), "");
        assert_eq!(combo(0x54, true, true, false).as_deref(), Some("Ctrl+Shift+T"));
        assert!(valid("Ctrl+Shift+T") && valid("F9") && valid("Alt+,"));
        assert!(!valid("T") && !valid("Ctrl+C") && !valid("Ctrl+Alt+2") && !valid("Shift+Ctrl+T") && !valid("Ctrl+<b>"));
        for a in ACTIONS {
            assert!(valid(a.2), "{}", a.2);
        }
    }
}
