#!/usr/bin/env python3
"""score.py REF CAND [DIFF.png] -> pixel similarity of two same-size PNGs.

similarity = share of pixels whose largest channel difference is <= TOL (default 16),
in percent. Also prints the mean absolute error. Writes a diff heat map if asked."""
import sys
import numpy as np
from PIL import Image

TOL = int(__import__('os').environ.get('HC_TOL', '16'))
a = np.asarray(Image.open(sys.argv[1]).convert('RGB'), dtype=np.int16)
b = np.asarray(Image.open(sys.argv[2]).convert('RGB'), dtype=np.int16)
if a.shape != b.shape:
    print(f"size mismatch {a.shape} vs {b.shape}")
    sys.exit(1)
d = np.abs(a - b).max(axis=2)
sim = 100.0 * (d <= TOL).mean()
mae = np.abs(a - b).mean()
print(f"{sim:.3f} mae={mae:.3f}")
if len(sys.argv) > 3:
    heat = np.zeros(a.shape, dtype=np.uint8)
    heat[..., 0] = np.clip(d * 4, 0, 255)
    heat[..., 1] = (a.mean(axis=2) / 3).astype(np.uint8)
    Image.fromarray(heat).save(sys.argv[3])
