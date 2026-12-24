#!/usr/bin/env python3
"""Fails when a string in the catalog has no finished Spanish translation.

Run from the ios folder: python3 scripts/check_strings.py
"""
import json
import sys

CATALOG = "VelaniGroom/Resources/Localizable.xcstrings"

with open(CATALOG, encoding="utf-8") as handle:
    catalog = json.load(handle)

missing = []
for key, entry in catalog["strings"].items():
    if entry.get("shouldTranslate") is False:
        continue
    unit = entry.get("localizations", {}).get("es", {}).get("stringUnit", {})
    if unit.get("state") != "translated" or not unit.get("value", "").strip():
        missing.append(key)

if missing:
    print("No finished Spanish translation for:")
    for key in missing:
        print("  " + key)
    sys.exit(1)

print(f"{len(catalog['strings'])} strings, all with Spanish.")
