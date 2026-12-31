#!/usr/bin/env bash
# Behaviour tests: every `qs ipc call` target, GlobalShortcut and Hyprland key bind that
# drives the shell, triggered on both sides of the lane (ref = Quickshell, cand = the
# port), comparing the reply text and what the screen did.
#
#   HC_LANE=behav HC_CPUS=0,1 scripts/hc/behav.sh [all|ipc|global|bind|status] [FILTER]
#
# Output: $HC_SCENES_OUT/../behav/<item>/{ref,cand,ref0,cand0,diff}.png + rows.tsv,
# and docs/hc-behaviour.md's table body on stdout (item | qs | rs | same?).
# Per item: a baseline shot of the item's monitor, the trigger, a shot after SETTLE,
# then the undo. "screen" = did the screen change (SSIM vs the side's own baseline
# < 99); `same?` = both replies equal (after trimming) and both screens changed or
# both did not, and, when they changed, ref-vs-cand SSIM >= 80 (the pixel lanes own
# the rest of the distance).
# The cand side gets the post-switch hypr/lib/paths.lua (M.qs -> scripts/rs-qs, the
# same edit switch-to-react-shell.sh makes) in its scratch copy, so `Paths.qs ... ipc`
# binds reach the port like they will on the real session.
set -euo pipefail
HERE=$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)
. "$HERE/lib/common.sh"
HY=$HERE/hc-hypr.sh
OUTD=$(dirname "$HC_SCENES_OUT")/behav
mkdir -p "$OUTD"
WHAT=${1:-all}; FILTER=${2:-}
RS=$HC_CAND_TREE

ipc_out() { "$HY" "$1" ipc "${@:2}" 2>&1 | sed -e 's/[[:space:]]*$//' | grep -v '^$' || true; }
vi() { "$HY" "$1" vi "${@:2}"; }
modbit() { case $1 in 125|126) echo 64 ;; 56|100) echo 8 ;; 29|97) echo 4 ;; 42|54) echo 1 ;; *) echo 0 ;; esac; }
# virtual-input's keyboard does not derive modifier state from key events, and
# Hyprland matches binds on that state: send `mods MASK` along with each modifier key.
keys() { # SIDE "29+56" : press in order, release in reverse
    local s=$1 IFS=+ k ks=() lines=() m=0
    read -ra ks <<<"$2"
    for k in "${ks[@]}"; do m=$((m | $(modbit "$k"))); lines+=("key $k 1" "mods $m" "sleep 40"); done
    lines+=("sleep ${3:-80}")
    for ((i = ${#ks[@]} - 1; i >= 0; i--)); do m=$((m & ~$(modbit "${ks[$i]}"))); lines+=("key ${ks[$i]} 0" "mods $m" "sleep 40"); done
    vi "$s" "${lines[@]}"
}
hold() { # SIDE "29+56" SHOTFILE OUT : press, shoot while held, release
    local s=$1 IFS=+ k ks=() m=0
    read -ra ks <<<"$2"
    for k in "${ks[@]}"; do m=$((m | $(modbit "$k"))); vi "$s" "key $k 1" "mods $m" "sleep 40"; done
    sleep "${SETTLE:-1.2}"
    "$HY" "$s" grab "$3" -o "$4"
    for ((i = ${#ks[@]} - 1; i >= 0; i--)); do m=$((m & ~$(modbit "${ks[$i]}"))); vi "$s" "key ${ks[$i]} 0" "mods $m" "sleep 40"; done
}
trig() { # SIDE KIND ARGS...
    local s=$1 kind=$2; shift 2
    case $kind in
        ipc) ipc_out "$s" "$@" ;;
        global) "$HY" "$s" ctl dispatch "hl.dsp.global(\"quickshell:$1\")" >/dev/null 2>&1 || true ;;
        keys) keys "$s" "$1" ;;
        none) ;;
    esac
}
ssim() { python3 -I "$HERE/score.py" "$1" "$2" ${3:+--diff "$3"} | sed -n 's/.*ssim \([0-9.]*\).*/\1/p'; }

patch_cand_paths() {
    local D f
    D=$("$HY" cand dir); f=$D/root/hypr/lib/paths.lua
    grep -q 'scripts/rs-qs' "$f" && return 0
    python3 - "$f" "$RS/scripts/rs-qs" <<'PY'
import sys
p, rsqs = sys.argv[1:]
s = open(p).read()
orig = 'M.qs = "qs -p " .. shell_quote(M.repo("quickshell"))'
assert s.count(orig) == 1, "paths.lua M.qs line changed"
open(p, "w").write(s.replace(orig, 'M.qs = shell_quote([==[' + rsqs + ']==]) .. " -p " .. shell_quote(M.repo("quickshell"))'))
PY
    "$HY" cand ctl reload >/dev/null; sleep 1
}

ROWS=$OUTD/rows.tsv
: >"$ROWS"
cell() { tr '\n' ' ' <<<"$1" | sed -e 's/|/\\|/g' -e 's/  */ /g' -e 's/ $//' | cut -c1-110; }

# item NAME KIND OUT SETTLE "TRIGGER ARGS" "UNDO KIND ARGS"
item() {
    local name=$1 kind=$2 out=$3 settle=$4 targs=$5 undo=${6:-none}
    [ -n "$FILTER" ] && [[ $name != *$FILTER* ]] && return 0
    local d=$OUTD/${name//[^A-Za-z0-9_.-]/_} s rep_ref='' rep_cand='' ch_ref ch_cand pair=''
    mkdir -p "$d"
    for s in ref cand; do
        "$HY" "$s" grab "$d/${s}0.png" -o "$out"
        local rep=''
        if [ "$kind" = hold ]; then SETTLE=$settle hold "$s" "$targs" "$d/$s.png" "$out"
        else
            # shellcheck disable=SC2086
            rep=$(trig "$s" $kind $targs)
            sleep "$settle"
            "$HY" "$s" grab "$d/$s.png" -o "$out"
        fi
        # shellcheck disable=SC2086
        [ "$undo" != none ] && { trig "$s" $undo >/dev/null; sleep 0.8; }
        # the finger-bite nag's lock countdown is wall-clock based (frozen): only a restart clears it
        [ "${RESTART:-0}" = 1 ] && { "$HY" "$s" restart-shell >/dev/null; "$HY" "$s" ready 180 >/dev/null; sleep "${HC_BOOT_SETTLE:-6}"; "$HY" "$s" ipc fingerbite dismiss >/dev/null 2>&1 || true; }
        [ $s = ref ] && rep_ref=$rep || rep_cand=$rep
    done
    ch_ref=$(ssim "$d/ref0.png" "$d/ref.png"); ch_cand=$(ssim "$d/cand0.png" "$d/cand.png")
    local cr cc same=yes why=''
    cr=$(awk "BEGIN{print ($ch_ref < 99) ? 1 : 0}"); cc=$(awk "BEGIN{print ($ch_cand < 99) ? 1 : 0}")
    if [ "$cr$cc" = 11 ]; then
        pair=$(ssim "$d/ref.png" "$d/cand.png" "$d/diff.png")
        awk "BEGIN{exit !($pair >= 80)}" || { same=no; why="pixels $pair"; }
    elif [ "$cr" != "$cc" ]; then same=no; why="screen changed only on $([ "$cr" = 1 ] && echo qs || echo rs)"; fi
    if [ "$(cell "$rep_ref")" != "$(cell "$rep_cand")" ]; then [ "$kind" = ipc ] && [ "${STATUS_LOOSE:-0}" = 1 ] && why="${why:+$why; }reply differs (data)" || { same=no; why="${why:+$why; }reply differs"; }; fi
    local scr_r scr_c
    scr_r=$([ "$cr" = 1 ] && echo "screen changed" || echo "no screen change")
    scr_c=$([ "$cc" = 1 ] && echo "screen changed${pair:+ (vs qs ssim $pair)}" || echo "no screen change")
    printf '%s\t%s\t%s\t%s\t%s\n' "$name" "$(cell "${rep_ref:+$rep_ref; }$scr_r")" "$(cell "${rep_cand:+$rep_cand; }$scr_c")" "$same" "$why" | tee -a "$ROWS"
}

"$HY" ref status >/dev/null && "$HY" cand status >/dev/null || { echo "lane $HC_LANE is not up (hc.sh up)" >&2; exit 1; }
patch_cand_paths
for s in ref cand; do "$HY" "$s" ipc fingerbite dismiss >/dev/null 2>&1 || true; done
sleep 1

L=eDP-1 M=HDMI-A-1~1 I=HDMI-A-1~2
if [ "$WHAT" = all ] || [ "$WHAT" = ipc ]; then
    item "ipc limbo toggle"            ipc $L 1.5 "limbo toggle"            "ipc limbo toggle"
    item "ipc limbo show/hide"         ipc $L 1.5 "limbo show"              "ipc limbo hide"
    item "ipc limbo holdShow/holdHide" ipc $L 1.5 "limbo holdShow"          "ipc limbo holdHide"
    item "ipc launcher toggle"         ipc $L 1.5 "launcher toggle"         "ipc launcher close"
    item "ipc launcher open/close"     ipc $L 1.5 "launcher open"           "ipc launcher close"
    item "ipc clipboard toggle"        ipc $L 1.5 "clipboard toggle"        "ipc clipboard close"
    item "ipc workstationLauncher toggle" ipc $L 1.5 "workstationLauncher toggle" "ipc workstationLauncher close"
    item "ipc pie openAt"              ipc $L 1.2 "pie openAt 960 540"      "ipc pie close"
    item "ipc snip toggle"             ipc $L 2.0 "snip toggle"             "ipc snip close"
    item "ipc volume flash"            ipc $L 0.6 "volume flash"
    item "ipc volume up"               ipc $L 0.6 "volume up"
    item "ipc oalarm toggle"           ipc $L 1.5 "oalarm toggle"           "ipc oalarm toggle"
    RESTART=1 item "ipc fingerbite check"  ipc $L 1.5 "fingerbite check"        "ipc fingerbite dismiss"
    item "ipc notifications toggle"    ipc $I 1.5 "notifications toggle"    "ipc notifications toggle"
    item "ipc notifications centre open" ipc $I 1.5 "notifications centre open" "ipc notifications centre close"
    item "ipc voicemail toggle"        ipc $I 1.5 "voicemail toggle"        "ipc voicemail toggle"
    item "ipc focusmode toggle"        ipc $L 1.5 "focusmode toggle"        "ipc focusmode toggle"
    item "ipc policypause toggle"      ipc $I 1.2 "policypause toggle"      "ipc policypause toggle"
    item "ipc promptduck toggle"       ipc $I 0.8 "promptduck toggle"       "ipc promptduck toggle"
    item "ipc keyboard togglepress"    ipc $I 1.0 "keyboard togglepress"    "ipc keyboard togglepress"
fi
if [ "$WHAT" = all ] || [ "$WHAT" = status ]; then
    STATUS_LOOSE=0
    for t in "limbo status" "limbo screens" "timeline status" "notifications status" "notifications explain Telegram hi im" \
             "toasts status" "popups status" "blockers status" "voicemail status" "focus status" "fingerbite status" \
             "oalarm status" "brightness status" "promptduck status" "policypause status" "focusmode status" "headset status" \
             "volume status" "wastemusic status" "anki status" "weather status" "wequota status" "aiusage status" \
             "weekactivity status" "alarm status" "keyboard status" "pie state" "lock status" "nosuch call"; do
        item "ipc $t" ipc $I 0.3 "$t"
    done
fi
if [ "$WHAT" = all ] || [ "$WHAT" = global ]; then
    item "global limboToggle"          global $L 1.5 limboToggle            "global limboToggle"
    item "global limboHoldShow/Hide"   global $L 1.5 limboHoldShow          "global limboHoldHide"
    item "global launcherToggle"       global $L 1.5 launcherToggle         "global launcherToggle"
    item "global clipboardToggle"      global $L 1.5 clipboardToggle        "global clipboardToggle"
    item "global workstationLauncherToggle" global $L 1.5 workstationLauncherToggle "global workstationLauncherToggle"
    item "global snipOpen"             global $L 2.0 snipOpen               "ipc snip close"
    item "global pieMenu"              global $L 1.2 pieMenu                "ipc pie close"
    item "global volumeUp"             global $L 0.6 volumeUp
    item "global volumeDown"           global $L 0.6 volumeDown
fi
if [ "$WHAT" = all ] || [ "$WHAT" = bind ]; then
    # evdev: 29 ctrl, 56 alt, 125 super, 42 shift; 21 Y, 38 L, 25 P, 47 V, 17 W, 31 S, 30 A, 34 G, 48 B
    RESTART=1 item "bind SUPER+Y (fingerbite check)"   keys $L 1.5 "125+21"      "ipc fingerbite dismiss"
    RESTART=1 item "bind SUPER+ALT+B (fingerbite check)" keys $L 1.5 "125+56+48" "ipc fingerbite dismiss"
    item "bind SUPER+ALT+L (limboToggle)"    keys $L 1.5 "125+56+38"     "keys 125+56+38"
    item "bind CTRL+ALT+G (limboToggle)"     keys $L 1.5 "29+56+34"      "keys 29+56+34"
    item "bind SUPER+P (launcher)"           keys $L 1.5 "125+25"        "ipc launcher close"
    item "bind SUPER+V (clipboard)"          keys $L 1.5 "125+47"        "ipc clipboard close"
    item "bind SUPER+W (workstation launcher)" keys $L 1.5 "125+17"      "ipc workstationLauncher close"
    item "bind SUPER+SHIFT+S (snip)"         keys $L 2.0 "125+42+31"     "ipc snip close"
    item "bind SUPER+SHIFT+A (promptduck)"   keys $I 1.0 "125+42+30"     "keys 125+42+30"
    item "bind hold CTRL+ALT (limbo peek)"   hold $L 1.5 "29+56"         "none"
    item "bind CTRL+ALT released (peek hides)" none $L 1.5 ""
fi
echo
echo "rows: $ROWS"
