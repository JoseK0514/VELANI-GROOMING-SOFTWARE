#!/usr/bin/env python3
"""Merges two versions of the string catalog phrase by phrase.

Two branches that each add phrases conflict line by line even when they
agree. This merges by phrase and stops only when both changed the same one.

    python3 scripts/merge_strings.py <base> <ours> <theirs> <output>
"""
import json
import sys

base, ours, theirs = (json.load(open(path, encoding="utf-8")) for path in sys.argv[1:4])
result, clashes = {}, []
for key in set(ours["strings"]) | set(theirs["strings"]):
    was, mine, other = (catalog["strings"].get(key) for catalog in (base, ours, theirs))
    if mine == other or other == was:
        chosen = mine
    elif mine == was:
        chosen = other
    else:
        clashes.append(key)
        chosen = mine
    if chosen is not None:
        result[key] = chosen
if clashes:
    print("Both sides changed these. Decide them by hand:")
    print("\n".join("  " + key for key in sorted(clashes)))
    sys.exit(1)
ours["strings"] = dict(sorted(result.items()))
with open(sys.argv[4], "w", encoding="utf-8") as handle:
    json.dump(ours, handle, ensure_ascii=False, indent=2, separators=(",", " : "))
    handle.write("\n")
print(f"{len(result)} phrases.")
