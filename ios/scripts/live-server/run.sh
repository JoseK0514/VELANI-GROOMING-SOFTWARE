#!/usr/bin/env bash
# Proves the iPhone's own network code against the real server, on Linux.
#
# It builds the app's files that need no Apple screen framework, with the client
# Apple's generator makes from contract/openapi.yaml at the versions in
# project.yml, and runs Tests/ against the server and a database of its own.
#
# It needs Swift 6.2 on the PATH, PostgreSQL on localhost with a superuser
# (MIGRATION_DATABASE_URL, by default postgres:postgres) and the server built
# (`npm run build` in backend). Nothing leaves this machine: emails are kept in
# a file, and every person is made up. The first build takes some minutes; it is
# kept in LIVE_SERVER_BUILD. Words after the script go to `swift test`, such as
# `--filter Invitation`.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
ios="$(cd "$here/../.." && pwd)"
root="$(cd "$ios/.." && pwd)"
build="${LIVE_SERVER_BUILD:-${TMPDIR:-/tmp}/pombop-live-server}"
app="$build/Sources/VelaniGroom"

rm -rf "$build/Sources" "$build/Tests"
mkdir -p "$app" "$build/Tests/LiveServerTests"

# The versions, from the one place that holds them.
cp "$here/Package.swift" "$build/Package.swift"
for package in swift-openapi-generator swift-openapi-runtime swift-openapi-urlsession swift-http-types; do
  version="$(awk -v name="  $package:" '$0 == name { found = 1 } found && /exactVersion:/ { print $2; exit }' "$ios/project.yml")"
  [ -n "$version" ] || { echo "project.yml has no version for $package"; exit 1; }
  sed -i "s/@$package@/$version/" "$build/Package.swift"
done

# The app's files as they are. What draws, and the words that go with it, stays behind.
(
  cd "$ios/VelaniGroom"
  grep -rLE '^import (SwiftUI|UIKit|LocalAuthentication|CoreGraphics)' --include='*.swift' . \
    | grep -vE '^\./(Gallery/|Setup/SetupInfo\.swift|Review/ReviewWords\.swift|Account/ScriptedOwner\.swift)' \
    | xargs cp -p --parents -t "$app"
  cp -p API/openapi-generator-config.yaml "$app/"
)
cp -p "$here/StandIns.swift" "$app/"
cp -p "$here"/Tests/*.swift "$build/Tests/LiveServerTests/"
python3 "$ios/scripts/contract_for_swift.py" "$root/contract/openapi.yaml" "$app/openapi.yaml"

swift build --build-tests --package-path "$build"
RUN="swift test --skip-build --no-parallel --package-path '$build' $*" bash "$root/web/scripts/end-to-end/run.sh"
