#!/usr/bin/env bash
# sweep.sh SCENE "ENV1" "ENV2" ...: restart the cand shell with each HC_CAND_ENV and score SCENE.
set -uo pipefail
export HC_LANE=${HC_LANE:-lock} HC_CPUS=${HC_CPUS:-4,5} HC_CAND_TREE=${HC_CAND_TREE:-$(cd "$(dirname "$0")/../.." && pwd)}
here=$(cd "$(dirname "$0")" && pwd)
scene=$1; shift
out=${HC_SCENES_OUT:-$HOME/.cache/rs-hc/lanes/${HC_LANE:-lock}/scenes}/$scene
for e in "$@"; do
    HC_CAND_ENV="$e" "$HOME/code/rs-wt/harness/scripts/hc/hc-hypr.sh" cand restart-shell >/dev/null 2>&1
    "$HOME/code/rs-wt/harness/scripts/hc/hc-hypr.sh" cand ready 180 >/dev/null 2>&1; sleep "${HC_BOOT_SETTLE:-6}"
    "$here/hc.sh" "$scene" --cand --no-score >/dev/null 2>&1
    printf '%-24s ' "$e"
    python3 -I "$HOME/code/rs-wt/harness/scripts/hc/score.py" "$out/ref.png" "$out/cand.png" | head -1
done
