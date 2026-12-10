#!/usr/bin/env bash
# Bundles demo/web.tsx and screenshots it in headless Chrome: shot-web.sh <out.png>
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
bun build demo/web.tsx --target=browser --production --outfile="$work/web.js" >/dev/null
echo '<!doctype html><meta charset=utf8><style>body{margin:0;font-family:"IBM Plex Sans",sans-serif;font-size:14px;color:#f1f5f9}</style><div id=app></div><script src="web.js"></script>' >"$work/index.html"
ls -l "$work/web.js" | awk '{print "bundle bytes:", $5}'
google-chrome --headless=new --disable-gpu --no-sandbox --user-data-dir="$work/profile" --window-size=400,500 --virtual-time-budget=1500 --screenshot="$work/shot.png" "file://$work/index.html" >/dev/null 2>&1
ffmpeg -y -v error -i "$work/shot.png" -vf crop=400:400:0:0 "$1"
