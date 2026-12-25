#!/bin/bash
# Films the drawn moments in a simulator, because a picture cannot show movement.
#
#   scripts/videos.sh <simulator id> <path to VelaniGroom.app> <output folder>
set -euo pipefail

SIMULATOR="$1"
APP="$2"
OUT="$3"
. "$(dirname "$0")/simulator.sh"

mkdir -p "$OUT"
start_simulator
launch "warming up" -scene starting
sleep 10

# film <name> <launch arguments...>
film() {
  local name="$1" recorder
  shift
  xcrun simctl io "$SIMULATOR" recordVideo --codec h264 --force "$OUT/$name.mp4" 2> "$OUT/$name.log" &
  recorder=$!
  until grep -q "Recording started" "$OUT/$name.log" || ! kill -0 "$recorder" 2>/dev/null; do sleep 0.2; done
  launch "$name" -AppleLanguages "(en)" -AppleLocale en_US "$@"
  sleep 8
  # The recorder finishes the file when it is interrupted.
  kill -INT "$recorder"
  wait "$recorder" || true
}

film first-sign-in -scene motionFirstSignIn
film every-moment -scene motionPlaying -playAfter 2.5

xcrun simctl spawn "$SIMULATOR" defaults write com.apple.Accessibility ReduceMotionEnabled -bool true
film first-sign-in-reduce-motion -scene motionFirstSignIn
film every-moment-reduce-motion -scene motionPlaying -playAfter 2.5
xcrun simctl spawn "$SIMULATOR" defaults write com.apple.Accessibility ReduceMotionEnabled -bool false
finish
