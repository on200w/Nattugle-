//! Fargene. Alt utledes av en grunnfarge og en uthevingsfarge, slik at teksten alltid kan leses.
#[derive(Clone, Copy, PartialEq)]
pub struct Theme {
    pub dark: bool,
    pub strip: u32,
    pub bar: u32,
    pub field: u32,
    pub hover: u32,
    pub text: u32,
    pub dim: u32,
    pub accent: u32,
}

pub const DARK: Theme = Theme { dark: true, strip: 0x1b1e23, bar: 0x2a2e35, field: 0x1b1e23, hover: 0x3a3f48, text: 0xe8eaed, dim: 0xa8afb8, accent: 0x5fd39c };
pub const LIGHT: Theme = Theme { dark: false, strip: 0xdfe3e8, bar: 0xffffff, field: 0xeef1f4, hover: 0xd3d8de, text: 0x1f2328, dim: 0x5c6570, accent: 0x1a7f4e };

pub fn mix(a: u32, b: u32, t: f32) -> u32 {
    let ch = |s: u32| {
        let (x, y) = ((a >> s & 0xff) as f32, (b >> s & 0xff) as f32);
        ((x + (y - x) * t).round() as u32) << s
    };
    ch(16) | ch(8) | ch(0)
}

fn luminance(c: u32) -> f32 {
    let f = |s: u32| {
        let v = (c >> s & 0xff) as f32 / 255.0;
        if v <= 0.03928 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) }
    };
    0.2126 * f(16) + 0.7152 * f(8) + 0.0722 * f(0)
}

fn contrast(a: u32, b: u32) -> f32 {
    let (x, y) = (luminance(a), luminance(b));
    (x.max(y) + 0.05) / (x.min(y) + 0.05)
}

/// Lager hele fargesettet. Med egen grunnfarge avgjør den om teksten blir lys eller mørk.
pub fn theme(dark: bool, base: Option<u32>, accent: Option<u32>) -> Theme {
    let mut t = if dark { DARK } else { LIGHT };
    if let Some(b) = base {
        t.dark = contrast(b, 0xffffff) > contrast(b, 0x000000);
        let text = if t.dark { 0xf1f3f5 } else { 0x1a1d21 };
        t.strip = b;
        t.bar = mix(b, 0xffffff, if t.dark { 0.08 } else { 0.5 });
        t.field = if t.dark { mix(b, 0, 0.25) } else { mix(b, 0xffffff, 0.8) };
        t.hover = mix(t.bar, text, 0.14);
        t.text = text;
        t.dim = mix(text, t.bar, 0.3);
        t.accent = if t.dark { DARK.accent } else { LIGHT.accent };
    }
    if let Some(a) = accent {
        t.accent = a;
    }
    // Teksten og uthevingsfargen skal alltid kunne leses, uansett hva brukeren velger.
    for _ in 0..20 {
        if contrast(t.accent, t.bar) >= 3.0 {
            break;
        }
        t.accent = mix(t.accent, t.text, 0.12);
    }
    for _ in 0..20 {
        if contrast(t.text, t.bar) >= 4.5 && contrast(t.text, t.field) >= 4.5 {
            break;
        }
        t.text = if t.dark { mix(t.text, 0xffffff, 0.3) } else { mix(t.text, 0, 0.3) };
        t.bar = mix(t.bar, t.strip, 0.3);
        t.dim = mix(t.dim, t.text, 0.2);
    }
    t
}

impl Theme {
    pub fn css(&self) -> String {
        // Målingen gir svart på sterk rødt og blått, men der er hvitt lettere å lese. Derfor vinner hvitt når det er tydelig nok.
        let on = if contrast(self.accent, 0xffffff) >= 3.5 { 0xffffff } else { 0x111111 };
        format!(
            "--bg:#{:06x};--fg:#{:06x};--dim:#{:06x};--field:#{:06x};--line:#{:06x};--accent:#{:06x};--on:#{on:06x};--strip:#{:06x};color-scheme:{}",
            self.bar, self.text, self.dim, self.field, self.hover, self.accent, self.strip, if self.dark { "dark" } else { "light" }
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn always_readable() {
        for base in (0..0x1000000).step_by(0x1357b) {
            for accent in [0xffffff, 0x000000, 0xff0000, base] {
                let t = theme(true, Some(base), Some(accent));
                assert!(contrast(t.text, t.bar) >= 4.5 && contrast(t.text, t.field) >= 4.5, "{base:06x} {t:?}", t = (t.text, t.bar, t.field));
                assert!(contrast(t.accent, t.bar) >= 2.9, "{base:06x} {accent:06x}");
            }
        }
    }
    #[test]
    fn button_text() {
        let on = |a| theme(true, None, Some(a)).css().split("--on:").nth(1).unwrap()[..7].to_string();
        assert_eq!([on(0xff0000), on(0xff2020), on(0x5fd39c), on(0xffc33d)], ["#ffffff", "#ffffff", "#111111", "#111111"]);
    }
    /// De ferdige fargene skal ha tydelig tekst overalt: på fanene, verktøylinjen, feltene og knappene.
    #[test]
    fn presets_are_clear() {
        let hex = |s: &str| u32::from_str_radix(&s[1..], 16).ok();
        let sets: Vec<Vec<&str>> = include_str!("presets.js").split("];").next().unwrap().split('\n').flat_map(|l| l.split("], [")).filter(|l| l.contains('\'')).map(|p| p.split('\'').skip(1).step_by(2).take(3).collect()).collect();
        assert_eq!(sets.len(), 20);
        for p in &sets[1..] {
            let (base, accent) = (hex(p[1]).unwrap(), hex(p[2]).unwrap());
            let t = theme(true, Some(base), Some(accent));
            for back in [t.strip, t.bar, t.field, t.hover] {
                assert!(contrast(t.text, back) >= 7.0, "{} tekst {}", p[0], contrast(t.text, back));
            }
            for back in [t.strip, t.bar, t.field] {
                assert!(contrast(t.dim, back) >= 4.5, "{} dempet {}", p[0], contrast(t.dim, back));
                assert!(contrast(t.accent, back) >= 4.5, "{} farge {}", p[0], contrast(t.accent, back));
            }
            assert_eq!(t.accent, accent, "{}", p[0]);
        }
    }
}
