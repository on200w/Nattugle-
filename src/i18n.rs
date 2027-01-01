//! Språket. Norsk tekst er nøkkelen, og `en.json` har den engelske. Det samme brukes av vinduet og de egne sidene.
use std::collections::BTreeMap;
use std::sync::LazyLock;

static EN: LazyLock<BTreeMap<String, String>> = LazyLock::new(|| serde_json::from_str(include_str!("en.json")).expect("en.json"));

#[derive(Clone, Copy)]
pub struct Lang(pub bool);

impl Lang {
    /// Teksten på det valgte språket. Finnes den ikke i en.json, brukes den norske.
    pub fn t<'a>(self, s: &'a str) -> &'a str {
        if self.0 { EN.get(s).map_or(s, |x| x.as_str()) } else { s }
    }

    pub fn words(self) -> serde_json::Value {
        if self.0 { serde_json::json!(&*EN) } else { serde_json::json!({}) }
    }

    pub fn code(self) -> &'static str {
        if self.0 { "en" } else { "nb" }
    }

    /// Oversetter den faste teksten i en mal: det som står mellom taggene, og feltene som vises eller leses opp.
    /// Må bare brukes på maler, ikke på sider der brukerens egne tekster er satt inn.
    pub fn html(self, page: &str) -> String {
        if !self.0 {
            return page.into();
        }
        let mut out = String::with_capacity(page.len());
        let mut rest = page;
        loop {
            let (text, tag) = rest.split_at(rest.find('<').unwrap_or(rest.len()));
            let plain = text.trim();
            if plain.is_empty() {
                out += text;
            } else {
                out += &text.replacen(plain, self.t(plain), 1);
            }
            if tag.is_empty() {
                return out;
            }
            let mut quote = None;
            let end = tag.char_indices().find(|&(_, c)| {
                match quote {
                    Some(q) if c == q => quote = None,
                    None if c == '"' || c == '\'' => quote = Some(c),
                    _ => {}
                }
                quote.is_none() && c == '>'
            });
            let (inside, after) = tag.split_at(end.map_or(tag.len(), |(i, _)| i + 1));
            out += &self.attributes(inside);
            rest = after;
        }
    }

    fn attributes(self, tag: &str) -> String {
        let mut tag = tag.to_string();
        for name in [" aria-label=", " placeholder=", " title=", " alt="] {
            let Some(at) = tag.find(name).map(|i| i + name.len()) else { continue };
            let quoted = tag[at..].starts_with('"');
            let from = at + usize::from(quoted);
            let to = tag[from..].find(|c: char| if quoted { c == '"' } else { c == ' ' || c == '>' }).map_or(tag.len(), |i| from + i);
            let new = self.t(&tag[from..to]);
            if new != &tag[from..to] {
                let new = if quoted { new.to_string() } else { format!("\"{new}\"") };
                tag.replace_range(from..to, &new);
            }
        }
        tag
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn translates_only_the_fixed_text() {
        assert_eq!(Lang(false).html("<b>Tema</b>"), "<b>Tema</b>");
        assert_eq!(Lang(true).html("<input aria-label=Grunnfarge><b> Tema </b>"), "<input aria-label=\"Base colour\"><b> Theme </b>");
    }
    /// Plassholderne må være de samme på begge språk.
    #[test]
    fn placeholders_match() {
        for (nb, en) in EN.iter() {
            for n in ["{0}", "{1}", "{2}", "{3}", "{4}", "{5}", "%s"] {
                assert_eq!(nb.contains(n), en.contains(n), "{nb}");
            }
        }
    }
}
