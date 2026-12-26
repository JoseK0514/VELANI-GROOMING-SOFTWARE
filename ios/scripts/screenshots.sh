#!/bin/bash
# Takes pictures in a simulator: the design gallery and every screen in
# every state, in English and light, then Spanish and dark. Words after a
# scene's name in scripts/scenes/*.txt ask for more pictures of it:
#
#   large       at the largest text size                        <scene>-es-largest
#   keyboard    with the keyboard open in the first text field  <scene>-keyboard-es-light
#   keyboard=2  the same, in the second field from the top
#   menu=2      with the second menu from the top open          <scene>-menu-es-light
#   small       on the smallest iPhone that runs iOS 18         <scene>-small-es-light
#               with large, also at the largest text size       <scene>-small-es-largest
#               with keyboard, also with it open                <scene>-small-keyboard-es-light
#
#   scripts/screenshots.sh <simulator id> <path to VelaniGroom.app> <output folder> [small simulator id]
set -euo pipefail

SIMULATOR="$1"
APP="$2"
OUT="$3"
SMALLEST="${4:-}"
. "$(dirname "$0")/simulator.sh"

# The scenes come from scripts/scenes, one file for each part of the app.
# SCENE_GROUPS picks some of them, such as "clients"; without it, all.
# ONLY picks single scenes out of those, such as "clientsPet clientsClient".
LISTS="$(cd "$(dirname "$0")" && pwd)/scenes"
GROUP_NAMES="${SCENE_GROUPS:-$(ls "$LISTS" | sed 's/\.txt$//')}"
SCENES=""
LARGE_SCENES=""
KEYBOARD_SCENES=""
MENU_SCENES=""
SMALL_SCENES=""
SMALL_LARGE_SCENES=""
SMALL_KEYBOARD_SCENES=""
GALLERY=""
for group in $GROUP_NAMES; do
  if [ "$group" = base ]; then GALLERY="0 1 2"; fi
  while read -r scene marks; do
    case "$scene" in ""|\#*) continue ;; esac
    case " ${ONLY:-$scene} " in *" $scene "*) ;; *) continue ;; esac
    SCENES="$SCENES $scene"
    large="" keyboard="" small=""
    for mark in $marks; do
      case "$mark" in
        large) large="$scene" ;;
        small) small="$scene" ;;
        keyboard) keyboard="$scene=1" ;;
        keyboard=[1-9]) keyboard="$scene=${mark#keyboard=}" ;;
        menu=[1-9]) MENU_SCENES="$MENU_SCENES $scene=${mark#menu=}" ;;
        *) echo "$group.txt: $scene has the unknown word $mark"; exit 1 ;;
      esac
    done
    LARGE_SCENES="$LARGE_SCENES $large"
    KEYBOARD_SCENES="$KEYBOARD_SCENES $keyboard"
    if [ -n "$small" ]; then
      SMALL_SCENES="$SMALL_SCENES $small"
      SMALL_LARGE_SCENES="$SMALL_LARGE_SCENES $large"
      SMALL_KEYBOARD_SCENES="$SMALL_KEYBOARD_SCENES $keyboard"
    fi
  done < "$LISTS/$group.txt"
done
if [ -z "$SCENES" ]; then echo "No scenes in: $GROUP_NAMES"; exit 0; fi

mkdir -p "$OUT"
start_simulator

# shot <name> <language> <locale> <launch arguments...>
shot() {
  local name="$1" language="$2" locale="$3"
  shift 3
  launch "$name" -AppleLanguages "($language)" -AppleLocale "$locale" "$@"
  # The keyboard, a sheet or a drawing may still be arriving.
  sleep 3
  xcrun simctl io "$SIMULATOR" screenshot "$OUT/$name.png" 2>/dev/null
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
for scene in $KEYBOARD_SCENES; do
  shot "${scene%=*}-keyboard-es-light" es es_PR -scene "${scene%=*}" -keyboard "${scene#*=}"
done
for scene in $MENU_SCENES; do
  shot "${scene%=*}-menu-es-light" es es_PR -scene "${scene%=*}" -menu "${scene#*=}"
done
echo "The common iPhone took $SECONDS seconds."

if [ -n "${SMALL_SCENES// /}" ]; then
  if [ -z "$SMALLEST" ]; then
    echo "::warning::There is no simulator of the smallest iPhone, so it has no pictures."
  else
    xcrun simctl shutdown "$SIMULATOR"
    SIMULATOR="$SMALLEST"
    start_simulator
    look light large
    for scene in $SMALL_SCENES; do shot "$scene-small-es-light" es es_PR -scene "$scene"; done
    for scene in $SMALL_KEYBOARD_SCENES; do
      shot "${scene%=*}-small-keyboard-es-light" es es_PR -scene "${scene%=*}" -keyboard "${scene#*=}"
    done
    look light accessibility-extra-extra-extra-large
    for scene in $SMALL_LARGE_SCENES; do shot "$scene-small-es-largest" es es_PR -scene "$scene"; done
    echo "With the smallest iPhone, $SECONDS seconds."
  fi
fi
finish
