#!/usr/bin/env bash
# Exact undo of scripts/switch-to-react-shell.sh: Quickshell is the shell again.
#
#   scripts/switch-to-quickshell.sh [BACKUP_DIR] [--plan]
#
#  1. puts back hypr/lib/paths.lua from the backup (default ~/.cache/rs-hc/backup/latest)
#     and checks its sha256 against the manifest; if paths.lua was edited after the
#     switch, the edited copy is kept next to the backup as paths.lua.at-undo;
#  2. stops the react-shell port (its pid file; never other lanes' test shells);
#  3. starts Quickshell exactly like the original autostart
#     (`bash -lc "qs -p '<rice>/quickshell' --no-duplicate | tee /tmp/qs-log"`);
#  4. one `hyprctl reload` (binds back to `qs -p ...`), `hyprctl configerrors`;
#  5. waits until Quickshell answers `ipc call limbo status`.
set -euo pipefail

RS=$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/.." && pwd)
PLAN=0 BK=''
for a in "$@"; do case $a in --plan) PLAN=1 ;; *) BK=$a ;; esac; done
. "$RS/scripts/switch-lib.sh"

BK=$(readlink -f "${BK:-$BACKUP_ROOT/latest}")
[ -f "$BK/paths.lua" ] && [ -f "$BK/manifest" ] || die "no backup at $BK"
want_rice=$(sed -n 's/^rice=//p' "$BK/manifest")
[ "$want_rice" = "$RICE" ] || die "backup $BK is for $want_rice, this session runs $RICE"
want_sha=$(sed -n 's/^sha256_before=//p' "$BK/manifest")
after_sha=$(sed -n 's/^sha256_after=//p' "$BK/manifest")
now_sha=$(sha256sum "$PATHS" | cut -d' ' -f1)

say "backup: $BK"
if [ $PLAN = 1 ]; then
    cat <<EOF
plan:
  restore $BK/paths.lua -> $PATHS$([ "$now_sha" = "$want_sha" ] && echo " (already original)")
  stop    react-shell port $(rs_pid_line)
  start   $(qs_start_cmd)
  reload  hyprctl reload; hyprctl configerrors
EOF
    exit 0
fi

if [ "$now_sha" != "$want_sha" ]; then
    if [ -n "$after_sha" ] && [ "$now_sha" != "$after_sha" ]; then
        cp -p "$PATHS" "$BK/paths.lua.at-undo"
        say "paths.lua changed after the switch; kept that copy as $BK/paths.lua.at-undo"
    fi
    cp -p "$BK/paths.lua" "$PATHS"
fi
[ "$(sha256sum "$PATHS" | cut -d' ' -f1)" = "$want_sha" ] || die "restored paths.lua does not match the backup"
luac -p "$PATHS"
say "paths.lua restored (sha256 $want_sha)"

rs_stop
say "react-shell port stopped"
# reload before starting qs: a reload during qs startup can segfault it
reload_ok=1
hypr_reload || { reload_ok=0; say "hyprctl reload failed; starting Quickshell anyway"; }
pgrep_qs_running || start_cmd "$(qs_start_cmd)"
wait_qs 60 || die "Quickshell did not answer ipc; see /tmp/qs-log"
[ $reload_ok = 1 ] || die "Quickshell runs, but the binds still use the old M.qs: run \`hyprctl reload\`"
echo "undone_at=$(date -Is)" >>"$BK/manifest"
say "Quickshell is the shell again (pid $(qs_pids | head -1))."
