#!/usr/bin/env bash
# Point the current shell at the running headless Hyprland instance.
#
#   source scripts/hypr-env.sh      # then: hyprctl monitors, bun run ..., grim
#   scripts/hypr-env.sh             # just print the export lines
#
# Exports XDG_RUNTIME_DIR, WAYLAND_DISPLAY, HYPRLAND_INSTANCE_SIGNATURE, adds
# ~/.local/bin to PATH, and unsets DISPLAY so nothing falls back to an X server.

_hypr_env_alive() { # <signature>
    local pid
    [[ -n $1 && -r $XDG_RUNTIME_DIR/hypr/$1/hyprland.lock ]] || return 1
    read -r pid <"$XDG_RUNTIME_DIR/hypr/$1/hyprland.lock"
    # Only ever attach to the headless instance, never some other Hyprland.
    [[ -r /proc/$pid/cmdline ]] && tr '\0' ' ' <"/proc/$pid/cmdline" | grep -q 'headless\.conf'
}

_hypr_env_load() {
    export XDG_RUNTIME_DIR="/run/user/$(id -u)"
    local envfile=$XDG_RUNTIME_DIR/headless-hyprland.env key value sig="" wl="" lock

    # 1. The file written by the systemd service.
    if [[ -r $envfile ]]; then
        while IFS='=' read -r key value; do
            case $key in
                WAYLAND_DISPLAY) wl=$value ;;
                HYPRLAND_INSTANCE_SIGNATURE) sig=$value ;;
            esac
        done <"$envfile"
    fi

    # 2. Otherwise, the newest live headless instance in the runtime dir.
    if ! _hypr_env_alive "$sig"; then
        sig="" wl=""
        while IFS= read -r lock; do
            local candidate
            candidate=$(basename "$(dirname "$lock")")
            if _hypr_env_alive "$candidate"; then
                sig=$candidate
                wl=$(sed -n 2p "$lock")
                break
            fi
        done < <(find "$XDG_RUNTIME_DIR/hypr" -mindepth 2 -maxdepth 2 -name hyprland.lock \
            -printf '%T@ %p\n' 2>/dev/null | sort -rn | cut -d' ' -f2-)
    fi

    [[ -n $sig && -n $wl ]] || return 1
    export WAYLAND_DISPLAY=$wl HYPRLAND_INSTANCE_SIGNATURE=$sig
    unset DISPLAY
    [[ :$PATH: == *":$HOME/.local/bin:"* ]] || export PATH="$HOME/.local/bin:$PATH"
}

if _hypr_env_load; then
    if [[ ${BASH_SOURCE[0]} == "$0" ]]; then
        printf 'export XDG_RUNTIME_DIR=%q\nexport WAYLAND_DISPLAY=%q\nexport HYPRLAND_INSTANCE_SIGNATURE=%q\n' \
            "$XDG_RUNTIME_DIR" "$WAYLAND_DISPLAY" "$HYPRLAND_INSTANCE_SIGNATURE"
    fi
    unset -f _hypr_env_load _hypr_env_alive
else
    echo "hypr-env: no running headless Hyprland (systemctl --user start headless-hyprland.service)" >&2
    unset -f _hypr_env_load _hypr_env_alive
    return 1 2>/dev/null || exit 1
fi
