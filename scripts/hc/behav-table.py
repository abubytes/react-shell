#!/usr/bin/env python3
"""behav-table.py ROWS.tsv [NOTES.tsv]: the markdown table for docs/hc-behaviour.md.
NOTES.tsv: item<TAB>note, appended to the `same?` cell (why a difference is expected)."""
import sys
rows = [l.rstrip("\n").split("\t") for l in open(sys.argv[1]) if l.strip()]
notes = {}
if len(sys.argv) > 2:
    for l in open(sys.argv[2]):
        if "\t" in l:
            k, v = l.rstrip("\n").split("\t", 1)
            notes[k] = v
print("| item | qs | rs | same? |")
print("|---|---|---|---|")
for r in rows:
    name, q, s, same = r[0], r[1], r[2], r[3]
    why = r[4] if len(r) > 4 else ""
    cell = same + (f" ({why})" if why else "")
    if name in notes:
        cell += " — " + notes[name]
    print(f"| `{name}` | {q or '—'} | {s or '—'} | {cell} |")
