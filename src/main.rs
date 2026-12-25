#![windows_subsystem = "windows"]
#![cfg_attr(not(windows), allow(dead_code))]
mod block;
mod keys;
mod pages;
mod scam;
mod store;
mod theme;
#[cfg(windows)]
mod draw;
#[cfg(windows)]
mod suggest;
#[cfg(windows)]
mod tab;
#[cfg(windows)]
mod window;

#[cfg(windows)]
fn main() {
    window::run();
}

#[cfg(not(windows))]
fn main() {
    eprintln!("Nattugle er bygget for Windows.");
}
