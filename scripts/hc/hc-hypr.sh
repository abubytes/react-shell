#!/usr/bin/env bash
# One headless compositor for the hill-climb harness: a lane-scoped fork of
# obsessive-rice's bin/headless-hypr.sh (private KWin --virtual host + the
# Hyprland fork running the real hypr/hyprland.lua on eDP-1 1920x1080 and
# HDMI-A-1 2560x1440 split into ~1 main / ~2 info), all in bwrap: own pid
# namespace, no network, private /tmp, /run/user and D-Bus.
#
#   hc-hypr.sh SIDE up | down | restart-shell | status | ctl ARGS | ipc T F [A]
#              | grab OUT.png [grim args] | geom MONITOR | run CMD...
#   SIDE = ref (Quickshell) | cand (react-shell port)
#
# Differences from headless-hypr.sh:
#   - instance dir per lane and side: $HC_CACHE/lanes/$HC_LANE/$SIDE
#   - the shell is started by $D/shell.sh (patched into the scratch execs.lua),
#     so the same compositor runs either qs or the port, and the shell alone runs
#     under lib/hctime.so with a frozen wall clock ($HC_TIME)
#   - state comes from one frozen fixture snapshot shared by both sides
#   - everything under nice 19 / ionice idle / taskset $HC_CPUS
# Never touches the live session: no live sockets, state or input are visible.
set -euo pipefail

HERE=$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)
. "$HERE/lib/common.sh"

SIDE=${1:?side: ref|cand}; shift
case $SIDE in ref|cand) ;; *) echo "side must be ref or cand" >&2; exit 2 ;; esac
D=$(hc_side_dir "$SIDE")
UIDN=$(id -u)
HOSTSOCK=host
XRUN=/run/user/$UIDN
ROOT=$HC_RICE_ROOT

# shellcheck source=/dev/null
. "$ROOT/scripts/lib/rice-env.sh"

render_node() {
    [ -n "${HEADLESS_RENDER_NODE:-}" ] && { echo "$HEADLESS_RENDER_NODE"; return 0; }
    local card=${AQ_DRM_DEVICES%%:*} n
    card=$(basename "${card:-none}")
    for n in /sys/class/drm/"$card"/device/drm/renderD*; do [ -e "$n" ] && { echo "/dev/dri/${n##*/}"; return 0; }; done
    for n in /dev/dri/renderD*; do [ -e "$n" ] && { echo "$n"; return 0; }; done
    return 0
}
NODE=$(render_node)
GLENV=(__EGL_VENDOR_LIBRARY_FILENAMES=/usr/share/glvnd/egl_vendor.d/50_mesa.json __GLX_VENDOR_LIBRARY_NAME=mesa)
SOFTWARE=0
if [ -z "$NODE" ] || [ "${HEADLESS_SOFTWARE:-0}" = 1 ]; then
    GLENV+=(LIBGL_ALWAYS_SOFTWARE=1 GALLIUM_DRIVER=llvmpipe MESA_LOADER_DRIVER_OVERRIDE=llvmpipe
            EGL_PLATFORM=surfaceless AQ_SOFTWARE=1)
    SOFTWARE=1
fi

alive() { [ -f "$D/$1.pid" ] && kill -0 "$(cat "$D/$1.pid")" 2>/dev/null; }
sig() { cat "$D/sig" 2>/dev/null; }
wl() { cat "$D/wayland" 2>/dev/null; }

sandbox() {
    local args=(setsid bwrap --dev-bind / / --dev /dev --ro-bind /sys /sys --unshare-pid --proc /proc)
    [ -n "$NODE" ] && args+=(--dev-bind "$NODE" "$NODE")
    [ -d /run/dbus ] && args+=(--tmpfs /run/dbus)
    [ -e /run/seatd.sock ] && args+=(--ro-bind /dev/null /run/seatd.sock)
    args+=(--unshare-net)
    # frozen /proc numbers (CPU/MEM cells would otherwise differ between the two shots)
    local f
    for f in stat meminfo; do [ -f "$HC_DIR/fixtures/proc/$f" ] && args+=(--ro-bind "$HC_DIR/fixtures/proc/$f" "/proc/$f"); done
    args+=(--tmpfs /run/user --bind "$D/run" "$XRUN" --bind "$D/tmp" /tmp --)
    hc_low "${args[@]}" "$@"
}
client() {
    bwrap --dev-bind / / --tmpfs /run/user --bind "$D/run" "$XRUN" --bind "$D/tmp" /tmp -- \
        env XDG_RUNTIME_DIR="$XRUN" WAYLAND_DISPLAY="$(wl)" QT_QPA_PLATFORM=wayland HOME="$D/home" "$@"
}
hctl() {
    client env HYPRLAND_INSTANCE_SIGNATURE="$(sig)" \
        LD_LIBRARY_PATH="${HYPRLAND_LIBDIR:+$HYPRLAND_LIBDIR:}${LD_LIBRARY_PATH:-}" hyprctl "$@"
}

marked_pids() { # pids whose environ has every given KEY=VAL
    local p want
    for p in /proc/[0-9]*; do
        local envs
        envs=$(tr '\0' '\n' 2>/dev/null <"$p/environ") || continue
        for want in "$@"; do grep -qxF "$want" <<<"$envs" || continue 2; done
        echo "${p#/proc/}"
    done
}
kill_pids() {
    [ $# -gt 0 ] || return 0
    kill -TERM "$@" 2>/dev/null || true
    for _ in $(seq 20); do
        local left=0 p
        for p in "$@"; do kill -0 "$p" 2>/dev/null && left=1; done
        [ $left = 0 ] && return 0
        sleep 0.1
    done
    kill -KILL "$@" 2>/dev/null || true
}
stop_all() {
    mapfile -t pids < <(marked_pids "RICE_HEADLESS_HYPR_DIR=$D")
    kill_pids "${pids[@]}"
    rm -f "$D"/{hypr,host,vi}.pid "$D/sig" "$D/wayland" "$D/vi.fifo"
    echo "$SIDE: stopped ${#pids[@]} process(es)"
}

seed_state() {
    local S=$D/state
    rm -rf "$S"
    hc_fixture >/dev/null
    cp -a "$HC_FIXTURE/state" "$S"
    # finger-bite: next check 6 h after the frozen clock. Its lock countdown is
    # wall-clock based, so a due check-in would sit on screen and grab all input.
    python3 - "$S/finger-bite.json" "$HC_EPOCH" <<'PY'
import json, sys, datetime
p, e = sys.argv[1], int(sys.argv[2])
try: d = json.load(open(p))
except Exception: d = {"schema_version": 1, "running": True}
d["next_check_at"] = datetime.datetime.fromtimestamp(e + 6 * 3600, datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
json.dump(d, open(p, "w"), indent=4)
PY
}

copy_root() {
    rm -rf "$D/root"
    mkdir -p "$D/root"
    for d in quickshell scripts hypr config bin state.example; do
        [ -d "$ROOT/$d" ] && rsync -a --exclude .venv --exclude node_modules --exclude __pycache__ \
            --exclude target "$ROOT/$d" "$D/root/"
    done
    ln -sfn "$D/state" "$D/root/state"
    # the headless branch starts $HC_SHELL_SH instead of qs
    local ex=$D/root/hypr/hyprland/execs.lua
    python3 - "$ex" <<'EOF'
import sys, re
p = sys.argv[1]; s = open(p).read()
old = 'hl.exec_cmd(Paths.qs .. " --no-duplicate >" .. Paths.shell_quote(log) .. " 2>&1")'
if old not in s:
    sys.exit("hc: execs.lua headless qs line not found; update copy_root()")
s = s.replace(old, 'hl.exec_cmd("sh " .. Paths.shell_quote(os.getenv("HC_SHELL_SH")) .. " >" .. Paths.shell_quote(log) .. " 2>&1")')
open(p, "w").write(s)
EOF
    # no cursor in captures (hover state still applies)
    printf '\n-- hc: hide the cursor in screenshots\nhl.config({ cursor = { invisible = true } })\n' >>"$D/root/hypr/hyprland.lua"
    # no_screen_share (clipboard, snip freeze) paints those layers black in grim captures
    sed -i -E 's/^(hl.layer_rule\(\{ match = \{ namespace = "[^"]+" \}, no_screen_share = true \}\))/-- hc: \1/' \
        "$D/root/hypr/hyprland/rules.lua"
}

write_env() {
    local real=${RICE_ENV_FILE:-${XDG_CONFIG_HOME:-$HOME/.config}/obsessive-rice/rice.env}
    { [ -f "$real" ] && cat "$real"; cat <<EOF

# --- hc overrides ---
RICE_LAPTOP_DESC=${RICE_MON_LAPTOP:-eDP-1}
RICE_LAPTOP_MODE=1920x1080
RICE_SPLIT_DESC=${RICE_SPLIT_OUTPUT:-HDMI-A-1}
RICE_SPLIT_MODE=2560x1440
AQ_DRM_DEVICES=
LIBVA_DRIVER_NAME=
VK_LOADER_DRIVERS_DISABLE=
RICE_WALLPAPER='${RICE_WALLPAPER:-}'
RICE_SOUNDS_DIR='${RICE_SOUNDS_DIR:-}'
RICE_MUSHAF_PDF='${RICE_MUSHAF_PDF:-}'
RICE_HIJRI_CLI='${RICE_HIJRI_CLI:-}'
RICE_PRAYER_CLI='${RICE_PRAYER_CLI:-}'
RICE_WORK_BROWSER=
RICE_STARDEW_HALT=
RICE_GEOCLUE_AGENT=
AW_API=http://127.0.0.1:5699/api/0
EOF
    } >"$D/rice.env"
}

# The shell launcher, run by the compositor (so it lives in the sandbox's pid
# namespace, network namespace and D-Bus session). HC_SHELL=1 marks it.
write_shell_sh() {
    hc_build_timeshim
    local common="export HC_SHELL=1 LD_PRELOAD='$HC_TIMESHIM' HC_EPOCH='$HC_EPOCH' TZ='${HC_TZ}' PATH='$HC_DIR/fixtures/bin':\"\$PATH\"
# fixture ActivityWatch (scripts/hc/fixtures/aw-server.py) on the sandbox's own loopback
python3 '$HC_DIR/fixtures/aw-server.py' 5699 >/dev/null 2>&1 &"
    if [ "$SIDE" = ref ]; then
        cat >"$D/shell.sh" <<EOF
$common
exec qs -p '$D/root/quickshell' --no-duplicate
EOF
    else
        cat >"$D/shell.sh" <<EOF
$common
# private bus, no daemon on it: the port owns org.freedesktop.Notifications as the QML shell does
export RICE_PORT_DRY_RUN=1 RICE_PORT_NOTIFY_DAEMON=1 RICE_ROOT='$D/root' NODE_ENV=production ${HC_CAND_ENV:-}
cd '$HC_CAND_TREE'
exec bun run apps/obsessive-rice/src/entry.wayland.tsx
EOF
    fi
}

host() {
    if alive host && [ -S "$D/run/$HOSTSOCK" ]; then return 0; fi
    sandbox env -i RICE_HEADLESS_HYPR_DIR="$D" PATH="$PATH" HOME="$D/home" XDG_RUNTIME_DIR="$XRUN" \
        "${GLENV[@]}" KWIN_DRM_DEVICES="$NODE" QT_QPA_PLATFORM=offscreen \
        dbus-run-session -- kwin_wayland --virtual --socket "$HOSTSOCK" --width 640 --height 480 \
        --no-lockscreen --no-global-shortcuts --no-kactivities >"$D/host.log" 2>&1 &
    echo $! >"$D/host.pid"
    for _ in $(seq 150); do
        [ -S "$D/run/$HOSTSOCK" ] && return 0
        alive host || break
        sleep 0.1
    done
    echo "host kwin failed; see $D/host.log" >&2; exit 1
}

up() {
    [ -x "$HYPRLAND_BIN" ] || { echo "no fork binary at $HYPRLAND_BIN" >&2; exit 1; }
    if alive hypr; then echo "$SIDE: already up"; return 0; fi
    mkdir -p "$D/home" "$D/tmp" "$D/run"
    chmod 700 "$D" "$D/run"
    seed_state
    copy_root
    write_env
    write_shell_sh
    [ -d "$HC_DIR/fixtures/home" ] && cp -a "$HC_DIR/fixtures/home/." "$D/home/"
    [ "$SOFTWARE" = 1 ] || host
    rm -f "$D/sig" "$D/wayland"
    rm -rf "$D/run/hypr" "$D/run/quickshell" "$D/qs.log"  # stale by-pid + fresh pid ns: qs --no-duplicate exits silently
    find "$D/run" -maxdepth 1 -name 'wayland-*' -delete
    local before host_wl=()
    before=$(ls "$D/run")
    [ "$SOFTWARE" = 1 ] || host_wl=(WAYLAND_DISPLAY="$HOSTSOCK")
    sandbox env -i RICE_HEADLESS_HYPR_DIR="$D" PATH="$PATH" HOME="$D/home" USER="${USER:-}" LANG="${LANG:-C.UTF-8}" \
        XDG_RUNTIME_DIR="$XRUN" "${host_wl[@]}" \
        LD_LIBRARY_PATH="${HYPRLAND_LIBDIR:-}" \
        "${GLENV[@]}" LIBSEAT_BACKEND=none \
        RICE_HEADLESS=1 RICE_HEADLESS_QS_LOG="$D/shell.log" HC_SHELL_SH="$D/shell.sh" \
        RICE_ENV_FILE="$D/rice.env" RICE_STATE_DIR="$D/state" QS_TIME_DIAL_PATH="$D/nodial" \
        HYPRLAND_NO_CRASHREPORTER=1 \
        dbus-run-session -- "$HYPRLAND_BIN" -c "$D/root/hypr/hyprland.lua" >"$D/hypr.log" 2>&1 &
    echo $! >"$D/hypr.pid"
    local s=
    for _ in $(seq 150); do
        s=$(ls -t "$D/run/hypr" 2>/dev/null | head -1 || true)
        [ -n "$s" ] && [ -S "$D/run/hypr/$s/.socket.sock" ] && break
        alive hypr || { echo "fork exited; tail of $D/hypr.log:" >&2; tail -30 "$D/hypr.log" >&2; exit 1; }
        sleep 0.1
    done
    [ -n "$s" ] || { echo "no hypr socket; see $D/hypr.log" >&2; exit 1; }
    echo "$s" >"$D/sig"
    comm -13 <(echo "$before" | sort) <(ls "$D/run" | sort) | grep -E '^wayland-[0-9]+$' | head -1 >"$D/wayland" || true
    sleep 1
    hctl output create headless "${RICE_MON_LAPTOP:-eDP-1}" >/dev/null
    hctl output create headless "${RICE_SPLIT_OUTPUT:-HDMI-A-1}" >/dev/null
    vi_start
    echo "$SIDE: up (lane $HC_LANE, $D)"
}

# One long-lived virtual pointer + keyboard per instance, fed through $D/vi.fifo.
# A pointer that exists only for one click is useless: the seat gains the
# pointer capability when it appears, and the shell binds wl_pointer only after
# the first motion already went by, so it never gets enter/button events.
vi_start() {
    local vi=$HC_CACHE/lib/virtual-input
    [ -x "$vi" ] || { echo "no $vi (hc.sh setup builds it)" >&2; return 1; }
    if [ -f "$D/vi.pid" ] && kill -0 "$(cat "$D/vi.pid")" 2>/dev/null; then return 0; fi
    rm -f "$D/vi.fifo"; mkfifo "$D/vi.fifo"
    # holder keeps the fifo open for writing so the reader never sees EOF
    RICE_HEADLESS_HYPR_DIR="$D" setsid sleep infinity >"$D/vi.fifo" 2>/dev/null &
    RICE_HEADLESS_HYPR_DIR="$D" setsid bash -c "$(declare -f client wl); D='$D' XRUN='$XRUN'; client '$vi' <'$D/vi.fifo'" >"$D/vi.log" 2>&1 &
    echo $! >"$D/vi.pid"
    sleep 0.5
    # one motion so the seat has a pointer position before the shell maps
    printf 'move 10 10 100 100\nsleep 50\n' >"$D/vi.fifo"
}
vi_send() { # vi_send LINE...: queue lines, wait for their sleeps to pass
    vi_start
    local total=0 l
    for l in "$@"; do
        printf '%s\n' "$l" >"$D/vi.fifo"
        case $l in "sleep "*) total=$((total + ${l#sleep })) ;; *) total=$((total + 15)) ;; esac
    done
    sleep "$(awk "BEGIN{print $total/1000}")"
}

restart_shell() {
    mapfile -t pids < <(marked_pids "RICE_HEADLESS_HYPR_DIR=$D" "HC_SHELL=1")
    kill_pids "${pids[@]}"
    write_shell_sh
    hctl dispatch "hl.dsp.exec_cmd(\"sh '$D/shell.sh' >'$D/shell.log' 2>&1\")" >/dev/null
}

shell_ready() { # wait until the shell answers ipc
    for _ in $(seq "${1:-120}"); do
        if [ "$SIDE" = ref ]; then
            grep -q "Configuration Loaded" "$D/shell.log" 2>/dev/null && [ -n "$(marked_pids "RICE_HEADLESS_HYPR_DIR=$D" "HC_SHELL=1")" ] && return 0
        else
            [ -S "$D/run/obsessive-rice-port.sock" ] && return 0
        fi
        sleep 0.5
    done
    echo "$SIDE: shell not ready; tail $D/shell.log:" >&2; tail -20 "$D/shell.log" >&2; return 1
}

ipc() {
    if [ "$SIDE" = ref ]; then
        client qs -p "$D/root/quickshell" ipc call "$@"
    else
        client bun "$HC_CAND_TREE/apps/obsessive-rice/scripts/ipc.ts" "$@"
    fi
}

grab() { # grab OUT [grim args...]
    local out=$1; shift
    client grim "$@" "$D/grab.png"
    mv "$D/grab.png" "$out"
}

geom() {
    hctl -j monitors all | python3 -c '
import json, sys
for m in json.load(sys.stdin):
    if m["name"] == sys.argv[1]:
        print("%d,%d %dx%d" % (m["x"], m["y"], m["width"], m["height"]))' "$1"
}

case ${1:-} in
    up) up ;;
    down) stop_all ;;
    restart-shell) restart_shell ;;
    ready) shell_ready "${2:-120}" ;;
    status) alive hypr && echo "$SIDE up sig $(sig) wayland $(wl) dir $D" || { echo "$SIDE down"; exit 1; } ;;
    ctl) shift; hctl "$@" ;;
    ipc) shift; ipc "$@" ;;
    grab) shift; grab "$@" ;;
    geom) geom "$2" ;;
    run) shift; client env HYPRLAND_INSTANCE_SIGNATURE="$(sig)" "$@" ;;
    dir) echo "$D" ;;
    vi) shift; vi_send "$@" ;;
    *) sed -n '2,20p' "$0"; exit 2 ;;
esac
