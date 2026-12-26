# Shared by screenshots.sh and videos.sh. Source it after setting SIMULATOR and APP.
BUNDLE="com.velanigroom.app"
NOT_DRAWN=""

start_simulator() {
  xcrun simctl bootstatus "$SIMULATOR" -b
  xcrun simctl install "$SIMULATOR" "$APP"
  # A new simulator covers the keyboard with a tip about sliding a finger over it.
  xcrun simctl spawn "$SIMULATOR" defaults write com.apple.keyboard.preferences DidShowContinuousPathIntroduction -bool true
  xcrun simctl status_bar "$SIMULATOR" override --time "9:41" --batteryState charged --batteryLevel 100 --cellularBars 4 --wifiBars 3
  DRAWN="$(xcrun simctl get_app_container "$SIMULATOR" "$BUNDLE" data)/tmp/drawn"
}

# launch <name> <launch arguments...>
# Starts the app fresh and returns when its first screen is on the display.
# The app says so itself (Gallery/DrawnMark.swift). `simctl launch` returns as
# soon as the process exists, and a busy machine can need twenty seconds more:
# a picture taken after a fixed wait then shows the empty launch screen.
launch() {
  local name="$1" mark="$1-$RANDOM" began=$SECONDS
  shift
  xcrun simctl terminate "$SIMULATOR" "$BUNDLE" >/dev/null 2>&1 || true
  xcrun simctl launch "$SIMULATOR" "$BUNDLE" "$@" -drawnMark "$mark" >/dev/null
  local launched=$((SECONDS - began))
  while [ "$(cat "$DRAWN" 2>/dev/null || true)" != "$mark" ]; do
    case "$(cat "$DRAWN" 2>/dev/null || true)" in "$mark without"*)
      echo "::error::$name: the keyboard or the menu did not open"
      NOT_DRAWN="$NOT_DRAWN $name"
      return ;;
    esac
    if [ $((SECONDS - began)) -gt 120 ]; then
      echo "::error::$name: nothing was drawn in 120 seconds"
      NOT_DRAWN="$NOT_DRAWN $name"
      return
    fi
    sleep 0.2
  done
  echo "$name: launched after $launched s, drawn after $((SECONDS - began)) s"
}

# Fails the build when a screen never appeared, instead of keeping an empty picture.
finish() {
  if [ -n "$NOT_DRAWN" ]; then echo "Never drawn:$NOT_DRAWN"; exit 1; fi
}
