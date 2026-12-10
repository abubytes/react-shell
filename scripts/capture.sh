#!/usr/bin/env bash
# Capture the headless Hyprland output.
#
#   capture.sh screenshot <out.png>
#   capture.sh video <out.mp4> <seconds>
#
# Env: CAPTURE_OUTPUT   output to capture          (default HEADLESS-1)
#      CAPTURE_FPS      video frame rate           (default 30)
#      CAPTURE_BACKEND  auto | wf-recorder | grim  (default auto)
set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
OUTPUT=${CAPTURE_OUTPUT:-HEADLESS-1}
FPS=${CAPTURE_FPS:-30}
BACKEND=${CAPTURE_BACKEND:-auto}

usage() {
    sed -n '2,9s/^# \{0,1\}//p' "${BASH_SOURCE[0]}" >&2
    exit 2
}

die() {
    echo "capture: $*" >&2
    exit 1
}

prepare() { # <out path>
    # shellcheck source=hypr-env.sh
    source "$SCRIPT_DIR/hypr-env.sh"
    mkdir -p "$(dirname "$1")"
    rm -f -- "$1"
}

valid_video() { # <file>
    local frames
    [[ -s $1 ]] || return 1
    frames=$(ffprobe -v error -select_streams v:0 -count_packets \
        -show_entries stream=nb_read_packets -of csv=p=0 "$1" 2>/dev/null) || return 1
    [[ $frames =~ ^[0-9]+ ]] && ((${BASH_REMATCH[0]} > 1))
}

record_wf() { # <out> <seconds>
    command -v wf-recorder >/dev/null || return 1
    local raw=$WORK/raw.mp4
    # -D: keep producing frames while the screen is static.
    # SIGINT makes wf-recorder finalize the file; SIGKILL if it hangs.
    # It needs up to ~0.6s to start, so record 1s extra and trim.
    timeout --preserve-status -s INT -k 10 "$(awk -v s="$2" 'BEGIN { print s + 1 }')" \
        wf-recorder -D -o "$OUTPUT" -r "$FPS" -c libx264 -x yuv420p \
        -p preset=veryfast -p crf=20 -f "$raw" </dev/null >"$LOG" 2>&1 || true
    valid_video "$raw" || return 1
    ffmpeg -y -v error -i "$raw" -t "$2" -c copy -movflags +faststart "$1" || return 1
    valid_video "$1"
}

record_grim() { # <out> <seconds>
    local end
    end=$(($(date +%s%N) + $(awk -v s="$2" 'BEGIN { printf "%.0f", s * 1e9 }')))
    # Frames are timestamped on arrival, so playback speed stays correct even
    # when grim cannot keep up with FPS.
    while (($(date +%s%N) < end)); do
        grim -t ppm -o "$OUTPUT" - || break
    done | ffmpeg -y -v error -use_wallclock_as_timestamps 1 -f image2pipe -c:v ppm -i - \
        -vf "setpts=PTS-STARTPTS,fps=$FPS" -c:v libx264 -preset veryfast -crf 20 \
        -pix_fmt yuv420p -movflags +faststart "$1"
    valid_video "$1"
}

case ${1:-} in
    screenshot)
        [[ $# -eq 2 ]] || usage
        prepare "$2"
        grim -o "$OUTPUT" "$2"
        [[ -s $2 ]] || die "grim produced no output"
        echo "$2"
        ;;
    video)
        [[ $# -eq 3 && $3 =~ ^[0-9]+([.][0-9]+)?$ ]] || usage
        prepare "$2"
        WORK=$(mktemp -d)
        LOG=$WORK/wf-recorder.log
        trap 'rm -rf "$WORK"' EXIT
        case $BACKEND in
            wf-recorder) record_wf "$2" "$3" || { cat "$LOG" >&2; die "wf-recorder failed"; } ;;
            grim) record_grim "$2" "$3" || die "grim+ffmpeg recording failed" ;;
            auto)
                if ! record_wf "$2" "$3"; then
                    echo "capture: wf-recorder failed, falling back to grim+ffmpeg" >&2
                    tail -n 5 "$LOG" >&2
                    rm -f -- "$2"
                    record_grim "$2" "$3" || die "grim+ffmpeg recording failed"
                fi
                ;;
            *) die "unknown CAPTURE_BACKEND: $BACKEND" ;;
        esac
        echo "$2"
        ;;
    *) usage ;;
esac
