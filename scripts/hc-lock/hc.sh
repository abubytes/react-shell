#!/usr/bin/env bash
# Lock/snip lane scenes on top of the shared harness (~/code/rs-wt/harness/scripts/hc/hc.sh):
# defines extra scene_* functions, then runs hc.sh with the same arguments.
#   scripts/hc-lock/hc.sh lock-main lock-info ...   (HC_LANE=lock by default)
set -euo pipefail
export HC_LANE=${HC_LANE:-lock} HC_CPUS=${HC_CPUS:-4,5}
export HC_CAND_TREE=${HC_CAND_TREE:-$(cd "$(dirname "$(readlink -f "$0")")/../.." && pwd)}
HC_HARNESS=${HC_HARNESS:-$HOME/code/rs-wt/harness/scripts/hc}

# Session lock: every screen; the main (largest) one is the interactive one.
_lock() { OUT=$1; CROP=${2:-}; SETTLE=2.5; RESTART_AFTER=0
    enter() { ipc lock activate; }; leave() { ipc lock forceDeactivate; sleep 0.5; }; }
scene_lock-laptop() { _lock eDP-1; }
scene_lock-main()   { _lock HDMI-A-1~1; }
scene_lock-info()   { _lock HDMI-A-1~2; }
scene_lock-card()   { _lock HDMI-A-1~1 "620,380,680,640"; }
scene_lock-hover()  { _lock HDMI-A-1~1 "620,380,680,640"
    enter() { ipc lock activate; sleep 1.5; hover HDMI-A-1~1 960 802; }; }
scene_lock-alarmtab() { _lock HDMI-A-1~1; SETTLE=2.5
    enter() { ipc lock activate; sleep 1.5; click HDMI-A-1~1 104 36; }; }
# Day closed: the sleep setup (orange), then a bad wake time -> "use HH:MM".
scene_lock-daydone() { _lock HDMI-A-1~1; SETTLE=2.0; RESTART_AFTER=1
    enter() { hc_ref_dryrun; ipc lock dayDone; }; leave() { ipc lock forceDeactivate; }; }
scene_lock-daydone-error() { _lock HDMI-A-1~1 "620,300,680,840"; SETTLE=1.5; RESTART_AFTER=1
    enter() { hc_ref_dryrun; ipc lock dayDone; sleep 1.5; click HDMI-A-1~1 900 814; key 2; key 2; key 28; }; leave() { ipc lock forceDeactivate; }; }

# Snip: frozen screen, full dim; then a held drag (four slabs + accent frame).
scene_snip-laptop() { OUT=eDP-1; SETTLE=2.0; enter() { ipc snip open; }; leave() { ipc snip close; key 1; }; }
scene_snip-main()   { OUT=HDMI-A-1~1; SETTLE=2.0; enter() { ipc snip open; }; leave() { ipc snip close; key 1; }; }
scene_snip-drag()   { OUT=HDMI-A-1~1; SETTLE=1.0
    enter() { ipc snip open; sleep 1.5; point HDMI-A-1~1 500 300; vi "button 272 1" "sleep 80"; point HDMI-A-1~1 900 620; point HDMI-A-1~1 1300 700; }
    leave() { vi "button 272 0" "sleep 80"; key 1; ipc snip close; }; }

# The same snip scenes over an identical picture (testcard.ts on the 'overlay' layer), cropped
# below the top bar, so only the overlay itself is compared. Needs the screenshot layer's
# no_screen_share rule off in both scratch configs (hc_unshare below), or grabs are black.
CARD=${HC_CARD:-${HC_CACHE:-$HOME/.cache/rs-hc}/lanes/$HC_LANE/assets/card.png}
_card_on() { "$HY" "$SIDE" run bun "$HC_CAND_TREE/scripts/hc-lock/testcard.ts" HDMI-A-1~1 "$CARD" >/dev/null 2>&1 & sleep 2.5; }
_card_off() { pkill -f "hc-lock/testcard.ts HDMI-A-1~1" 2>/dev/null || true; sleep 0.3; }
hc_unshare() { local D; D=$("$HY" "$SIDE" dir)
    if grep -q '^hl.layer_rule({ match = { namespace = "quickshell:screenshot" }, no_screen_share' "$D/root/hypr/hyprland/rules.lua"; then
        sed -i 's/^hl.layer_rule({ match = { namespace = "quickshell:screenshot" }, no_screen_share = true })/-- hc: &/' "$D/root/hypr/hyprland/rules.lua"
        "$HY" "$SIDE" ctl reload >/dev/null; sleep 1
    fi; }
# The port only logs the timeline CLI's sleep/wake (dry run); make the ref's scratch copy do
# the same, or a day-done scene really closes the ref's day and every later scene differs.
hc_ref_dryrun() { [ "$SIDE" = ref ] || return 0; local f; f=$("$HY" ref dir)/root/scripts/timeline/timeline.mjs
    grep -q 'hc: dry run' "$f" || sed -i '1a if (["sleep", "wake"].includes(process.argv[2])) { console.log("hc: dry run"); process.exit(0); }' "$f"; }
scene_card() { OUT=HDMI-A-1~1; CROP="0,40,1920,1400"; SETTLE=0.5; enter() { _card_on; }; leave() { _card_off; }; }
scene_snip-card() { OUT=HDMI-A-1~1; CROP="0,40,1920,1400"; SETTLE=1.5
    enter() { hc_unshare; _card_on; ipc fingerbite dismiss; sleep 0.5; ipc snip open; }; leave() { ipc snip close; key 1; _card_off; }; }
scene_snip-card-drag() { OUT=HDMI-A-1~1; CROP="0,40,1920,1400"; SETTLE=1.0
    enter() { hc_unshare; _card_on; ipc fingerbite dismiss; sleep 0.5; ipc snip open; sleep 1.5; point HDMI-A-1~1 500 300; vi "button 272 1" "sleep 80"; point HDMI-A-1~1 900 620; point HDMI-A-1~1 1300 700; }
    leave() { vi "button 272 0" "sleep 80"; key 1; ipc snip close; _card_off; }; }

[ -n "${HC_EXTRA_SCENES:-}" ] && . "$HC_EXTRA_SCENES"
set -- "$@"
. "$HC_HARNESS/hc.sh"
