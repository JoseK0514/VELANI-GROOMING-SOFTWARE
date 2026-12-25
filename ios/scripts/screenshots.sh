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
. "$(dirname "$0")/simulator.sh"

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
start_simulator

# shot <name> <language> <locale> <launch argument> <its value>
shot() {
  launch "$1" -AppleLanguages "($2)" -AppleLocale "$3" "$4" "$5"
  # The keyboard, a sheet or a drawing may still be arriving.
  sleep 3
  xcrun simctl io "$SIMULATOR" screenshot "$OUT/$1.png" 2>/dev/null
}

# look <light|dark> <text size>
# The first launch after the look changes can still be drawing when the
# picture is taken, so one launch is spent on nothing.
look() {
  xcrun simctl ui "$SIMULATOR" appearance "$1"
  xcrun simctl ui "$SIMULATOR" content_size "$2"
  launch "look $1 $2" -scene starting
  sleep 3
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
finish
