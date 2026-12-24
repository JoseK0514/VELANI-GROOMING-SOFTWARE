#!/bin/bash
# Gets the folder ready to build: copies the API contract to where the client
# generator reads it, then creates the Xcode project. Run it from anywhere,
# once after cloning and again whenever the contract or project.yml changes.
set -euo pipefail
cd "$(dirname "$0")/.."

cp ../contract/openapi.yaml VelaniGroom/API/openapi.yaml
xcodegen generate
