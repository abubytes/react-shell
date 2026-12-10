#!/usr/bin/env bash
# ExecStart for headless-hyprland.service.
#
# Aquamarine (Hyprland's backend) needs a DRM device to allocate buffers even
# for purely headless outputs. We give it the kernel's virtual `vkms` device and
# nothing else:
#   - AQ_DRM_DEVICES pins it to the vkms card.
#   - We only grant this user an ACL on that card. The real GPU (card0) stays
#     inaccessible, so the machine's physical/VM display cannot be touched.
#   - LIBSEAT_BACKEND=noop means no seatd/logind session and no VT switching.
set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
HYPRLAND_BIN=${HYPRLAND_BIN:-$HOME/.local/bin/Hyprland}
CONFIG=${HYPRLAND_CONFIG:-$HOME/.config/hypr/headless.conf}

vkms_card() {
    local c
    for c in /sys/devices/platform/vkms/drm/card*; do
        [[ -e $c ]] && { echo "/dev/dri/${c##*/}"; return 0; }
    done
    return 1
}

if ! vkms_card >/dev/null; then
    # Load vkms only after the display manager's Xorg is up. Xorg then hot-adds
    # vkms and holds DRM master on it, which is fine (Hyprland renders without
    # master). The reverse order could leave Xorg unable to start.
    if systemctl is-enabled --quiet display-manager.service 2>/dev/null; then
        for _ in $(seq 60); do
            pgrep -x Xorg >/dev/null && break
            sleep 1
        done
        sleep 5
    fi
    if ! sudo -n modprobe vkms; then
        echo "cannot load vkms; try: sudo apt-get install linux-modules-extra-$(uname -r)" >&2
        exit 1
    fi
    udevadm settle
    sleep 2
fi

CARD=$(vkms_card) || { echo "vkms loaded but no DRM card appeared" >&2; exit 1; }
sudo -n setfacl -m "u:$(id -un):rw" "$CARD"

rm -f "$XDG_RUNTIME_DIR/headless-hyprland.env"
unset WAYLAND_DISPLAY DISPLAY HYPRLAND_INSTANCE_SIGNATURE

export LIBSEAT_BACKEND=noop
export AQ_DRM_DEVICES=$CARD
# Keep this compositor's environment out of the systemd user manager / D-Bus,
# where other services would inherit it. The shims cover the one code path that
# ignores HYPRLAND_NO_SD_VARS.
export HYPRLAND_NO_SD_VARS=1
export PATH="$SCRIPT_DIR/hypr-shims:$PATH"

exec "$HYPRLAND_BIN" --config "$CONFIG"
