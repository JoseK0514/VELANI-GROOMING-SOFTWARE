#!/usr/bin/env python3
"""Prints the id of an available iPhone simulator on the newest iOS installed."""
import json
import re
import subprocess
import sys

listing = json.loads(subprocess.run(
    ["xcrun", "simctl", "list", "devices", "available", "--json"],
    check=True, capture_output=True, text=True,
).stdout)

choices = []
for runtime, devices in listing["devices"].items():
    found = re.search(r"iOS-(\d+)-(\d+)", runtime)
    if not found:
        continue
    version = (int(found.group(1)), int(found.group(2)))
    for device in devices:
        name = device["name"]
        if not name.startswith("iPhone"):
            continue
        # A plain iPhone first: it is the common size, not the largest.
        plain = re.fullmatch(r"iPhone \d+", name) is not None
        choices.append((version, plain, name, device["udid"]))

if not choices:
    sys.exit("No iPhone simulator is installed.")

version, _, name, udid = max(choices)
print(f"{name}, iOS {version[0]}.{version[1]}", file=sys.stderr)
print(udid)
