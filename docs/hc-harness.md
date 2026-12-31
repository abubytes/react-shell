# Hill-climb harness (`scripts/hc/`)

Headless, deterministic side-by-side screenshots of the live Quickshell config
(**ref**) and the react-shell port (**cand**), plus a score.

```sh
scripts/hc/hc.sh up                     # start (or reuse) the lane's compositor pair
scripts/hc/hc.sh plates                 # one scene, both sides, scored
scripts/hc/hc.sh plates week-pattern --cand   # re-shoot only the port (ref.png is kept)
scripts/hc/hc.sh restart --cand         # after editing the port: restart only its shell
scripts/hc/hc.sh all                    # every scene
scripts/hc/hc.sh list | down | reset | status
python3 scripts/hc/score.py A.png B.png --diff D.png
python3 scripts/hc/table.py             # markdown table of every score.json
```
Output: `~/.cache/rs-hc/scenes/<scene>/{ref,cand,diff}.png`, `score.json`, `meta.txt`
(lane `main`); lane `X` writes `~/.cache/rs-hc/lanes/X/scenes/`.

## What it does
- `hc-hypr.sh SIDE ...` is a lane-scoped fork of obsessive-rice's
  `bin/headless-hypr.sh`: private KWin `--virtual` host + the Hyprland fork running a
  scratch copy of the real `hypr/hyprland.lua`, outputs eDP-1 1920x1080 and HDMI-A-1
  2560x1440 split into `HDMI-A-1~1` (1920x1440 main) and `HDMI-A-1~2` (640x1440
  InfoBar). Same sizes on both sides. bwrap: own pid namespace, no network, private
  `/tmp`, `/run/user`, D-Bus. No input from or output to the live session.
- The scratch `execs.lua` starts `$D/shell.sh` instead of qs: ref runs
  `qs -p $D/root/quickshell`, cand runs `bun run apps/obsessive-rice/src/entry.wayland.tsx`
  from `HC_CAND_TREE` with `RICE_PORT_DRY_RUN=1` and `RICE_ROOT=$D/root`.
- **Frozen clock**: the shell (and every script it runs) has `LD_PRELOAD=lib/hctime.so`,
  which pins `CLOCK_REALTIME`/`gettimeofday`/`time()` to `HC_TIME` (default
  `2026-12-31 14:30:00`, `HC_TZ=Africa/Cairo`). Monotonic clocks stay real so timers
  and animations run. (libfaketime deadlocks Quickshell at startup, hence the shim.)
- **Same data**: one frozen state snapshot in `~/.cache/rs-hc/fixture/state`
  (`state.example` + a read-only copy of the owner's state: JSON files and sqlite
  `.backup`s), copied fresh into each instance on `up`. `rm -rf ~/.cache/rs-hc/fixture`
  to re-snapshot. Extra files for `$HOME`: `scripts/hc/fixtures/home/`.
- Input: react-shell's `virtual-input` (zwlr virtual pointer / keyboard) connected to
  the instance's own Wayland socket. Scenes use `click`, `hover`, `scroll`, `key`.
- Everything runs under `nice -n 19 ionice -c3 taskset -c $HC_CPUS` (default `6,7`).

## Scenes
`scripts/hc/scenes.sh`: `scene_<module>-<state>()` sets `OUT` (monitor), `CROP`
(monitor-local `x,y,w,h`), `SETTLE`, and `enter`/`leave`. Before each scene the
finger-bite nag (it pops at boot) is dismissed and the pointer parked on the main
screen's bottom-right corner. Add scenes there; keep crops tight around the module.

## Score (`score.py`)
**Primary: `ssim`**, mean SSIM of the luma over 8x8 windows, in %. It moves with
layout, spacing and glyph shape, which is most of what is left to fix.
Also printed: `px` = 100·(1 − mean |ref − cand| / 255) over RGB (catches colour and
tint errors SSIM ignores; it is compressed near 100, a whole missing row costs ~1-2),
and `same` = % of pixels whose max channel difference ≤ 8.
Identical images score 100/100/100. A size mismatch pads with magenta.
The diff png is ref | cand | heat (red: cand brighter, blue: ref brighter, ×4).

## Lanes in parallel
`HC_LANE=<name>` gives a lane its own compositor pair, state copy, logs and output
dir (`~/.cache/rs-hc/lanes/<name>/{ref,cand,scenes}`), so lanes never share sockets
or files. Run the harness from the lane's own worktree: `HC_CAND_TREE` defaults to
the tree `hc.sh` lives in, so each lane screenshots its own code. One pair costs
~1 core while busy; set `HC_CPUS` per lane (e.g. `4,5`) if several run at once.
Each lane needs `bun install` + `bun run --cwd packages/native build` once in its
worktree (`hc.sh up` does it if the native lib is missing).
