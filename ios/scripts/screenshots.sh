#!/bin/bash
# Takes pictures in a simulator: the design gallery, then every sign-in
# screen in every state, in English and light, then Spanish and dark, then a
# few at the largest text size.
#
#   scripts/screenshots.sh <simulator id> <path to VelaniGroom.app> <output folder>
set -euo pipefail

SIMULATOR="$1"
APP="$2"
OUT="$3"
BUNDLE="com.velanigroom.app"

SCENES="signInEmail signInCode signInWrongCode signInChecking signInOffline invitation noSalon createSalon salonPicker home starting unreachable"
LARGE_SCENES="signInCode signInWrongCode invitation createSalon"

mkdir -p "$OUT"
xcrun simctl bootstatus "$SIMULATOR" -b
xcrun simctl install "$SIMULATOR" "$APP"
xcrun simctl status_bar "$SIMULATOR" override --time "9:41" --batteryState charged --batteryLevel 100 --cellularBars 4 --wifiBars 3

# shot <name> <language> <locale> <launch argument> <its value>
shot() {
  xcrun simctl terminate "$SIMULATOR" "$BUNDLE" >/dev/null 2>&1 || true
  xcrun simctl launch "$SIMULATOR" "$BUNDLE" -AppleLanguages "($2)" -AppleLocale "$3" "$4" "$5" >/dev/null
  sleep 4
  xcrun simctl io "$SIMULATOR" screenshot "$OUT/$1.png"
}

# look <light|dark> <text size>
# The first launch after the look changes can still be drawing when the
# picture is taken, so one launch is spent on nothing.
look() {
  xcrun simctl ui "$SIMULATOR" appearance "$1"
  xcrun simctl ui "$SIMULATOR" content_size "$2"
  xcrun simctl terminate "$SIMULATOR" "$BUNDLE" >/dev/null 2>&1 || true
  xcrun simctl launch "$SIMULATOR" "$BUNDLE" -scene starting >/dev/null
  sleep 6
}

look light large
for scene in $SCENES; do shot "$scene-en-light" en en_US -scene "$scene"; done
for page in 0 1 2; do shot "gallery$page-en-light" en en_US -galleryPage "$page"; done

look dark large
for page in 0 1 2; do shot "gallery$page-es-dark" es es_PR -galleryPage "$page"; done
for scene in $SCENES; do shot "$scene-es-dark" es es_PR -scene "$scene"; done

look light accessibility-extra-extra-extra-large
shot "gallery0-es-largest" es es_PR -galleryPage 0
for scene in $LARGE_SCENES; do shot "$scene-es-largest" es es_PR -scene "$scene"; done

look light large
