#!/bin/sh
# Lager installeren. Krever NSIS (makensis).
# Bruk: installer/bygg.sh <mappe med nattugle.exe og WebView2Loader.dll> [fil som skal lages]
set -eu
program=$(cd "$1" && pwd)
rot=$(cd "$(dirname "$0")/.." && pwd)
versjon=$(sed -n 's/^version = "\(.*\)"/\1/p' "$rot/Cargo.toml" | head -1)
ut=$(realpath -m "${2:-$rot/target/Nattugle-installer.exe}")
mkdir -p "$(dirname "$ut")"
cd "$rot/installer"
makensis -V2 -WX -INPUTCHARSET UTF8 "-DVERSJON=$versjon" "-DPROGRAM=$program" "-DUT=$ut" nattugle.nsi
sha256sum "$ut"
