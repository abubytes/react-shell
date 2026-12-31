#!/usr/bin/env python3
"""table.py [SCENES_DIR] [--notes notes.tsv]: markdown table of every scene's score.json.

notes.tsv: scene<TAB>module<TAB>note (optional, from the inventory)."""
import json, os, sys

d = os.path.expanduser(sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith("--") else "~/.cache/rs-hc/scenes")
notes = {}
if "--notes" in sys.argv:
    for line in open(sys.argv[sys.argv.index("--notes") + 1]):
        if line.strip() and not line.startswith("#"):
            sc, mod, note = (line.rstrip("\n").split("\t") + ["", ""])[:3]
            notes[sc] = (mod, note)
rows = []
for sc in sorted(os.listdir(d)):
    p = os.path.join(d, sc, "score.json")
    if os.path.isfile(p):
        r = json.load(open(p))
        mod, note = notes.get(sc, ("", ""))
        rows.append((r["ssim"], sc, mod, r, note))
print("| module | scene | ssim (primary) | px | same | notes |")
print("|---|---|---|---|---|---|")
for s, sc, mod, r, note in sorted(rows, key=lambda x: (x[2], x[1])):
    print(f"| {mod} | `{sc}` | {s:.2f} | {r['px']:.2f} | {r['same']:.2f} | {note} |")
