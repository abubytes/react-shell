# shellcheck shell=bash
# Shared by switch-to-react-shell.sh and switch-to-quickshell.sh (sourced; needs $RS).
say() { echo "switch: $*"; }
die() { echo "switch: $*" >&2; exit 1; }
shq() { printf "'%s'" "${1//\'/\'\\\'\'}"; }

RUN=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}
if [ -z "${HYPRLAND_INSTANCE_SIGNATURE:-}" ]; then
    HYPRLAND_INSTANCE_SIGNATURE=$(ls -t "$RUN/hypr" 2>/dev/null | head -1 || true)
fi
[ -n "$HYPRLAND_INSTANCE_SIGNATURE" ] && [ -S "$RUN/hypr/$HYPRLAND_INSTANCE_SIGNATURE/.socket.sock" ] \
    || die "no running Hyprland session found in $RUN/hypr"
export HYPRLAND_INSTANCE_SIGNATURE
hypr() { hyprctl "$@"; }

# obsessive-rice root: the -c path of this session's Hyprland (<root>/hypr/hyprland.lua)
if [ -z "${RS_RICE_ROOT:-}" ]; then
    hpid=$(head -1 "$RUN/hypr/$HYPRLAND_INSTANCE_SIGNATURE/hyprland.lock" 2>/dev/null || true)
    conf=$([ -n "$hpid" ] && tr '\0' '\n' <"/proc/$hpid/cmdline" 2>/dev/null | grep -A1 -x -- '-c' | tail -1 || true)
    case $conf in */hypr/hyprland.lua) RS_RICE_ROOT=$(dirname "$(dirname "$conf")") ;; esac
fi
RICE=$(readlink -f "${RS_RICE_ROOT:-$HOME/code/obsessive-rice}")
PATHS=$RICE/hypr/lib/paths.lua
[ -f "$PATHS" ] || die "no $PATHS"
BACKUP_ROOT=${RS_BACKUP_DIR:-$HOME/.cache/rs-hc/backup}
# the line switch-to-react-shell.sh replaces, and the marker it leaves above the new one
ORIG_LINE='M.qs = "qs -p " .. shell_quote(M.repo("quickshell"))'
MARK='-- react-shell: M.qs runs the port (scripts/switch-to-react-shell.sh; undo: scripts/switch-to-quickshell.sh)'

# Lua long string, so the command needs no escaping
start_cmd() {
    say "start: $1"
    hypr dispatch "hl.dsp.exec_cmd([==[$1]==])" >/dev/null && return 0
    # Hyprland would not take it: start it ourselves, detached, so a shell still runs
    say "hyprctl dispatch failed; starting it directly"
    setsid -f bash -c "$1" </dev/null >/dev/null 2>&1
}
qs_start_cmd() { echo "bash -lc $(shq "qs -p $(shq "$RICE/quickshell") --no-duplicate | tee /tmp/qs-log")"; }

# this config's Quickshell processes (argv0 qs/quickshell, -p <rice>/quickshell)
qs_pids() {
    local p a
    for p in /proc/[0-9]*; do
        mapfile -d '' -t a <"$p/cmdline" 2>/dev/null || continue
        [ ${#a[@]} -ge 3 ] || continue
        case $(basename "${a[0]}") in qs|quickshell) ;; *) continue ;; esac
        local i
        for ((i = 1; i < ${#a[@]} - 1; i++)); do
            if [ "${a[$i]}" = -p ] && [ "$(readlink -f "${a[$((i + 1))]}" 2>/dev/null)" = "$RICE/quickshell" ]; then
                echo "${p#/proc/}"; break
            fi
        done
    done
}
pgrep_qs_running() { [ -n "$(qs_pids)" ]; }
qs_stop() {
    local pids
    mapfile -t pids < <(qs_pids)
    [ ${#pids[@]} -gt 0 ] || { say "Quickshell was not running"; return 0; }
    say "stopping Quickshell: ${pids[*]}"
    kill -TERM "${pids[@]}" 2>/dev/null || true
    for _ in $(seq 50); do pgrep_qs_running || return 0; sleep 0.1; done
    mapfile -t pids < <(qs_pids)
    [ ${#pids[@]} -gt 0 ] && kill -KILL "${pids[@]}" 2>/dev/null || true
    sleep 0.3
}
wait_qs() {
    for _ in $(seq "$1"); do
        qs -p "$RICE/quickshell" ipc call limbo status >/dev/null 2>&1 && return 0
        sleep 0.5
    done
    return 1
}

rs_pid() { "$RS/scripts/rs-qs" list | sed -n 's/^react-shell port pid //p'; }
rs_pid_line() { local p; p=$(rs_pid); echo "${p:+pid $p}"; }
rs_stop() { "$RS/scripts/rs-qs" kill; }
wait_rs() {
    for _ in $(seq "$1"); do
        "$RS/scripts/rs-qs" ipc call limbo status >/dev/null 2>&1 && return 0
        sleep 0.5
    done
    say "react-shell did not answer ipc"
    return 1
}

hypr_reload() {
    say "hyprctl reload"
    hypr reload >/dev/null || return 1
    sleep 1
    local errs
    errs=$(hypr configerrors 2>/dev/null || true)
    if [ -n "$errs" ] && ! grep -qiE '^\s*(no errors|)\s*$' <<<"$errs"; then say "configerrors: $errs"; fi
}
