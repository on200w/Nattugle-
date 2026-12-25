//! Lar nettlesertesten (tests/page.mjs) bruke den ekte filtermotoren: én JSON-linje inn, én ut.
#[path = "../src/block.rs"]
mod block;
#[path = "../src/scam.rs"]
#[allow(dead_code)]
mod scam;
use std::io::{BufRead, Write};

fn main() {
    let dir = std::env::temp_dir().join("nattugle-filterserver");
    std::fs::create_dir_all(&dir).unwrap();
    // Legg til en testregel bakerst i den norske listen.
    std::fs::create_dir_all(dir.join("lists")).unwrap();
    let last = block::LISTS.iter().find(|l| l.file == "norwegian.txt").unwrap();
    std::fs::write(dir.join("lists").join(last.file), block::bundled_text(last) + "\nproc.test##b:has-text(/^sponset/i):upward(2)\n").unwrap();
    let file = dir.join("e.dat");
    block::build(&dir.join("lists"), &file, &dir.join("s.dat"), &Default::default(), "").unwrap();
    let b = block::Blocker::load(&file).unwrap();
    for line in std::io::stdin().lock().lines() {
        let m: serde_json::Value = serde_json::from_str(&line.unwrap()).unwrap();
        let s = |k: &str| m[k].as_str().unwrap_or("").to_string();
        let list = |k: &str| -> Vec<String> { m[k].as_array().map(|v| v.iter().map(|x| x.as_str().unwrap().into()).collect()).unwrap_or_default() };
        let r = match m["op"].as_str().unwrap() {
            "check" => match b.check(&s("url"), &s("source"), &s("kind"), "GET") {
                block::Verdict::Allow => serde_json::json!("allow"),
                block::Verdict::Block => serde_json::json!("block"),
                block::Verdict::Replace(mime, body) => serde_json::json!([mime, String::from_utf8_lossy(&body)]),
            },
            "script" => b.page_script(&s("url"), &s("host"), block::Extras { gpc: true, reject_cookies: true, fingerprint: m["fp"].as_u64().unwrap_or(1) as u8, sponsor: true, seed: 7 }).into(),
            _ => b.generic_css(&s("url"), &list("classes"), &list("ids")).into(),
        };
        println!("{r}");
        std::io::stdout().flush().unwrap();
    }
}
