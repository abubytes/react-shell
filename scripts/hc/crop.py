#!/usr/bin/env python3
"""crop.py IN OUT [x,y,w,h]: copy IN to OUT (RGB), cropped to the monitor-local box."""
import sys
from PIL import Image

src, dst = sys.argv[1], sys.argv[2]
box = sys.argv[3] if len(sys.argv) > 3 else ""
im = Image.open(src).convert("RGB")
if box:
    x, y, w, h = (int(v) for v in box.split(","))
    im = im.crop((x, y, x + w, y + h))
im.save(dst, optimize=False, compress_level=1)
