# Performance

Measured 2026-12-11 on a shared 16-vCPU VM (AMD EPYC-Rome, no GPU), headless Hyprland 0.56 at 1920x1080, 60 Hz, Bun 1.4.4. The load average was **16 to 30** and never fell below 8, so:

- **CPU time per frame is the number to trust.** It varies little with load.
- **The frame rates say little about react-shell.** Hyprland has no GPU here either: it used three to five cores to draw the screen, while the shell used a tenth of one and mostly waited for it. No frame rate on real hardware has been measured yet.

## Results

The demo shell with `NODE_ENV=production`, three runs (load 17–20, 20–22, 21–23). Cells are run 1 / run 2 / run 3.

| Animation | CPU ms per frame | of which in motion | fps reached | Frame interval p50, ms | p95, ms | Our work per frame, wall p50, ms | Shell CPU | Hyprland CPU |
|---|---|---|---|---|---|---|---|---|
| Workspace pills (width springs) | **3.3 / 3.3 / 4.0** | 3.4 / 3.4 / 4.1 | 46 / 48 / 31 | 18 / 18 / 31 | 49 / 42 / 75 | 1.0 / 1.0 / 1.1 | 15 / 15 / 13% | 376 / 379 / 336% |
| Pointer along the bar (hover) | **4.2 / 4.2 / 3.8** | 3.9 / 3.9 / 3.8 | 19 / 19 / 19 | 36 / 42 / 42 | 154 / 146 / 162 | 0.8 / 0.8 / 0.8 | 8 / 8 / 7% | 339 / 304 / 308% |
| Toasts sliding in and out | **4.7 / 5.4 / 5.0** | 2.4 / 2.8 / 2.5 | 39 / 32 / 32 | 21 / 26 / 23 | 75 / 86 / 79 | 0.7 / 0.8 / 0.7 | 11 / 10 / 11% | 287 / 227 / 259% |
| Launcher opening and closing | 17.7 / 19.8 / 20.0 | 8.0 / 10.5 / 12.0 | 9 / 10 / 9 | 141 / 141 / 155 | 193 / 186 / 201 | 8.9 / 7.7 / 9.6 | 6 / 7 / 6% | 460 / 446 / 423% |

| Launcher, with nothing in the way (`perf:launcher`) | CPU ms per frame | To the first frame | In all |
|---|---|---|---|
| Opening, 28 frames | **3.5** | 31 ms | 124 ms |
| Closing, 12 frames | **4.1** | 18 ms | 64 ms |

| At rest | Run 1 | Run 2 | Run 3 |
|---|---|---|---|
| CPU in the 15 s after starting, one core = 100% | 1.2% | 1.3% | 1.2% |
| Memory: RSS / PSS | 89 / 49 MB | 89 / 47 MB | 89 / 47 MB |
| RSS after all the animations | 127 MB | 124 MB | 127 MB |
| Start of process to first bar frame, median of 5 | 602 ms | 658 ms | 624 ms |
| (fastest, slowest) | 321, 691 | 381, 819 | 354, 743 |

| At rest, once settled (`perf:idle`, over 60 s) | CPU | Load average |
|---|---|---|
| After 4 minutes | **0.47%** | 17 |
| After 10 minutes | **0.34%** | 21 |

"At rest" is not asleep: two clocks show seconds, and CPU and memory are polled. Both surfaces are redrawn once a second, around the clock's digits and, when one changed, the CPU and memory figures; nothing else wakes the shell. About 0.24% is the main thread; the rest is mostly the JIT, which goes on compiling for minutes.

### Reading them

- **Bar animations** leave room on a 60 Hz display, whose frames last 16.7 ms, and at 120 Hz (8.3 ms). **Estimated**: from CPU time alone, assuming a core as fast as this one.
- **The launcher** has two sets of numbers. On this compositor an animation is over after three or four frames, which then have to pay for mounting the panel and for drawing it once; `perf:launcher` shows what a frame costs when the screen keeps up. At 3.5 ms it should fit 60 and 120 Hz. On a 4K screen at scale 2 the panel has four times the pixels, so 60 Hz only, while the scrim costs the same at any size. **Estimated.**
- **The compositor's work has not gone down.** It still blends, and here blurs, a full-screen scrim for every frame. Splitting the launcher in two made no clear difference to the frame rate here: 9 to 10 fps, against 9 to 13 before.

### What changed

| Change | Before | After |
|---|---|---|
| **Launcher opening, CPU per frame** (`perf:launcher`, load 18–38) | 10.0–10.5 ms | **3.5–3.6 ms** |
| The same, closing | 10.1–10.6 ms | 4.1–4.3 ms |
| The same, one whole opening: 28 frames, mounting included | 280–310 ms | 119–125 ms |
| **At rest, CPU** (`perf:idle`, settled for 10 minutes, side by side at load 21) | 0.67% | **0.34%** |
| The same, frames per second | 3.0 | 2.0 |
| Toast, CPU per frame (`perf:demo`, two runs each at load 16–28) | 9.9–10.9 ms | 5.0–6.1 ms |
| Paint only the rim of a large shadow (1840x1000, blur 40, offscreen) | 21.9 ms | 2.7 ms |
| Same, 400x560 | 3.4 ms | 1.1 ms |
| Launcher fade: no opacity group for a plain fill, and production React | 15.5 CPU ms per frame | 10.2 |
| Idle: production React, and no meters animating in the closed control center | 4.4% | 2.1% |
| Memory at rest, same | 107 MB RSS | 90 MB |

What made the difference:

- **Launcher.** The scrim and the panel are surfaces of their own. The scrim is one color, which takes one pixel to draw; the compositor stretches it. And what moves or fades as a whole is drawn into a layer once, then only the layer is redrawn. The dear part wasn't the area: with the panel's scale changing on every frame, so did the size of its text, and each glyph had to be rasterized anew (4 ms a frame).
- **At rest.** A clock tick no longer lays out the bar, since its digits are all as wide. CPU and memory tick together with the clock, in the same frame. Damage is up to four rectangles, so the clock and the meters don't repaint what is between them.

The shadow rows are medians of 40 paints at load 34. The last three rows compare one run (load 25) with the first of those under [Before](#before).

### Before

The version of 2026-12-10, at load 20–33, 28–35 and 28–32. Its CPU per frame counts the frames of all surfaces, which is why its launcher seems cheaper than above: half of those were the bar's and others'. Measured again, side by side with the new one and counted as above, it was 19 to 25 ms, with 12 to 20 in motion.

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

## Method

```sh
bun run perf:demo     # this page
bun run perf:idle     # what wakes the shell at rest, and how much CPU that takes
bun run perf:launcher # the launcher at 60 frames a second, without a compositor
bun run perf          # microbenchmarks: style parser, layout, animation engine, painting
```

[demo-bench.ts](../packages/perf/src/demo-bench.ts) starts the demo shell, clicks, types and sends it notifications through a virtual pointer, keyboard and the control socket. It runs in a private D-Bus session, so that real notifications don't end up in it.

- `REACT_SHELL_TRACE=<file>` makes the runtime log every frame: when, which surface, and how long layout, damage and painting took.
- **CPU ms per frame** is the process's CPU time during a scenario, from `/proc`, divided by the frames of the surface that animates. It includes everything: React, timers, services, the other surfaces. It has a resolution of 10 ms, over 40 to 300 frames.
- **In motion** counts only from the first frame of each animation to its last, so not what it took to get there, like mounting a panel.
- **fps** is the median over the scenario's animations, each counted from its first to its last frame within 500 ms. Intervals are between frames of the same animation.
- **Wall** times include waiting for a core, so on a loaded machine they run high.
- **First frame** is when the bar's first buffer was committed.

For a quick look, `REACT_SHELL_STATS=1 bun run demo` prints a line every two seconds.

### Microbenchmarks

`bun run perf`, load 16:

| | p50 | p95 |
|---|---|---|
| `tw()`, new string | 10.7 µs | 21.0 µs |
| `tw()`, cached | 0.05 µs | 0.06 µs |
| Yoga layout, 40-node bar | 0.06 ms | 0.12 ms |
| Animation tick, 32 springs | 0.004 ms | 0.035 ms |
| Cairo and Pango, a whole 1920x52 bar | 1.0 ms | 1.8 ms |

## To do

- Measure on a laptop with a GPU, at 60 and 120 Hz.
- Run on a quiet machine, so that the percentiles mean something.
