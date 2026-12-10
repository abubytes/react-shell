#!/usr/bin/env bash
# ExecStartPost for headless-hyprland.service: wait for IPC, make sure the
# HEADLESS-1 output exists, then publish the connection env for clients.
set -euo pipefail

: "${MAINPID:?must be run by systemd (MAINPID unset)}"
: "${XDG_RUNTIME_DIR:?}"
HYPRCTL=${HYPRCTL:-$HOME/.local/bin/hyprctl}
OUTPUT=HEADLESS-1
ENV_FILE=$XDG_RUNTIME_DIR/headless-hyprland.env

sig="" wl=""
for _ in $(seq 150); do
    kill -0 "$MAINPID" 2>/dev/null || { echo "Hyprland exited during startup" >&2; exit 1; }
    for lock in "$XDG_RUNTIME_DIR"/hypr/*/hyprland.lock; do
        [[ -r $lock ]] || continue
        { read -r pid && read -r socket; } <"$lock" || continue
        if [[ $pid == "$MAINPID" ]]; then
            sig=$(basename "$(dirname "$lock")")
            wl=$socket
        fi
    done
    [[ -n $sig ]] && "$HYPRCTL" -i "$sig" version >/dev/null 2>&1 && break
    sleep 0.2
done
[[ -n $sig && -n $wl ]] || { echo "timed out waiting for Hyprland IPC" >&2; exit 1; }

has_output() { "$HYPRCTL" -i "$sig" monitors | grep -q "^Monitor $OUTPUT "; }

has_output || "$HYPRCTL" -i "$sig" output create headless "$OUTPUT"
for _ in $(seq 50); do
    has_output && break
    sleep 0.2
done
has_output || { echo "$OUTPUT was not created" >&2; exit 1; }

"$HYPRCTL" -i "$sig" dispatch 'hl.dsp.focus({ workspace = 1 })' >/dev/null || true

printf 'WAYLAND_DISPLAY=%s\nHYPRLAND_INSTANCE_SIGNATURE=%s\nXDG_RUNTIME_DIR=%s\n' \
    "$wl" "$sig" "$XDG_RUNTIME_DIR" >"$ENV_FILE.tmp"
mv "$ENV_FILE.tmp" "$ENV_FILE"
echo "ready: WAYLAND_DISPLAY=$wl HYPRLAND_INSTANCE_SIGNATURE=$sig"
