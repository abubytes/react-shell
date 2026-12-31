# shellcheck shell=bash
# Shared settings for the hill-climb harness (sourced by hc.sh / hc-hypr.sh).
#
# Env (all optional):
#   HC_LANE=<name>     isolated instance pair + output dirs per lane (default "main")
#   HC_CACHE           default ~/.cache/rs-hc
#   HC_CAND_TREE       react-shell checkout the cand side runs (default: the tree
#                      this script lives in, so each lane's worktree runs its own code)
#   HC_RICE_ROOT       obsessive-rice source, copied read-only (default ~/code/obsessive-rice)
#   HC_TIME            frozen wall clock for both shells (default "2026-12-31 14:30:00")
#   HC_TZ              default Africa/Cairo
#   HC_CPUS            taskset cpu list (default 6,7)
#   HC_FIXTURE         frozen state snapshot both sides copy (default $HC_CACHE/fixture)
HC_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
HC_CAND_TREE=${HC_CAND_TREE:-$(cd "$HC_DIR/../.." && pwd)}
HC_LANE=${HC_LANE:-main}
case $HC_LANE in *[!A-Za-z0-9_-]*|'') echo "HC_LANE must be [A-Za-z0-9_-]+" >&2; exit 2 ;; esac
HC_CACHE=${HC_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/rs-hc}
HC_RICE_ROOT=${HC_RICE_ROOT:-$HOME/code/obsessive-rice}
HC_TIME=${HC_TIME:-2026-12-31 14:30:00}
HC_TZ=${HC_TZ:-Africa/Cairo}
HC_CPUS=${HC_CPUS:-6,7}
HC_FIXTURE=${HC_FIXTURE:-$HC_CACHE/fixture}
HC_TIMESHIM=${HC_TIMESHIM:-$HC_CACHE/lib/hctime.so}
HC_EPOCH=$(TZ=$HC_TZ date -d "$HC_TIME" +%s)
# Lane "main" writes the canonical scenes dir; other lanes get their own.
if [ "$HC_LANE" = main ]; then HC_SCENES_OUT=${HC_SCENES_OUT:-$HC_CACHE/scenes}
else HC_SCENES_OUT=${HC_SCENES_OUT:-$HC_CACHE/lanes/$HC_LANE/scenes}; fi
export HC_DIR HC_CAND_TREE HC_LANE HC_CACHE HC_RICE_ROOT HC_TIME HC_TZ HC_CPUS HC_FIXTURE HC_TIMESHIM HC_EPOCH HC_SCENES_OUT

hc_low() { nice -n 19 ionice -c3 taskset -c "$HC_CPUS" "$@"; }
hc_side_dir() { echo "$HC_CACHE/lanes/$HC_LANE/$1"; }

# One frozen copy of the owner's state (read-only: sqlite .backup, file copies),
# on top of obsessive-rice's state.example seeds. Made once; both sides of every
# lane copy it, so ref and cand always read the same data.
hc_fixture() {
    local S=$HC_FIXTURE/state src=${HC_SRC_STATE:-$HC_RICE_ROOT/state}
    [ -f "$HC_FIXTURE/.done" ] && { echo "$S"; return 0; }
    rm -rf "$HC_FIXTURE"; mkdir -p "$S/runtime"
    cp -r "$HC_RICE_ROOT/state.example/." "$S/"
    if [ -d "$src" ]; then
        find "$src" -maxdepth 1 -name '*.json' -exec cp {} "$S/" \;
        [ -d "$src/azkar" ] && cp -r "$src/azkar" "$S/"
        [ -d "$src/runtime" ] && find "$src/runtime" -maxdepth 1 -type f \
            \( -name '*.json' -o -name '*.lua' \) -exec cp {} "$S/runtime/" \;
        local db
        for db in "$src"/*.db; do
            [ -f "$db" ] && sqlite3 "$db" ".backup $S/$(basename "$db")"
        done
    fi
    rm -f "$S/README.md"
    date -Is >"$HC_FIXTURE/.done"
    echo "$S"
}

# Build the wall-clock freezer (lib/hctime.c) when missing or older than its source.
hc_build_timeshim() {
    [ -f "$HC_TIMESHIM" ] && [ "$HC_TIMESHIM" -nt "$HC_DIR/lib/hctime.c" ] && return 0
    mkdir -p "$(dirname "$HC_TIMESHIM")"
    gcc -O2 -shared -fPIC -o "$HC_TIMESHIM" "$HC_DIR/lib/hctime.c"
}
