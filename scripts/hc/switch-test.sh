#!/usr/bin/env bash
# Sandbox test of scripts/switch-to-react-shell.sh and scripts/switch-to-quickshell.sh.
# Never touches the live session: it brings up one headless Hyprland (lane $HC_LANE,
# side ref: Quickshell running from the scratch copy, like his session) and runs both
# scripts INSIDE that sandbox (spawned by its Hyprland: own pid namespace, its own
# /run/user, HOME and obsessive-rice copy), so "stop Quickshell" can only see the
# sandbox's qs and every edit lands in the scratch copy.
#
#   HC_LANE=behavsw HC_CPUS=0,1 scripts/hc/switch-test.sh
#
# Checks: switch exit 0; no qs left; one port; it answers ipc; it runs production (no
# dry run); paths.lua carries the rs-qs M.qs; backup = original; a Paths.qs bind
# (SUPER+Y) and a global bind (SUPER+ALT+L) reach the port; execs.lua's autostart
# expression (in the reloaded config) starts the port after it is killed, and
# --no-duplicate keeps one; CTRL+SUPER+R restarts it; idle CPU/memory of the
# production port; undo exit 0; paths.lua byte-identical to obsessive-rice's; qs back
# and answering, no port left, SUPER+Y reaches qs again; a second undo is harmless.
set -uo pipefail
HERE=$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)
export HC_LANE=${HC_LANE:-behavsw}
. "$HERE/lib/common.sh"
HY=$HERE/hc-hypr.sh
RS=$HC_CAND_TREE
OUTD=$(dirname "$HC_SCENES_OUT")/switch-test
mkdir -p "$OUTD"
"$HY" ref status >/dev/null 2>&1 || "$HY" ref up
"$HY" ref ready 180 >/dev/null
sleep "${HC_BOOT_SETTLE:-6}"
D=$("$HY" ref dir)
ROOT=$D/root
UIDN=$(id -u)
pass=0 fail=0
ok() { echo "PASS  $*"; pass=$((pass + 1)); }
bad() { echo "FAIL  $*"; fail=$((fail + 1)); }
check() { local what=$1; shift; if "$@" >/dev/null 2>&1; then ok "$what"; else bad "$what"; fi; }
has() { local pat=$1; shift; "$@" 2>/dev/null | grep -qE -- "$pat"; }

# run a script inside the sandbox (child of its Hyprland), wait, keep its log
inbox() { # TAG TIMEOUT_S <<script
    local tag=$1 t=$2
    cat >"$D/tmp/$tag.sh"
    rm -f "$D/tmp/$tag.rc" "$D/tmp/$tag.log"
    "$HY" ref ctl dispatch "hl.dsp.exec_cmd([==[bash /tmp/$tag.sh >/tmp/$tag.log 2>&1; echo \$? >/tmp/$tag.rc]==])" >/dev/null
    for _ in $(seq $((t * 2))); do [ -f "$D/tmp/$tag.rc" ] && break; sleep 0.5; done
    cp -f "$D/tmp/$tag.log" "$OUTD/$tag.log" 2>/dev/null || true
    cat "$D/tmp/$tag.rc" 2>/dev/null || echo timeout
}
# what the sandbox's pid namespace holds: "qs PID" for the scratch config, "rs PID" for the port
probe() {
    inbox probe 30 >/dev/null <<EOF
for p in /proc/[0-9]*; do
  a=\$(tr '\0' ' ' <\$p/cmdline 2>/dev/null) || continue
  case \$a in
    "qs -p $ROOT/quickshell"*) echo qs \${p#/proc/} ;;
    *obsessive-rice/src/entry.wayland.tsx*) echo rs \${p#/proc/} ;;
  esac
done
EOF
    cat "$D/tmp/probe.log"
}
rs_ipc() { "$HY" ref run env XDG_RUNTIME_DIR=/run/user/$UIDN "$RS/scripts/rs-qs" ipc call "$@"; }
qs_ipc() { "$HY" ref run qs -p "$ROOT/quickshell" ipc call "$@"; }
modbit() { case $1 in 125|126) echo 64 ;; 56|100) echo 8 ;; 29|97) echo 4 ;; 42|54) echo 1 ;; *) echo 0 ;; esac; }
keys() { # "29+125+19": press in order (with `mods`, which virtual-input needs for binds), release in reverse
    local IFS=+ k ks=() l=() m=0; read -ra ks <<<"$1"
    for k in "${ks[@]}"; do m=$((m | $(modbit "$k"))); l+=("key $k 1" "mods $m" "sleep 40"); done; l+=("sleep 80")
    for ((i = ${#ks[@]} - 1; i >= 0; i--)); do m=$((m & ~$(modbit "${ks[$i]}"))); l+=("key ${ks[$i]} 0" "mods $m" "sleep 40"); done
    "$HY" ref vi "${l[@]}"; }
autostart() { # execs.lua's normal-branch autostart, evaluated by the (reloaded) config's own Lua
    "$HY" ref ctl eval 'local Paths = require("lib.paths"); hl.exec_cmd("bash -lc " .. Paths.shell_quote(Paths.qs .. " --no-duplicate | tee /tmp/qs-log"))'
}
count() { grep -c "^$1 " <<<"$2"; }

orig_sha=$(sha256sum "$HC_RICE_ROOT/hypr/lib/paths.lua" | cut -d' ' -f1)
check "scratch paths.lua starts as obsessive-rice's own" test "$(sha256sum "$ROOT/hypr/lib/paths.lua" | cut -d' ' -f1)" = "$orig_sha"
check "Quickshell answers before the switch" has visible qs_ipc limbo status
check "qs running in the sandbox" test "$(count qs "$(probe)")" -ge 1

# ---- switch ----------------------------------------------------------------------
rc=$(inbox switch 180 <<<"RS_RICE_ROOT='$ROOT' '$RS/scripts/switch-to-react-shell.sh'")
echo "--- switch log"; sed 's/^/    /' "$OUTD/switch.log"
check "switch exit 0 (rc $rc)" test "$rc" = 0
after=$(probe)
check "no Quickshell left" test "$(count qs "$after")" = 0
check "one port process" test "$(count rs "$after")" = 1
check "port answers ipc (limbo status)" has visible rs_ipc limbo status
check "paths.lua M.qs -> rs-qs" grep -q "scripts/rs-qs" "$ROOT/hypr/lib/paths.lua"
BK=$D/home/.cache/rs-hc/backup/latest
check "backup + manifest written" test -f "$BK/paths.lua" -a -f "$BK/manifest"
check "backup is the original paths.lua" test "$(sha256sum "$BK/paths.lua" | cut -d' ' -f1)" = "$orig_sha"
inbox penv 20 >/dev/null <<'EOF'
p=$(cat "$XDG_RUNTIME_DIR/rs-shell.pid")
tr '\0' '\n' </proc/$p/environ | grep -E '^(NODE_ENV|RICE_PORT_DRY_RUN)=' || true
EOF
echo "    port env: $(tr '\n' ' ' <"$D/tmp/penv.log")"
check "port runs production, not a dry run" bash -c "grep -qx NODE_ENV=production '$D/tmp/penv.log' && ! grep -q RICE_PORT_DRY_RUN '$D/tmp/penv.log'"

rs_ipc fingerbite dismiss >/dev/null 2>&1
keys 125+21; sleep 2
fb=$(rs_ipc fingerbite status 2>&1 | tr '\n' ' ' | cut -c1-160)
echo "    port fingerbite status after SUPER+Y: $fb"
check "SUPER+Y (Paths.qs ipc bind) reaches the port" grep -q 'active=true' <<<"$fb"
rs_ipc fingerbite dismiss >/dev/null 2>&1
v0=$(rs_ipc limbo status | grep -o '"manual_visible": [a-z]*')
keys 125+56+38; sleep 1
v1=$(rs_ipc limbo status | grep -o '"manual_visible": [a-z]*')
check "SUPER+ALT+L (global quickshell:limboToggle) reaches the port ($v0 -> $v1)" test "$v0" != "$v1"
keys 125+56+38; sleep 1

inbox kill 30 >/dev/null <<<"'$RS/scripts/rs-qs' kill"; sleep 1
check "port stopped for the autostart test" test "$(count rs "$(probe)")" = 0
autostart >/dev/null 2>&1
for _ in $(seq 90); do rs_ipc limbo status >/dev/null 2>&1 && break; sleep 0.5; done
check "execs.lua autostart expression starts the port" has visible rs_ipc limbo status
p1=$(grep '^rs ' <<<"$(probe)" | cut -d' ' -f2)
autostart >/dev/null 2>&1; sleep 4
check "--no-duplicate: a second autostart keeps one port" test "$(count rs "$(probe)")" = 1

keys 29+125+19; sleep 3     # CTRL+SUPER+R: killall ... qs quickshell; QS &
for _ in $(seq 90); do rs_ipc limbo status >/dev/null 2>&1 && break; sleep 0.5; done
now=$(probe); p2=$(grep '^rs ' <<<"$now" | cut -d' ' -f2)
check "CTRL+SUPER+R restarts the port (pid $p1 -> $p2)" bash -c "[ -n '$p2' ] && [ '$p1' != '$p2' ] && [ $(count rs "$now") = 1 ]"

# ---- resource use: production port, idle, 60 s -------------------------------------
sleep 20
inbox cpu 120 >/dev/null <<'EOF'
p=$(cat "$XDG_RUNTIME_DIR/rs-shell.pid"); hz=$(getconf CLK_TCK)
ticks() { local s=0 q; for q in "$@"; do [ -r /proc/$q/stat ] && s=$((s + $(awk '{print $14+$15}' /proc/$q/stat))); done; echo $s; }
kids=$(pgrep -P $p | tr '\n' ' ')
a=$(ticks $p); b=$(ticks $kids); sleep 60; a2=$(ticks $p); b2=$(ticks $kids)
awk -v a=$a -v a2=$a2 -v b=$b -v b2=$b2 -v h=$hz 'BEGIN{printf "cpu %.2f%% of one core (children %.2f%%)\n", (a2-a)/h/60*100, (b2-b)/h/60*100}'
awk '/^(Pss|Rss):/{printf "%s %d MB  ", $1, $2/1024} END{print ""}' /proc/$p/smaps_rollup
for k in $kids; do echo "child: $(tr '\0' ' ' </proc/$k/cmdline | cut -c1-60) Pss $(awk '/^Pss:/{print int($2/1024)}' /proc/$k/smaps_rollup) MB"; done
EOF
echo "--- idle, production port, headless, 60 s"; sed 's/^/    /' "$OUTD/cpu.log"

# ---- undo ----------------------------------------------------------------------------
rc=$(inbox undo 180 <<<"RS_RICE_ROOT='$ROOT' '$RS/scripts/switch-to-quickshell.sh'")
echo "--- undo log"; sed 's/^/    /' "$OUTD/undo.log"
check "undo exit 0 (rc $rc)" test "$rc" = 0
check "paths.lua byte-identical to obsessive-rice's" test "$(sha256sum "$ROOT/hypr/lib/paths.lua" | cut -d' ' -f1)" = "$orig_sha"
after=$(probe)
check "no port left" test "$(count rs "$after")" = 0
check "Quickshell running" test "$(count qs "$after")" -ge 1
check "Quickshell answers ipc" has visible qs_ipc limbo status
qs_ipc fingerbite dismiss >/dev/null 2>&1; keys 125+21; sleep 2
echo "    qs fingerbite status after SUPER+Y: $(qs_ipc fingerbite status 2>&1 | tr '\n' ' ' | cut -c1-160)"
rc=$(inbox undo2 60 <<<"RS_RICE_ROOT='$ROOT' '$RS/scripts/switch-to-quickshell.sh'")
check "a second undo is harmless (rc $rc, paths.lua unchanged)" test "$(sha256sum "$ROOT/hypr/lib/paths.lua" | cut -d' ' -f1)" = "$orig_sha"
echo
echo "switch-test: $pass passed, $fail failed (logs in $OUTD)"
[ $fail = 0 ]
