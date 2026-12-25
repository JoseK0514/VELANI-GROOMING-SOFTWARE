#!/bin/bash
# Takes pictures in a simulator: the design gallery and every screen in
# every state, in English and light, then Spanish and dark, then a few at the
# largest text size.
#
#   scripts/screenshots.sh <simulator id> <path to VelaniGroom.app> <output folder>
set -euo pipefail

SIMULATOR="$1"
APP="$2"
OUT="$3"
BUNDLE="com.velanigroom.app"

# The scenes come from scripts/scenes, one file for each part of the app.
# SCENE_GROUPS picks some of them, such as "clients"; without it, all.
LISTS="$(cd "$(dirname "$0")" && pwd)/scenes"
GROUP_NAMES="${SCENE_GROUPS:-$(ls "$LISTS" | sed 's/\.txt$//')}"
SCENES=""
LARGE_SCENES=""
GALLERY=""
for group in $GROUP_NAMES; do
  if [ "$group" = base ]; then GALLERY="0 1 2"; fi
  while read -r scene size; do
    case "$scene" in ""|\#*) continue ;; esac
    SCENES="$SCENES $scene"
    if [ "$size" = large ]; then LARGE_SCENES="$LARGE_SCENES $scene"; fi
  done < "$LISTS/$group.txt"
done
if [ -z "$SCENES" ]; then echo "No scenes in: $GROUP_NAMES"; exit 0; fi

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
  # A busy machine can take longer to draw the first screen, and the picture
  # comes out as an empty page. An empty page is a small file, so wait and
  # take it again.
  if [ "$(wc -c < "$OUT/$1.png")" -lt 100000 ]; then
    sleep 6
    xcrun simctl io "$SIMULATOR" screenshot "$OUT/$1.png"
    echo "$1: taken twice, $(wc -c < "$OUT/$1.png") bytes"
  fi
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
for page in $GALLERY; do shot "gallery$page-en-light" en en_US -galleryPage "$page"; done

look dark large
for page in $GALLERY; do shot "gallery$page-es-dark" es es_PR -galleryPage "$page"; done
for scene in $SCENES; do shot "$scene-es-dark" es es_PR -scene "$scene"; done

look light accessibility-extra-extra-extra-large
if [ -n "$GALLERY" ]; then shot "gallery0-es-largest" es es_PR -galleryPage 0; fi
for scene in $LARGE_SCENES; do shot "$scene-es-largest" es es_PR -scene "$scene"; done

look light large
