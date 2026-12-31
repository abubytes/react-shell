#!/usr/bin/env python3
"""table.py [SCENES_DIR] [--notes notes.tsv] [--noise NOISE_DIR]: markdown table of every scene's score.json.

--noise: a second ref-only run (HC_SCENES_OUT=NOISE_DIR hc.sh all --ref --no-score);
adds a column with ref-vs-ref-rerun ssim (the noise floor of that scene).

notes.tsv: scene<TAB>module<TAB>note (optional, from the inventory)."""
import json, os, sys

d = os.path.expanduser(sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith("--") else "~/.cache/rs-hc/scenes")
notes = {}
if "--notes" in sys.argv:
    for line in open(sys.argv[sys.argv.index("--notes") + 1]):
        if line.strip() and not line.startswith("#"):
            sc, mod, note = (line.rstrip("\n").split("\t") + ["", ""])[:3]
            notes[sc] = (mod, note)
noise_dir = os.path.expanduser(sys.argv[sys.argv.index("--noise") + 1]) if "--noise" in sys.argv else None
if noise_dir:
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import score as _score
rows = []
for sc in sorted(os.listdir(d)):
    p = os.path.join(d, sc, "score.json")
    if os.path.isfile(p):
        r = json.load(open(p))
        mod, note = notes.get(sc, ("", ""))
        rows.append((r["ssim"], sc, mod, r, note))
def noise(sc):
    if not noise_dir:
        return ""
    a, b = os.path.join(d, sc, "ref.png"), os.path.join(noise_dir, sc, "ref.png")
    if not (os.path.isfile(a) and os.path.isfile(b)):
        return "n/a"
    return f"{_score.score(_score.load(a), _score.load(b))[0]['ssim']:.2f}"
print("| module | scene | ssim (primary) | px | same |" + (" ref rerun ssim |" if noise_dir else "") + " notes |")
print("|---|---|---|---|---|" + ("---|" if noise_dir else "") + "---|")
for s, sc, mod, r, note in sorted(rows, key=lambda x: (x[2], x[1])):
    print(f"| {mod} | `{sc}` | {s:.2f} | {r['px']:.2f} | {r['same']:.2f} |" + (f" {noise(sc)} |" if noise_dir else "") + f" {note} |")
