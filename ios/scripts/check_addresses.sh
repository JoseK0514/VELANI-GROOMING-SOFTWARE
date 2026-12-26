#!/bin/bash
# Stops a build that has no server or web app to talk to, or that would take a
# test address to the App Store. Xcode runs it first on every build. The
# addresses are in project.yml, one pair for each configuration.
set -euo pipefail

for name in POMBOP_API_HOST POMBOP_SITE_HOST; do
  host="${!name:-}"
  if [ -z "$host" ]; then
    echo "error: $CONFIGURATION has no $name. Write the production address in ios/project.yml once it is decided. For TestFlight, build the Beta configuration."
    exit 1
  fi
  case "$host" in
    */*) echo "error: $name must be a host alone, without https:// or a path. It is $host."; exit 1 ;;
  esac
  if [ "$CONFIGURATION" = Release ]; then
    case "$host" in
      *staging*|*localhost*|*127.0.0.1*) echo "error: Release would talk to a test address, $host."; exit 1 ;;
    esac
  fi
done
