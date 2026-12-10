# Performance

Measured 2026-12-10 on a shared 16-vCPU VM (AMD EPYC-Rome, no GPU), headless Hyprland 0.56 at 1920x1080, 60 Hz, Bun 1.4.4. The load average was **20 to 35** throughout and never fell below 8, so:

- **CPU time per frame is the number to trust.** It varies little with load.
- **The frame rates say little about react-shell.** Hyprland has no GPU here either: it used about three cores to draw the screen, while the shell used a tenth of one and mostly waited for it. No frame rate on real hardware has been measured yet.

## Results

The demo shell with `NODE_ENV=production`, three runs (load 20–33, 28–35, 28–32). Cells are run 1 / run 2 / run 3.

| Animation | CPU ms per frame | fps reached | Frame interval p50, ms | p95, ms | Our work per frame, wall p50, ms | Shell CPU | Hyprland CPU (runs 2, 3) | Load average |
|---|---|---|---|---|---|---|---|---|
| Workspace pills (width springs) | **3.3 / 3.2 / 3.4** | 24 / 29 / 22 | 35 / 34 / 36 | 75 / 73 / 81 | 1.4 / 1.3 / 1.1 | 10 / 11 / 10% | 302 / 283% | 24 / 30 / 30 |
| Pointer along the bar (hover) | **4.3 / 3.7 / 3.9** | 18 / 19 / 17 | 46 / 44 / 50 | 141 / 143 / 133 | 1.1 / 1.0 / 1.4 | 8 / 7 / 7% | 292 / 246% | 25 / 30 / 31 |
| Toast sliding in | **7.0 / 7.3 / 5.8** | 11 / 13 / 12 | 91 / 80 / 74 | 138 / 160 / 171 | 2.3 / 2.4 / 2.1 | 9 / 9 / 8% | 285 / 331% | 27 / 28 / 31 |
| Launcher opening and closing (full-screen fade) | **10.2 / 10.5 / 9.7** | 8 / 8 / 8 | 136 / 167 / 149 | 218 / 309 / 216 | 17 / 14 / 18 | 8 / 7 / 8% | 269 / 352% | 33 / 35 / 32 |

| At rest | Run 1 | Run 2 | Run 3 |
|---|---|---|---|
| CPU, one core = 100% | 2.1% | 2.1% | 2.1% |
| Memory: RSS / PSS | 90 / 48 MB | 90 / 48 MB | 89 / 48 MB |
| RSS after all the animations | 120 MB | 119 MB | 124 MB |
| Start of process to first bar frame, median of 5 | 864 ms | 751 ms | 606 ms |
| (fastest, slowest) | 349, 1075 | 538, 838 | 420, 657 |
| Load average (idle; startup) | 22; 22 | 31; 32 | 28; 30 |

"At rest" is not asleep: two clocks show seconds, and CPU and memory are polled. The shell draws about 3 frames a second.

### Reading them

- **Bar animations** leave room on a 60 Hz display, whose frames last 16.7 ms, and at 120 Hz (8.3 ms). **Estimated**: from CPU time alone, assuming a core as fast as this one.
- **The launcher** repaints 1920x1080 pixels on the CPU for every frame of its fade. At about 10 ms it should fit 60 Hz and cannot fit 120 Hz; at 4K, with four times the pixels, it fits neither. **Estimated.** This is the known limit of the CPU renderer; see [architecture.md, §11](architecture.md#11-roadmap).

### What changed

| Change | Before | After |
|---|---|---|
| **Launcher opening, CPU per frame** (`perf:launcher`, load 30–38) | 10.0–10.5 ms | **3.6 ms** |
| The same, closing | 10.2–10.6 ms | 4.3 ms |
| The same, one whole opening: 28 frames, mounting included | 280–284 ms | 119–125 ms |
| **At rest, CPU** (`perf:idle`, settled for 10 minutes, side by side at load 21) | 0.67% | **0.34%** |
| The same, frames per second | 3.0 | 2.0 |
| Paint only the rim of a large shadow (1840x1000, blur 40, offscreen) | 21.9 ms | 2.7 ms |
| Same, 400x560 | 3.4 ms | 1.1 ms |
| Launcher fade: no opacity group for a plain fill, and production React | 15.5 CPU ms per frame | 10.2 |
| Idle: production React, and no meters animating in the closed control center | 4.4% | 2.1% |
| Memory at rest, same | 107 MB RSS | 90 MB |

What made the difference:

- **Launcher.** The scrim and the panel are surfaces of their own. The scrim is one color, which takes one pixel to draw; the compositor stretches it. And what moves or fades as a whole is drawn into a layer once, then only the layer is redrawn. The dear part wasn't the area: with the panel's scale changing on every frame, so did the size of its text, and each glyph had to be rasterized anew (4 ms a frame).
- **At rest.** A clock tick no longer lays out the bar, since its digits are all as wide. CPU and memory tick together with the clock, in the same frame. Damage is up to four rectangles, so the clock and the meters don't repaint what is between them.

The shadow rows are medians of 40 paints at load 34. The others compare one run before (load 25) with run 1 after.

## Method

```sh
bun run perf:demo     # this page
bun run perf:idle     # what wakes the shell at rest, and how much CPU that takes
bun run perf:launcher # the launcher at 60 frames a second, without a compositor
bun run perf          # microbenchmarks: style parser, layout, animation engine
```

[demo-bench.ts](../packages/perf/src/demo-bench.ts) starts the demo shell, clicks, types and sends it notifications through a virtual pointer, keyboard and the control socket. It runs in a private D-Bus session, so that real notifications don't end up in it.

- `REACT_SHELL_TRACE=<file>` makes the runtime log every frame: when, which surface, and how long layout, damage and painting took.
- **CPU ms per frame** is the process's CPU time during a scenario, from `/proc`, divided by the frames drawn by all surfaces. It includes everything: React, timers, services. It has a resolution of 10 ms, over 70 to 200 frames.
- **fps** is the median over the scenario's animations, each counted from its first to its last frame within 500 ms. Intervals are between frames of the same animation.
- **Wall** times include waiting for a core, so on a loaded machine they run high.
- **First frame** is when the bar's first buffer was committed.

For a quick look, `REACT_SHELL_STATS=1 bun run demo` prints a line every two seconds.

### Microbenchmarks

`bun run perf`, load 35:

| | p50 | p95 |
|---|---|---|
| `tw()`, new string | 16.5 µs | 32.4 µs |
| `tw()`, cached | 0.03 µs | 0.17 µs |
| Yoga layout, 40-node bar | 0.07 ms | 0.27 ms |
| Animation tick, 32 springs | 0.005 ms | 0.027 ms |

## To do

- Measure on a laptop with a GPU, at 60 and 120 Hz.
- Run on a quiet machine, so that the percentiles mean something.
