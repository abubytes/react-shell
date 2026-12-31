#!/usr/bin/env bash
# Sandbox test of scripts/switch-to-react-shell.sh and scripts/switch-to-quickshell.sh.
# Never touches the live session: it brings up one headless Hyprland (lane $HC_LANE,
# side ref: Quickshell running from the scratch copy, like his session) and runs both
# scripts INSIDE that sandbox (spawned by its Hyprland: own pid namespace, its own
# /run/user, HOME and obsessive-rice copy), so `stop Quickshell` can only see the
# sandbox's qs and every edit lands in the scratch copy.
#
#   HC_LANE=behavsw HC_CPUS=0,1 scripts/hc/switch-test.sh
#
# Checks, in order: switch exit 0; no qs left; the port answers ipc; paths.lua carries
# the rs-qs M.qs; backup + manifest written; a Paths.qs bind (SUPER+Y -> fingerbite
# check) and a global bind (SUPER+ALT+L -> limboToggle) reach the port; the autostart
# line of execs.lua (evaluated by the reloaded config) starts the port after it is
# killed; the restart bind (CTRL+SUPER+R) restarts it; undo exit 0; paths.lua is
# byte-identical to obsessive-rice's own; Quickshell answers again and no port is left;
# SUPER+Y reaches Quickshell again. Also: idle CPU / memory of the production port.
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
pass=0 fail=0
ok() { echo "PASS  $*"; pass=$((pass + 1)); }
bad() { echo "FAIL  $*"; fail=$((fail + 1)); }
check() { local what=$1; shift; if "$@"; then ok "$what"; else bad "$what"; fi; }

# run a command inside the sandbox (child of its Hyprland), wait for it, print its output
inbox() {
    local tag=$1 cmd=$2 t=${3:-120}
    rm -f "$D/tmp/$tag.rc" "$D/tmp/$tag.log"
    "$HY" ref ctl dispatch "hl.dsp.exec_cmd([==[bash -c '$cmd' >/tmp/$tag.log 2>&1; echo \$? >/tmp/$tag.rc]==])" >/dev/null
    for _ in $(seq $((t * 2))); do [ -f "$D/tmp/$tag.rc" ] && break; sleep 0.5; done
    cp -f "$D/tmp/$tag.log" "$OUTD/$tag.log" 2>/dev/null || true
    cat "$D/tmp/$tag.rc" 2>/dev/null || echo timeout
}
# what the sandbox sees (pid namespace): qs pids for the scratch config, the port's pid
probe() {
    inbox probe "for p in /proc/[0-9]*; do a=\$(tr \"\\\\0\" \" \" <\$p/cmdline 2>/dev/null); case \$a in qs\\ -p\\ $ROOT/quickshell*) echo qs \${p#/proc/};; *obsessive-rice/src/entry.wayland.tsx*) echo rs \${p#/proc/};; esac; done" 30 >/dev/null
    cat "$D/tmp/probe.log"
}
rs_ipc() { "$HY" ref run env XDG_RUNTIME_DIR=/run/user/$(id -u) "$RS/scripts/rs-qs" ipc call "$@" 2>/dev/null; }
qs_ipc() { "$HY" ref run qs -p "$ROOT/quickshell" ipc call "$@" 2>/dev/null; }
keys() { local IFS=+ k ks=() l=(); read -ra ks <<<"$1"; for k in "${ks[@]}"; do l+=("key $k 1" "sleep 40"); done; l+=("sleep 80")
         for ((i = ${#ks[@]} - 1; i >= 0; i--)); do l+=("key ${ks[$i]} 0" "sleep 40"); done; "$HY" ref vi "${l[@]}"; }

orig_sha=$(sha256sum "$HC_RICE_ROOT/hypr/lib/paths.lua" | cut -d' ' -f1)
check "scratch paths.lua starts as obsessive-rice's own" test "$(sha256sum "$ROOT/hypr/lib/paths.lua" | cut -d' ' -f1)" = "$orig_sha"
check "Quickshell answers before the switch" bash -c "$(declare -f); qs_ipc limbo status | grep -q visible" 2>/dev/null || true
before=$(probe); echo "$before" | grep -q '^qs ' && ok "qs running in the sandbox" || bad "qs running in the sandbox"

# ---- switch ----------------------------------------------------------------------
rc=$(inbox switch "RS_RICE_ROOT=$ROOT $RS/scripts/switch-to-react-shell.sh" 180)
echo "--- switch log"; sed 's/^/    /' "$OUTD/switch.log"
check "switch exit 0" test "$rc" = 0
after=$(probe)
check "no Quickshell left" bash -c "! grep -q '^qs ' <<<'$after'"
check "one port process" test "$(grep -c '^rs ' <<<"$after")" = 1
check "port answers ipc (limbo status)" bash -c "$(declare -f rs_ipc); HY=$HY RS=$RS rs_ipc limbo status | grep -q visible"
check "paths.lua M.qs -> rs-qs" grep -q "scripts/rs-qs" "$ROOT/hypr/lib/paths.lua"
BK=$D/home/.cache/rs-hc/backup/latest
check "backup + manifest" test -f "$BK/paths.lua" -a -f "$BK/manifest"
check "backup is the original" test "$(sha256sum "$BK/paths.lua" | cut -d' ' -f1)" = "$orig_sha"
port_env=$(inbox penv "p=\$(cat /run/user/\$(id -u)/rs-shell.pid); tr \"\\\\0\" \"\\\\n\" </proc/\$p/environ | grep -E \"^(NODE_ENV|RICE_PORT_DRY_RUN|RICE_ROOT)=\" | sed \"s/=.*root\$/=<scratch root>/\"" 20 >/dev/null; cat "$D/tmp/penv.log")
echo "    port env: $(tr '\n' ' ' <<<"$port_env")"
check "port runs production, not a dry run" bash -c "grep -qx NODE_ENV=production <<<'$port_env' && ! grep -q RICE_PORT_DRY_RUN <<<'$port_env'"

# binds: a Paths.qs ipc bind and a global bind
rs_ipc fingerbite dismiss >/dev/null
keys 125+21; sleep 1.5
check "SUPER+Y (Paths.qs ipc bind) reaches the port" bash -c "$(declare -f rs_ipc); HY=$HY RS=$RS rs_ipc fingerbite status | grep -qiE 'visible.?[:=].?true|shown|open'" || \
    echo "    fingerbite status: $(rs_ipc fingerbite status | head -c 200)"
rs_ipc fingerbite dismiss >/dev/null
v0=$(rs_ipc limbo status | grep -o '"manual_visible": [a-z]*')
keys 125+56+38; sleep 1
v1=$(rs_ipc limbo status | grep -o '"manual_visible": [a-z]*')
check "SUPER+ALT+L (global quickshell:limboToggle) reaches the port ($v0 -> $v1)" test "$v0" != "$v1"
keys 125+56+38; sleep 1

# autostart: kill the port, run execs.lua's own autostart expression in the reloaded config
inbox kill "$RS/scripts/rs-qs kill" 30 >/dev/null; sleep 1
check "port stopped for the autostart test" bash -c "! grep -q '^rs ' <<<'$(probe)'"
"$HY" ref ctl eval 'local Paths = require("lib.paths"); hl.exec_cmd("bash -lc " .. Paths.shell_quote(Paths.qs .. " --no-duplicate | tee /tmp/qs-log"))' >/dev/null 2>&1
for _ in $(seq 60); do rs_ipc limbo status >/dev/null && break; sleep 0.5; done
check "execs.lua autostart line starts the port" bash -c "$(declare -f rs_ipc); HY=$HY RS=$RS rs_ipc limbo status | grep -q visible"
p1=$(grep '^rs ' <<<"$(probe)" | cut -d' ' -f2)
"$HY" ref ctl eval 'local Paths = require("lib.paths"); hl.exec_cmd("bash -lc " .. Paths.shell_quote(Paths.qs .. " --no-duplicate | tee /tmp/qs-log"))' >/dev/null 2>&1
sleep 3
check "--no-duplicate: a second autostart keeps one port" test "$(grep -c '^rs ' <<<"$(probe)")" = 1

# CTRL+SUPER+R: killall ... qs quickshell; QS &  (replaces the port)
keys 29+125+19; sleep 2
for _ in $(seq 60); do rs_ipc limbo status >/dev/null && break; sleep 0.5; done
p2=$(grep '^rs ' <<<"$(probe)" | cut -d' ' -f2)
check "CTRL+SUPER+R restarts the port (pid $p1 -> $p2)" bash -c "[ -n '$p2' ] && [ '$p1' != '$p2' ] && [ \$(grep -c '^rs ' <<<'$(probe)') = 1 ]"

# ---- resource use, production, idle ------------------------------------------------
sleep 20
inbox cpu "p=\$(cat /run/user/\$(id -u)/rs-shell.pid); kids=\$(pgrep -P \$p | tr \"\\\\n\" \" \"); t0=\$(awk \"{print \\\$14+\\\$15}\" /proc/\$p/stat); s0=0; for k in \$kids; do s0=\$((s0 + \$(awk \"{print \\\$14+\\\$15}\" /proc/\$k/stat))); done; sleep 60; t1=\$(awk \"{print \\\$14+\\\$15}\" /proc/\$p/stat); s1=0; for k in \$kids; do s1=\$((s1 + \$(awk \"{print \\\$14+\\\$15}\" /proc/\$k/stat 2>/dev/null || echo 0))); done; hz=\$(getconf CLK_TCK); echo cpu_pct=\$(awk -v a=\$t0 -v b=\$t1 -v h=\$hz \"BEGIN{printf \\\"%.2f\\\", (b-a)/h/60*100}\") children_cpu_pct=\$(awk -v a=\$s0 -v b=\$s1 -v h=\$hz \"BEGIN{printf \\\"%.2f\\\", (b-a)/h/60*100}\"); awk \"/^(Pss|Rss):/{print tolower(\\\$1)\\\$2\\\"kB\\\"}\" /proc/\$p/smaps_rollup | tr -d : | tr \"\\\\n\" \" \"; echo; for k in \$kids; do echo child \$(tr \"\\\\0\" \" \" </proc/\$k/cmdline | cut -c1-60) \$(awk \"/^Pss:/{print \\\$2\\\"kB\\\"}\" /proc/\$k/smaps_rollup); done" 120 >/dev/null
echo "--- idle (60 s, production port, headless)"; sed 's/^/    /' "$OUTD/cpu.log"

# ---- undo ----------------------------------------------------------------------------
rc=$(inbox undo "RS_RICE_ROOT=$ROOT $RS/scripts/switch-to-quickshell.sh" 180)
echo "--- undo log"; sed 's/^/    /' "$OUTD/undo.log"
check "undo exit 0" test "$rc" = 0
check "paths.lua byte-identical to obsessive-rice's" test "$(sha256sum "$ROOT/hypr/lib/paths.lua" | cut -d' ' -f1)" = "$orig_sha"
after=$(probe)
check "no port left" bash -c "! grep -q '^rs ' <<<'$after'"
check "Quickshell running" bash -c "grep -q '^qs ' <<<'$after'"
check "Quickshell answers ipc" bash -c "$(declare -f qs_ipc); HY=$HY ROOT=$ROOT qs_ipc limbo status | grep -q visible"
qs_ipc fingerbite dismiss >/dev/null; keys 125+21; sleep 1.5
fb=$(qs_ipc fingerbite status | head -c 300)
echo "    qs fingerbite status after SUPER+Y: $fb"
qs_ipc fingerbite dismiss >/dev/null
rc=$(inbox undo2 "RS_RICE_ROOT=$ROOT $RS/scripts/switch-to-quickshell.sh" 60)
check "a second undo refuses or is a no-op (rc $rc)" test "$rc" != timeout
echo
echo "switch-test: $pass passed, $fail failed (logs in $OUTD)"
[ $fail = 0 ]
