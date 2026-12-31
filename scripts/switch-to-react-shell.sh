#!/usr/bin/env bash
# Make the react-shell port (apps/obsessive-rice) the desktop shell instead of Quickshell.
# Undo with scripts/switch-to-quickshell.sh.
#
#   scripts/switch-to-react-shell.sh [--plan]
#
# What it does, in this order (stops at the first failure and puts Quickshell back):
#  1. backs up obsessive-rice/hypr/lib/paths.lua to ~/.cache/rs-hc/backup/<time>/
#     (`latest` points at it) with a manifest of what was changed;
#  2. points `M.qs` in that file at scripts/rs-qs. Every Quickshell entry point in the
#     Hyprland config goes through M.qs: the autostart (hyprland/execs.lua), the
#     `ipc call` binds, and the CTRL+SUPER+R restart bind; the `global quickshell:*`
#     binds reach the port's GlobalShortcuts with no change. `luac -p` checks it;
#  3. stops this session's Quickshell (`qs -p <rice>/quickshell`) with SIGTERM;
#  4. starts the port the way the autostart now does, as a child of Hyprland
#     (`bash -lc "<M.qs> --no-duplicate | tee /tmp/qs-log"`): production, not a dry run;
#  5. one `hyprctl reload` so the binds pick up the new M.qs, then `hyprctl configerrors`;
#  6. waits until the port answers `ipc call limbo status`.
# --plan prints the steps and touches nothing.
#
# Env: RS_RICE_ROOT (default: the -c path of this session's Hyprland, else
# ~/code/obsessive-rice), RS_BACKUP_DIR (default ~/.cache/rs-hc/backup).
# -E: the ERR trap (rollback) must also fire for a failure inside a function
# (hypr_reload, start_cmd, qs_stop); without it set -e exits with no rollback.
set -Eeuo pipefail

RS=$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/.." && pwd)
PLAN=0; [ "${1:-}" = --plan ] && PLAN=1
. "$RS/scripts/switch-lib.sh"

say "react-shell tree: $RS"
say "obsessive-rice:   $RICE"
say "Hyprland:         ${HYPRLAND_INSTANCE_SIGNATURE:-?}"
grep -qF -- "$MARK" "$PATHS" && die "paths.lua already points at react-shell (undo: scripts/switch-to-quickshell.sh)"
grep -qxF "$ORIG_LINE" "$PATHS" || die "M.qs line in $PATHS is not the expected one; not touching it:
  want: $ORIG_LINE"
[ -x "$RS/scripts/rs-qs" ] || die "missing $RS/scripts/rs-qs"
[ -f "$RS/packages/native/build/libreact_shell_native.so" ] || say "native lib missing: rs-qs builds it on start"

if [ $PLAN = 1 ]; then
    cat <<EOF
plan:
  backup  $PATHS -> $BACKUP_ROOT/<time>/paths.lua
  edit    $PATHS: M.qs = shell_quote("$RS/scripts/rs-qs") .. " -p " .. ...
  stop    $(qs_pids | tr '\n' ' ')(qs -p $RICE/quickshell)
  start   bash -lc "'$RS/scripts/rs-qs' -p '$RICE/quickshell' --no-duplicate | tee /tmp/qs-log"
  reload  hyprctl reload; hyprctl configerrors
EOF
    exit 0
fi

BK=$BACKUP_ROOT/$(date +%Y%m%d-%H%M%S)
mkdir -p "$BK"
cp -p "$PATHS" "$BK/paths.lua"
{
    echo "rice=$RICE"
    echo "react_shell=$RS"
    echo "file=$PATHS"
    echo "sha256_before=$(sha256sum "$PATHS" | cut -d' ' -f1)"
    echo "switched_at=$(date -Is)"
    echo "hyprland=${HYPRLAND_INSTANCE_SIGNATURE:-}"
} >"$BK/manifest"
ln -sfn "$BK" "$BACKUP_ROOT/latest"
say "backup: $BK"

rollback() {
    trap - ERR
    set +e
    say "failed; putting Quickshell back"
    cp -p "$BK/paths.lua" "$PATHS"
    rs_stop
    # reload before starting qs, as the undo does: a reload during qs startup can segfault it
    hypr reload >/dev/null 2>&1 || say "hyprctl reload failed"
    pgrep_qs_running || start_cmd "$(qs_start_cmd)"
    exit 1
}
trap rollback ERR

python3 - "$PATHS" "$ORIG_LINE" "$MARK" "$RS/scripts/rs-qs" <<'PY'
import sys
p, orig, mark, rsqs = sys.argv[1:]
s = open(p).read()
assert "]==]" not in rsqs
new = mark + "\n" + 'M.qs = shell_quote([==[' + rsqs + ']==]) .. " -p " .. shell_quote(M.repo("quickshell"))'
assert s.count(orig) == 1
open(p, "w").write(s.replace(orig, new))
PY
echo "sha256_after=$(sha256sum "$PATHS" | cut -d' ' -f1)" >>"$BK/manifest"
luac -p "$PATHS"
say "paths.lua: M.qs -> rs-qs"

qs_stop
hypr_reload
start_cmd "bash -lc $(shq "$(shq "$RS/scripts/rs-qs") -p $(shq "$RICE/quickshell") --no-duplicate | tee /tmp/qs-log")"
wait_rs 60 || { tail -20 /tmp/qs-log >&2 2>/dev/null || true; false; }
trap - ERR
say "react-shell is the shell now ($(rs_pid_line)). Undo: $RS/scripts/switch-to-quickshell.sh"
