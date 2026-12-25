#!/usr/bin/env python3
"""Prints the id of an iPhone simulator on the newest iOS installed.

  pick_simulator.py         a plain iPhone, the common size
  pick_simulator.py small   the smallest iPhone that runs iOS 18, created if it is
                            not there yet. Prints nothing when Xcode does not know it.
"""
import json
import re
import subprocess
import sys

SMALLEST = "com.apple.CoreSimulator.SimDeviceType.iPhone-SE-3rd-generation"


def simctl(*words):
    return subprocess.run(["xcrun", "simctl", *words], check=True, capture_output=True, text=True).stdout


def version_of(runtime):
    found = re.search(r"iOS-(\d+)-(\d+)", runtime)
    return (int(found.group(1)), int(found.group(2))) if found else None


def common():
    choices = []
    for runtime, devices in json.loads(simctl("list", "devices", "available", "--json"))["devices"].items():
        version = version_of(runtime)
        if not version:
            continue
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
    return name, version, udid


def smallest():
    for runtime, devices in json.loads(simctl("list", "devices", "available", "--json"))["devices"].items():
        for device in devices:
            if version_of(runtime) and device.get("deviceTypeIdentifier") == SMALLEST:
                return device["name"], version_of(runtime), device["udid"]
    runtimes = [
        (version_of(runtime["identifier"]), runtime["identifier"])
        for runtime in json.loads(simctl("list", "runtimes", "available", "--json"))["runtimes"]
        if version_of(runtime["identifier"])
    ]
    # The newest iOS may no longer run on this phone, so older ones are tried after it.
    for version, runtime in sorted(runtimes, reverse=True):
        try:
            return "iPhone SE", version, simctl("create", "Smallest iPhone", SMALLEST, runtime).strip()
        except subprocess.CalledProcessError as refused:
            print(f"iOS {version[0]}.{version[1]}: {refused.stderr.strip()}", file=sys.stderr)
    return None


found = smallest() if sys.argv[1:] == ["small"] else common()
if found:
    name, version, udid = found
    print(f"{name}, iOS {version[0]}.{version[1]}", file=sys.stderr)
    print(udid)
