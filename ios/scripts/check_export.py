#!/usr/bin/env python3
"""Fails when the app shows a string that has no Spanish.

Xcode lists every string the compiler found in the code. A string missing
from the catalog is in that list without a translation, which would show
English to a person reading Spanish.

Run from the ios folder after:
  xcodebuild -exportLocalizations -project VelaniGroom.xcodeproj -localizationPath build/strings -exportLanguage es

  python3 scripts/check_export.py build/strings
"""
import glob
import sys
import xml.etree.ElementTree as ET

NS = {"x": "urn:oasis:names:tc:xliff:document:1.2"}

paths = glob.glob(f"{sys.argv[1]}/**/*.xliff", recursive=True)
if not paths:
    print("No exported strings found.")
    sys.exit(1)

missing = []
count = 0
for path in paths:
    for file in ET.parse(path).getroot().findall("x:file", NS):
        original = file.get("original", "")
        if not original.endswith("Localizable.xcstrings"):
            continue
        for unit in file.iter("{%s}trans-unit" % NS["x"]):
            if unit.get("translate") == "no":
                continue
            count += 1
            target = unit.find("x:target", NS)
            if target is None or not (target.text or "").strip():
                missing.append(unit.get("id"))

if missing:
    print("The code shows these strings and the catalog has no Spanish for them:")
    for key in missing:
        print("  " + key)
    sys.exit(1)

if count == 0:
    print("The export held no strings from the catalog.")
    sys.exit(1)

print(f"{count} strings in the code, all with Spanish.")
