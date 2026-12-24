#!/usr/bin/env python3
"""Fails when a string in the catalog has no finished Spanish translation.

Run from the ios folder: python3 scripts/check_strings.py
"""
import json
import sys

CATALOG = "VelaniGroom/Resources/Localizable.xcstrings"


def finished(localization):
    """True when every form of this translation is written and marked done."""
    plural = localization.get("variations", {}).get("plural")
    units = [form.get("stringUnit", {}) for form in plural.values()] if plural else [localization.get("stringUnit", {})]
    return bool(units) and all(unit.get("state") == "translated" and unit.get("value", "").strip() for unit in units)


with open(CATALOG, encoding="utf-8") as handle:
    catalog = json.load(handle)

missing = []
for key, entry in catalog["strings"].items():
    if entry.get("shouldTranslate") is False:
        continue
    if not finished(entry.get("localizations", {}).get("es", {})):
        missing.append(key)

if missing:
    print("No finished Spanish translation for:")
    for key in missing:
        print("  " + key)
    sys.exit(1)

print(f"{len(catalog['strings'])} strings, all with Spanish.")
