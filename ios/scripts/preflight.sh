#!/bin/bash
# Builds what would be sent to Apple, without signing it, and looks inside.
#   scripts/preflight.sh <folder to work in> [simulator]
# It proves that the gallery and the scripted answers are not in the app, that
# no test address goes to the App Store, and that the privacy manifest, the
# texts for permissions, the icon and the launch screen are. It ends with an
# error if anything is not as it should be. Run scripts/prepare.sh first.
#
# With a simulator it also opens the Beta build with an argument that opens a
# scene in development, and takes a picture: the app must ignore it.
# LOCK names a folder to hold meanwhile, where several checks share one Mac.
# PACKAGES and PACKAGE_CACHE reuse packages that were already downloaded.
set -uo pipefail

WORK="${1:?Name a folder to work in}"
PHONE="${2:-}"
cd "$(dirname "$0")/.." || exit 1
mkdir -p "$WORK"
BUILDS="$WORK/preflight-build"
FAILED=0

LOCKED=""
if [ -n "${LOCK:-}" ]; then
  for _ in $(seq 1 360); do mkdir "$LOCK" 2>/dev/null && LOCKED=1 && break; sleep 5; done
  [ -n "$LOCKED" ] || { echo "Another check is still running."; exit 2; }
fi
cleanup() {
  [ -n "$PHONE" ] && xcrun simctl shutdown "$PHONE" >/dev/null 2>&1
  rm -rf "$BUILDS"
  [ -n "$LOCKED" ] && rmdir "$LOCK"
}
trap cleanup EXIT
trap 'exit 143' TERM INT

ok() { echo "ok    $*"; }
no() { echo "FAIL  $*"; FAILED=1; }
is() { if [ "$2" = "$3" ]; then ok "$1: $2"; else no "$1: \"$2\", and it should be \"$3\""; fi; }
value() { /usr/libexec/PlistBuddy -c "Print $2" "$1" 2>/dev/null; }

build() { # <log> <configuration> <destination> [settings]
  local log="$WORK/$1.log" configuration="$2" destination="$3"; shift 3
  xcodebuild build -project VelaniGroom.xcodeproj -scheme VelaniGroom -configuration "$configuration" \
    -destination "$destination" -derivedDataPath "$BUILDS" \
    ${PACKAGES:+-clonedSourcePackagesDirPath "$PACKAGES"} ${PACKAGE_CACHE:+-packageCachePath "$PACKAGE_CACHE"} \
    -skipPackagePluginValidation "$@" > "$log" 2>&1
}

look() { # <name> <the built app> <host of the server> <host of the web app>
  local name="$1" app="$2" info="$2/Info.plist" privacy="$2/PrivacyInfo.xcprivacy" binary="$2/VelaniGroom"
  echo "--- $name"
  [ -f "$binary" ] || { no "$name: there is no app"; return; }

  is "server" "$(value "$info" :PomBopAPIHost)" "$3"
  is "web app" "$(value "$info" :PomBopSiteHost)" "$4"
  is "name" "$(value "$info" :CFBundleDisplayName)" "PomBop"
  echo "      identifier $(value "$info" :CFBundleIdentifier), version $(value "$info" :CFBundleShortVersionString) ($(value "$info" :CFBundleVersion)), built with $(value "$info" :DTSDKName), needs iOS $(value "$info" :MinimumOSVersion)"
  is "iPhone only" "$(value "$info" :UIDeviceFamily | tr -d ' \n')" "Array{1}"
  is "orientations" "$(value "$info" :UISupportedInterfaceOrientations | grep -o 'UIInterface[A-Za-z]*' | sort | tr '\n' ' ')" "UIInterfaceOrientationLandscapeLeft UIInterfaceOrientationLandscapeRight UIInterfaceOrientationPortrait "
  is "uses encryption that needs papers" "$(value "$info" :ITSAppUsesNonExemptEncryption)" "false"
  is "opens addresses without HTTPS" "$(value "$info" :NSAppTransportSecurity:NSAllowsArbitraryLoads)" ""

  for key in NSCameraUsageDescription NSPhotoLibraryUsageDescription NSFaceIDUsageDescription; do
    for language in en es; do
      local words; words="$(value "$app/$language.lproj/InfoPlist.strings" ":$key")"
      if [ -n "$words" ]; then ok "$key in $language: $words"; else no "$key has no words in $language"; fi
    done
  done

  if plutil -lint -s "$privacy" 2>/dev/null; then
    is "tracks people" "$(value "$privacy" :NSPrivacyTracking)" "false"
    is "reason for UserDefaults" "$(value "$privacy" :NSPrivacyAccessedAPITypes:0:NSPrivacyAccessedAPITypeReasons:0)" "CA92.1"
    is "data types declared" "$(grep -c '' < <(plutil -convert json -o - "$privacy" | grep -oE '"NSPrivacyCollectedDataType"'))" \
      "$(grep -c '<key>NSPrivacyCollectedDataType</key>' VelaniGroom/Resources/PrivacyInfo.xcprivacy)"
  else
    no "the privacy manifest is not in the app"
  fi

  local names; names="$(xcrun assetutil --info "$app/Assets.car" 2>/dev/null)"
  for image in AppIcon LaunchLogo LaunchBackground; do
    if grep -q "\"$image\"" <<< "$names"; then ok "$image is in the app"; else no "$image is missing"; fi
  done
  is "launch screen" "$(value "$info" :UILaunchScreen:UIImageName) on $(value "$info" :UILaunchScreen:UIColorName)" "LaunchLogo on LaunchBackground"

  # The names of types stay in the compiled app, so these show when they are compiled in.
  local words; words="$(strings -a "$binary")"
  for one in Scripted Gallery SceneMenu patitas.example staging localhost; do
    if grep -qi -- "$one" <<< "$words"; then no "\"$one\" is in the compiled app: $(grep -i -m 2 -- "$one" <<< "$words" | cut -c1-80 | tr '\n' ' ')"; else ok "\"$one\" is not in the compiled app"; fi
  done
}

echo "--- Release with the addresses of project.yml"
if build release-as-is Release 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO; then
  look "Release for a phone" "$BUILDS/Build/Products/Release-iphoneos/VelaniGroom.app" \
    "$(awk '/^    Release:/{r=1} r&&/POMBOP_API_HOST/{gsub(/"/,"");print $2;exit}' project.yml)" "$(awk '/^    Release:/{r=1} r&&/POMBOP_SITE_HOST/{gsub(/"/,"");print $2;exit}' project.yml)"
else
  if grep -q "error: Release has no POMBOP_API_HOST" "$WORK/release-as-is.log"; then
    ok "it stops, because the production address is not decided"
  else
    no "it does not build: $(grep -m 3 'error:' "$WORK/release-as-is.log")"
  fi
  # The same build with addresses that belong to nobody, to look at the rest of it.
  if build release Release 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO POMBOP_API_HOST=api.pombop.invalid POMBOP_SITE_HOST=app.pombop.invalid; then
    look "Release for a phone, with made-up addresses" "$BUILDS/Build/Products/Release-iphoneos/VelaniGroom.app" api.pombop.invalid app.pombop.invalid
  else
    no "Release does not build for a phone: $(grep -m 3 'error:' "$WORK/release.log")"
  fi
fi

if build release-staging Release 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO POMBOP_API_HOST=api-staging.velanigroom.com POMBOP_SITE_HOST=app.pombop.invalid; then
  no "Release builds with a test address"
else
  is "Release with a test address stops" "$(grep -c -m 1 'error: Release would talk to a test address' "$WORK/release-staging.log")" "1"
fi

if build beta Beta 'generic/platform=iOS Simulator' CODE_SIGN_IDENTITY=-; then
  BETA="$BUILDS/Build/Products/Beta-iphonesimulator/VelaniGroom.app"
  look "Beta for the simulator" "$BETA" api-staging.velanigroom.com app-staging.velanigroom.com
  if [ -n "$PHONE" ]; then
    xcrun simctl boot "$PHONE" 2>/dev/null
    xcrun simctl bootstatus "$PHONE" -b >/dev/null 2>&1
    xcrun simctl uninstall "$PHONE" com.velanigroom.app 2>/dev/null
    xcrun simctl install "$PHONE" "$BETA" && xcrun simctl launch "$PHONE" com.velanigroom.app -scene clients -AppleLanguages "(en)" >/dev/null && sleep 6
    xcrun simctl io "$PHONE" screenshot "$WORK/beta-asked-for-a-scene.png" >/dev/null 2>&1 \
      && echo "      look at $WORK/beta-asked-for-a-scene.png: it must show the sign-in, not Clients" || no "no picture of the Beta build"
    xcrun simctl uninstall "$PHONE" com.velanigroom.app 2>/dev/null
  fi
else
  no "Beta does not build: $(grep -m 3 'error:' "$WORK/beta.log")"
fi

echo "---"
if [ "$FAILED" = 0 ]; then echo "Everything is as it should be."; else echo "Something is not as it should be."; fi
exit "$FAILED"
