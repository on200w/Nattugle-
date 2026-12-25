fn main() {
    println!("cargo:rerun-if-changed=assets");
    if std::env::var("CARGO_CFG_WINDOWS").is_ok() {
        embed_resource::compile("assets/nattugle.rc", embed_resource::NONE).manifest_required().unwrap();
    }
}
