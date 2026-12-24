#!/bin/bash
# Takes pictures of the design gallery in a simulator: each page in English
# and light, then Spanish and dark, then at the largest text size.
#
#   scripts/screenshots.sh <simulator id> <path to VelaniGroom.app> <output folder>
set -euo pipefail

SIMULATOR="$1"
APP="$2"
OUT="$3"
BUNDLE="com.velanigroom.app"

mkdir -p "$OUT"
xcrun simctl bootstatus "$SIMULATOR" -b
xcrun simctl install "$SIMULATOR" "$APP"
xcrun simctl status_bar "$SIMULATOR" override --time "9:41" --batteryState charged --batteryLevel 100 --cellularBars 4 --wifiBars 3

# shot <name> <light|dark> <language> <locale> <text size> <page>
shot() {
  xcrun simctl ui "$SIMULATOR" appearance "$2"
  xcrun simctl ui "$SIMULATOR" content_size "$5"
  xcrun simctl terminate "$SIMULATOR" "$BUNDLE" >/dev/null 2>&1 || true
  xcrun simctl launch "$SIMULATOR" "$BUNDLE" -AppleLanguages "($3)" -AppleLocale "$4" -galleryPage "$6" >/dev/null
  sleep 5
  xcrun simctl io "$SIMULATOR" screenshot "$OUT/$1.png"
}

for page in 0 1 2; do
  shot "page$page-en-light" light en en_US large "$page"
  shot "page$page-es-dark" dark es es_PR large "$page"
  shot "page$page-es-largest" light es es_PR accessibility-extra-extra-extra-large "$page"
done

xcrun simctl ui "$SIMULATOR" appearance light
xcrun simctl ui "$SIMULATOR" content_size large
