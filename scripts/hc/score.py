#!/usr/bin/env python3
"""score.py REF CAND [--diff OUT.png] [--json OUT.json] [--label NAME]

Primary metric (the hill-climb number): pixel similarity
    px = 100 * (1 - mean(|ref - cand|) / 255)   over all RGB channels
Identical images give exactly 100.00. Also printed:
    ssim  mean SSIM of the luma, 8x8 box windows (Wang et al. constants), in %
    same  share of pixels whose max channel difference is <= 8, in %
If sizes differ, both are padded to the larger size with magenta (counted as
difference), so a size mismatch always costs points.
The diff png is ref | cand | heat (difference x4, red = cand brighter, blue = ref brighter).
"""
import argparse
import json
import sys

import numpy as np
from PIL import Image


def load(p):
    return np.asarray(Image.open(p).convert("RGB"), dtype=np.float64)


def pad(a, h, w):
    if a.shape[0] == h and a.shape[1] == w:
        return a
    out = np.zeros((h, w, 3)); out[..., 0] = 255; out[..., 2] = 255
    out[: a.shape[0], : a.shape[1]] = a
    return out


def box_mean(x, k=8):
    # mean over k x k windows (valid region), via 2D cumulative sums
    c = np.cumsum(np.cumsum(np.pad(x, ((1, 0), (1, 0))), axis=0), axis=1)
    s = c[k:, k:] - c[:-k, k:] - c[k:, :-k] + c[:-k, :-k]
    return s / (k * k)


def ssim(a, b):
    ya = a @ [0.299, 0.587, 0.114]
    yb = b @ [0.299, 0.587, 0.114]
    if min(ya.shape) < 8:
        return 100.0 if np.array_equal(ya, yb) else 0.0
    c1, c2 = (0.01 * 255) ** 2, (0.03 * 255) ** 2
    ma, mb = box_mean(ya), box_mean(yb)
    va = box_mean(ya * ya) - ma * ma
    vb = box_mean(yb * yb) - mb * mb
    cov = box_mean(ya * yb) - ma * mb
    s = ((2 * ma * mb + c1) * (2 * cov + c2)) / ((ma * ma + mb * mb + c1) * (va + vb + c2))
    return float(100 * s.mean())


def score(a, b):
    h, w = max(a.shape[0], b.shape[0]), max(a.shape[1], b.shape[1])
    sized = a.shape == b.shape
    a, b = pad(a, h, w), pad(b, h, w)
    d = np.abs(a - b)
    return {
        "px": float(100 * (1 - d.mean() / 255)),
        "ssim": ssim(a, b),
        "same": float(100 * (d.max(axis=2) <= 8).mean()),
        "size_match": sized,
        "w": w, "h": h,
    }, a, b


def diff_png(a, b, out):
    sd = (b - a).mean(axis=2)
    heat = np.zeros_like(a)
    heat[..., 0] = np.clip(sd * 4, 0, 255)
    heat[..., 2] = np.clip(-sd * 4, 0, 255)
    heat[..., 1] = np.clip(np.abs(a - b).max(axis=2) * 4, 0, 255) * 0.35
    sep = np.full((a.shape[0], 4, 3), 255.0)
    Image.fromarray(np.concatenate([a, sep, b, sep, heat], axis=1).astype(np.uint8)).save(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("ref"); ap.add_argument("cand")
    ap.add_argument("--diff"); ap.add_argument("--json"); ap.add_argument("--label", default="")
    o = ap.parse_args()
    r, a, b = score(load(o.ref), load(o.cand))
    if o.diff:
        diff_png(a, b, o.diff)
    if o.json:
        with open(o.json, "w") as f:
            json.dump(dict(r, label=o.label), f)
    lab = (o.label + " ") if o.label else ""
    print(f"{lab}px {r['px']:.2f}  ssim {r['ssim']:.2f}  same {r['same']:.2f}"
          + ("" if r["size_match"] else f"  SIZE MISMATCH -> {r['w']}x{r['h']}"))


if __name__ == "__main__":
    sys.exit(main())
