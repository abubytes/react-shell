#!/usr/bin/env bash
# hc.sh: headless hill-climb scenes, Quickshell (ref) vs the react-shell port (cand).
#
#   hc.sh list                         scene names (scenes.sh)
#   hc.sh up | down | status | reset   the lane's compositor pair (reset = down + fresh state + up)
#   hc.sh <scene>... [--ref|--cand|--both] [--no-score]
#   hc.sh all [--both]                 every scene, then docs table via score.py
#   hc.sh restart [--ref|--cand]       restart only the shell(s) (after editing the port)
#   hc.sh ipc SIDE TARGET FN [ARGS]    qs ipc / port ipc inside one instance
#   hc.sh shot SIDE MON OUT.png        raw grab of one monitor
#
# Output: $HC_SCENES_OUT/<scene>/{ref,cand,diff}.png + score.json
#         (lane main: ~/.cache/rs-hc/scenes; lane X: ~/.cache/rs-hc/lanes/X/scenes).
# Lanes: HC_LANE=<name> gives an isolated compositor pair, state copy and output
# dir; HC_CAND_TREE defaults to the worktree this script is in. See docs/hc-harness.md.
set -euo pipefail
HERE=$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)
. "$HERE/lib/common.sh"
HY=$HERE/hc-hypr.sh
VI=$HC_CACHE/lib/virtual-input

sides_from() { # parse --ref/--cand/--both (default both)
    SIDES=(ref cand); NOSCORE=0; ARGS=()
    for a in "$@"; do
        case $a in
            --ref) SIDES=(ref) ;; --cand) SIDES=(cand) ;; --both) SIDES=(ref cand) ;;
            --no-score) NOSCORE=1 ;;
            *) ARGS+=("$a") ;;
        esac
    done
}

setup() {
    hc_build_timeshim
    if [ ! -x "$VI" ]; then
        mkdir -p "$(dirname "$VI")"
        (cd "$HC_CAND_TREE" && bun -e "import {buildVirtualInput} from './packages/native/test/virtual-input.ts'; console.log(buildVirtualInput())" >/dev/null)
        cp "$HC_CAND_TREE/packages/native/build/virtual-input" "$VI"
    fi
    if [ ! -f "$HC_CAND_TREE/packages/native/build/libreact_shell_native.so" ]; then
        (cd "$HC_CAND_TREE" && hc_low bun install >/dev/null && hc_low bun run --cwd packages/native build >/dev/null)
    fi
    hc_fixture >/dev/null
}

up_side() {
    local s=$1
    if "$HY" "$s" status >/dev/null 2>&1; then return 0; fi
    "$HY" "$s" up
}
ensure_up() {
    setup
    local s
    for s in "${SIDES[@]}"; do up_side "$s"; done
    for s in "${SIDES[@]}"; do "$HY" "$s" ready 180 >/dev/null; done
}

# ---- helpers the scenes use (SIDE is set) --------------------------------
ipc() { "$HY" "$SIDE" ipc "$@" >/dev/null 2>&1 || true; }
ctl() { "$HY" "$SIDE" ctl "$@"; }
mon_xy() { # MON -> "x y w h" (layout coords)
    "$HY" "$SIDE" ctl -j monitors | python3 -c '
import json, sys
for m in json.load(sys.stdin):
    if m["name"] == sys.argv[1]: print(m["x"], m["y"], m["width"], m["height"])' "$1"
}
_box() { "$HY" "$SIDE" ctl -j monitors | python3 -c '
import json, sys
ms = json.load(sys.stdin)
x0 = min(m["x"] for m in ms); y0 = min(m["y"] for m in ms)
x1 = max(m["x"] + m["width"] for m in ms); y1 = max(m["y"] + m["height"] for m in ms)
print(x0, y0, x1 - x0, y1 - y0)'; }
vi() { "$HY" "$SIDE" vi "$@"; }
# pointer to monitor-local x y (hover); click adds a left press/release
point() {
    local m=$1 x=$2 y=$3 mx my mw mh bx by bw bh
    read -r mx my mw mh < <(mon_xy "$m")
    read -r bx by bw bh < <(_box)
    vi "move $((mx + x - bx)) $((my + y - by)) $bw $bh" "sleep 80"
}
hover() { point "$@"; }
click() {
    point "$@"
    vi "button 272 1" "sleep 60" "button 272 0" "sleep 60"
}
rclick() { point "$@"; vi "button 273 1" "sleep 60" "button 273 0" "sleep 60"; }
scroll() { point "$1" "$2" "$3"; vi "scroll 0 $4" "sleep 60"; }
key() { vi "key $1 1" "sleep 30" "key $1 0" "sleep 30"; } # evdev code, e.g. 1 = Esc
tmpf() { # NAME VALUE: write a file into the instance's private /tmp (flag files)
    local D; D=$("$HY" "$SIDE" dir); printf '%s' "$2" >"$D/tmp/$1"; touch -d "@$HC_EPOCH" "$D/tmp/$1"; } # mtime = take start = frozen now
tmprm() { local D; D=$("$HY" "$SIDE" dir); rm -f "$D/tmp/$1"; }
plate_task() { # id of the first plate task in the instance's life.json
    local D; D=$("$HY" "$SIDE" dir)
    python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); t=[t for t in d.get("tasks",[]) if not t.get("project_ids")]; print(t[0]["id"] if t else "")' "$D/state/runtime/life.json"; }
park() { point HDMI-A-1~1 1900 1400; } # pointer somewhere neutral (main screen corner)
notify() { # notify-send on the instance's private session bus
    local D p addr=
    D=$("$HY" "$SIDE" dir)
    for p in /proc/[0-9]*; do
        local e
        e=$(tr '\0' '\n' 2>/dev/null <"$p/environ") || continue
        grep -qxF "HC_SHELL=1" <<<"$e" && grep -qxF "RICE_HEADLESS_HYPR_DIR=$D" <<<"$e" || continue
        addr=$(sed -n 's/^DBUS_SESSION_BUS_ADDRESS=//p' <<<"$e"); break
    done
    [ -n "$addr" ] || { echo "notify: no shell bus" >&2; return 1; }
    "$HY" "$SIDE" run env DBUS_SESSION_BUS_ADDRESS="$addr" timeout 5 notify-send "$@" || true
}
shell_restart() { "$HY" "$SIDE" restart-shell; "$HY" "$SIDE" ready 180 >/dev/null; sleep "${HC_BOOT_SETTLE:-6}"; }

. "$HERE/scenes.sh"

grab_scene() { # SCENE OUTFILE
    local D tmp
    D=$("$HY" "$SIDE" dir)
    tmp=$D/scene-grab.png
    "$HY" "$SIDE" grab "$tmp" -o "$OUT"
    python3 -I "$HERE/crop.py" "$tmp" "$2" "${CROP:-}"
}

run_scene() {
    local scene=$1 s dir
    declare -F "scene_$scene" >/dev/null || { echo "no scene $scene (hc.sh list)" >&2; return 2; }
    dir=$HC_SCENES_OUT/$scene; mkdir -p "$dir"
    for s in "${SIDES[@]}"; do
        SIDE=$s; OUT=eDP-1; CROP=; SETTLE=1.2; RESTART_AFTER=0
        unset -f enter leave 2>/dev/null || true
        enter() { :; }; leave() { :; }
        "scene_$scene"
        ipc fingerbite dismiss   # it pops up on its own at boot; scenes that want it call check
        park
        enter
        sleep "$SETTLE"
        grab_scene "$scene" "$dir/$s.png"
        leave
        if [ "$RESTART_AFTER" = 1 ]; then shell_restart; fi
    done
    printf '%s\n' "$OUT ${CROP:-full} lane=$HC_LANE time=$HC_TIME cand=$HC_CAND_TREE" >"$dir/meta.txt"
    if [ "$NOSCORE" = 0 ] && [ -f "$dir/ref.png" ] && [ -f "$dir/cand.png" ]; then
        python3 -I "$HERE/score.py" "$dir/ref.png" "$dir/cand.png" --diff "$dir/diff.png" --json "$dir/score.json" --label "$scene"
    fi
}

cmd=${1:-}
[ -n "$cmd" ] || { sed -n '2,17p' "$0"; exit 2; }
shift || true
case $cmd in
    list) declare -F | sed -n 's/^declare -f scene_//p' ;;
    up) sides_from "$@"; ensure_up; for s in "${SIDES[@]}"; do "$HY" "$s" status; done ;;
    down) sides_from "$@"; for s in "${SIDES[@]}"; do "$HY" "$s" down; done ;;
    status) for s in ref cand; do "$HY" "$s" status || true; done ;;
    reset) sides_from "$@"; for s in "${SIDES[@]}"; do "$HY" "$s" down; done; sleep 1; ensure_up; sleep "${HC_BOOT_SETTLE:-6}" ;;
    restart) sides_from "$@"; ensure_up; for s in "${SIDES[@]}"; do SIDE=$s shell_restart; done ;;
    ipc) s=$1; shift; "$HY" "$s" ipc "$@" ;;
    shot) "$HY" "$1" grab "$(readlink -f "$3")" -o "$2" ;;
    all)
        # fresh state first, so scores do not depend on what ran before
        sides_from "$@"; for s in "${SIDES[@]}"; do "$HY" "$s" down >/dev/null; done; ensure_up; sleep "${HC_BOOT_SETTLE:-6}"
        mapfile -t names < <(declare -F | sed -n 's/^declare -f scene_//p')
        for n in "${names[@]}"; do echo "== $n"; run_scene "$n" || echo "scene $n failed" >&2; done
        ;;
    *)
        sides_from "$cmd" "$@"; ensure_up
        for n in "${ARGS[@]}"; do run_scene "$n"; done
        ;;
esac
