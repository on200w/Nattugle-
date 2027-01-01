#!/usr/bin/env bash
# Lager utgivelsen av filene i dist/. Kalles av gi-ut.yml. Er versjonen ute allerede, byttes Mac-filene i den, hvis de er av samme versjon.
set -euo pipefail
v=$(node -p "require('./app/package.json').version")
# Er den ute, gjelder Windows-filen som ligger der, ikke en som er bygget på nytt.
ute=; if gh release view "v$v" > /dev/null 2>&1; then ute=1; gh release download "v$v" --pattern Nattugle-Chromium-installer.exe --dir dist --clobber; fi
# To endringer tett etter hverandre kan prøve samme versjon hver for seg. Bare filene fra den som ble gitt ut, skal inn i den.
if [ "$ute" ] && [ "${GITHUB_EVENT_NAME:-}" = push ] && [ "$(gh api "repos/$GITHUB_REPOSITORY/commits/v$v" --jq .sha)" != "$GITHUB_SHA" ]; then echo "v$v er alt gitt ut fra en annen endring"; exit 0; fi
mac=$(sed -n 's/^version: *//p' dist/latest-mac.yml)
(cd dist && sha256sum Nattugle-Chromium-installer.exe Nattugle-Chromium-Mac-*.dmg | tee SHA256SUMS.txt)
{
  node -p "const n = JSON.parse(fs.readFileSync('src/nytt.json')).find((x) => x.v === '$v'); (n ? n.points.map(([a, b]) => '- **' + a + '.** ' + b).join('\n') : 'Sikkerhetsrettelser i motoren.') + '\n'"
  printf 'Windows: last ned `Nattugle-Chromium-installer.exe`.\nMac med M1 eller nyere: `Nattugle-Chromium-Mac-arm64.dmg` (ustabil).'
  [ -e dist/Nattugle-Chromium-Mac-x64.dmg ] && printf ' Mac med Intel: `Nattugle-Chromium-Mac-x64.dmg` (ustabil).'
  [ "$mac" = "$v" ] || printf '\n\n**Mac-filene her er fortsatt versjon %s.** Denne versjonen er foreløpig bare klar for Windows.' "$mac"
  printf '\nInstallerte versjoner oppdaterer seg selv.\n\nSHA-256:\n```\n'
  cat dist/SHA256SUMS.txt
  printf '```\n\nFilene er ikke signert med et betalt sertifikat, så Windows og macOS advarer. Slik kontrollerer du dem: https://on200w.github.io/Nattugle-/#kontroll\n'
} > tekst.md
if [ "$ute" ]; then
  [ "$mac" = "$v" ] || exit 0
  # latest-mac.yml til slutt, så ingen får vite om en fil som ikke er der.
  # GitHub svarer av og til med en feil midt i byttet. Da mangler filer til de er lastet opp igjen.
  last_opp() { for i in 1 2 3 4; do gh release upload "v$v" "$@" --clobber && return; sleep 30; done; return 1; }
  last_opp dist/Nattugle-Chromium-Mac-*
  last_opp dist/SHA256SUMS.txt dist/latest-mac.yml
  gh release edit "v$v" --notes-file tekst.md
else
  gh release create "v$v" dist/Nattugle-Chromium-installer.exe dist/Nattugle-Chromium-installer.exe.blockmap dist/latest.yml dist/Nattugle-Chromium-Mac-* dist/latest-mac.yml dist/SHA256SUMS.txt --target "$GITHUB_SHA" --title "Nattugle $v" --notes-file tekst.md
fi
