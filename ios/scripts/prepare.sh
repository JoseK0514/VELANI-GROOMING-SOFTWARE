#!/bin/bash
# Gets the folder ready to build: copies the API contract to where the client
# generator reads it, in a form the generator reads in full, then creates the
# Xcode project. Run it from anywhere,
# once after cloning and again whenever the contract or project.yml changes.
set -euo pipefail
cd "$(dirname "$0")/.."

python3 scripts/contract_for_swift.py ../contract/openapi.yaml VelaniGroom/API/openapi.yaml
xcodegen generate
