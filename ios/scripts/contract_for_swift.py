#!/usr/bin/env python3
"""Writes a copy of the API contract that the Swift client generator reads in full.

The contract says "this field holds a record or nothing" as

    bather:
      anyOf:
        - $ref: "#/components/schemas/MemberRef"
        - type: "null"

and lists the field as required. The generator skips the "nothing" half and
then leaves the whole field out, so the app could never read it. This script
rewrites each such field to a plain reference and takes it off the required
list, which the generator reads as "may be absent or null". Nothing else in
the contract changes, and the contract in the repository is not touched.

Uses no packages, so it runs on a Mac as it comes.
"""
import re
import sys


def indent_of(line: str) -> int:
    return len(line) - len(line.lstrip(" "))


def rewrite(text: str) -> tuple[str, list[str]]:
    lines = text.split("\n")
    out: list[str] = []
    # (property name, its indentation), waiting to be taken off a required list
    pending: list[tuple[str, int]] = []
    changed: list[str] = []
    i = 0
    while i < len(lines):
        line = lines[i]
        name = re.fullmatch(r"( *)([A-Za-z][A-Za-z0-9]*):", line)
        if (
            name
            and i + 3 < len(lines)
            and lines[i + 1] == f"{name[1]}  anyOf:"
            and re.fullmatch(rf'{name[1]}    - \$ref: "[^"]+"', lines[i + 2])
            and lines[i + 3] == f'{name[1]}    - type: "null"'
        ):
            out.append(line)
            out.append(f"{name[1]}  {lines[i + 2].strip()[2:]}")
            pending.append((name[2], len(name[1])))
            changed.append(name[2])
            i += 4
            continue

        required = re.fullmatch(r"( *)required:", line)
        # A field can itself be named "required". Only a list is the real thing.
        if required and i + 1 < len(lines) and lines[i + 1].startswith(f"{required[1]}  - "):
            # The fields of this object sit four spaces deeper than its
            # required list: required, properties, then the field.
            depth = len(required[1])
            mine = {n for n, d in pending if d == depth + 2}
            j = i + 1
            kept: list[str] = []
            while j < len(lines) and lines[j].startswith(f"{required[1]}  - "):
                if lines[j].strip()[2:] not in mine:
                    kept.append(lines[j])
                j += 1
            pending = [(n, d) for n, d in pending if d != depth + 2]
            if kept:
                out.append(line)
                out.extend(kept)
            i = j
            continue

        # Past the end of an object that has no required list: nothing to take off.
        if line.strip():
            pending = [(n, d) for n, d in pending if indent_of(line) >= d - 2]
        out.append(line)
        i += 1
    return "\n".join(out), changed


def main() -> None:
    source, target = sys.argv[1], sys.argv[2]
    with open(source, encoding="utf-8") as f:
        text, changed = rewrite(f.read())
    if "anyOf:\n" in text and re.search(r'- type: "null"\n', text):
        left = len(re.findall(r'anyOf:\n *- [^\n]+\n *- type: "null"', text))
        if left:
            sys.exit(f"{left} fields that may be empty are written in a way this script does not know.")
    with open(target, "w", encoding="utf-8") as f:
        f.write(text)
    print(f"Contract copied for Swift. {len(changed)} fields that may be empty: {', '.join(sorted(set(changed)))}.")


if __name__ == "__main__":
    main()
