# Renderer, layout and runtime (Lane F)

Researched 2026-12-10. This is the evidence behind [architecture.md](architecture.md). Read that first if you only want the decision.

**Labels.** **[M]** measured by Lane F on `duck` for this document. **[D]** read in the linked source. **[S]** from a web search result, page not read in full. **[K]** background knowledge, not checked. **[E]** estimate.

## 1. Findings

1. **Keep Bun + Yoga + Cairo/Pango for the MVP.** It is small, its text is right, and idle CPU is near zero (0.22% of a core [M]).
2. **Bars are fine on the CPU. Full-screen surfaces are not.** A bar frame costs about 1.5 ms of CPU; a full-screen fading overlay costs about 14 ms [M]. That difference drives the roadmap.
3. **FFI calls are not the bottleneck.** A 14-argument `bun:ffi` draw call takes 14.5 ns. Packing the same numbers into a batch from JS takes *longer* (28 ns per op) [M]. A display list is worth building, but for other reasons (§6).
4. **Two operations dominate paint time:** outer shadows and opacity groups. Both cost per pixel of the *surface or box*, not per pixel that changes. Cheap fixes exist (§3.3).
5. **Two numbers in the earlier research are too good.** Yoga's "3.5 µs per pass" measured a clean tree, which is a cache hit. The frame budget of "~81 µs, 0.97% at 120 Hz" is off by more than 10x. §7.
6. **If we move to the GPU, use Skia**, with Vello GPU as the thing to re-check later. Use EGL rather than hand-managed dmabufs.
7. **Do not embed QuickJS or Hermes.** The whole npm ecosystem is the point of the project, and they give up Node APIs and speed to save memory.

## 2. How this was measured

Machine: KVM guest, AMD EPYC-Rome, 16 vCPUs, virtio display, no real GPU, Bun 1.4.4, Node 22.23.2, Deno 2.9.5. Compositor: headless Hyprland 0.56.0 at 1920x1080@60, scale 1.

**The machine was busy.** Load average was 14 to 45 on 16 vCPUs, with several ffmpeg processes and other agents running. Three consequences:

- Wall-clock times are pessimistic. Read ratios before absolute values.
- **Frame rates seen here are not evidence of what the design can do**, good or bad. They are given once, in §3.4, and not used.
- CPU time per frame (user + system divided by frames) is the most reliable number, because waiting for a core does not count.

There are **no GPU measurements**: the machine has no GPU. Every GPU statement is [D], [S], [K] or [E].

Benchmarks were throwaway scripts in a session scratch directory and are not in the repo. The C library was built from commit `38d2ac6` unless stated.

## 3. Renderer

### 3.1 Comparison

| | Cairo + Pango | Skia (rust-skia / C++) | Skia as a JS addon | CanvasKit (wasm) | Vello | Blitz | Servo |
|---|---|---|---|---|---|---|---|
| Draws on | CPU | GPU or CPU | CPU here | wasm CPU | GPU or CPU | via Vello and others | GPU |
| Arabic, bidi, emoji | Yes, checked (§3.2) | Yes, SkParagraph: HarfBuzz + ICU [S] | Yes [K] | Yes, but fonts must be shipped [K] | Needs a shaper; pairs with Parley [D] | Parley [D] | Full browser [K] |
| Blur, shadow, gradient | Gradient built in; blur is our own C code | All, as image filters [K] | All [K] | All [K] | Blurred rounded rects [D] | CSS | CSS |
| Reads system fonts | fontconfig | fontconfig [K] | Yes | No [K] | Via Parley/fontique [K] | Yes | Yes |
| Size on disk | Already on the desktop; our `.so` is small | ~30 MB class [E] | 31 and 36 MB `.node` [M] | 7.3 MB wasm [M] | Few MB [E] | Larger [E] | 46.5 MB for an early browser tarball [S] |
| Load time | 7 ms [M] | [E] 20–50 ms | 48–87 ms `skia-canvas`; 0.8–3.6 s `@napi-rs/canvas` on this font set [M] | 86–166 ms [M] | – | – | – |
| Build | gcc + pkg-config | Prebuilt archives, else a slow source build [S] | npm | npm | cargo | cargo | cargo |
| Can give pixels to Wayland | Draws straight into `wl_shm` | EGL surface | Needs a readback copy | Needs a copy out of wasm | wgpu surface | yes | needs embedding |
| Maturity | Old and stable | Very high | High | High | CPU renderer "most mature"; GPU one to become primary "as it matures" [D] | "Beta" [D] | 0.x, LTS since April 2026 [S] |

Sources: [Vello README](https://github.com/linebender/vello), [Vello GPU features](https://github.com/linebender/vello/tree/main/vello_gpu), [Blitz README](https://github.com/DioxusLabs/blitz), [rust-skia](https://docs.rs/crate/skia-safe/latest), [Servo blog](https://servo.org/blog/), [Servo tarball](https://sourceforge.net/projects/servo.mirror/files/v0.0.5).

Why not the others:

- **JS Skia addons and CanvasKit** cannot put pixels on a Wayland surface without a copy, so they lose the one advantage that matters. `@napi-rs/canvas` also used 429–588 MB RSS here [M], which I attribute to it loading system fonts up front (not confirmed).
- **Blitz** takes HTML and CSS, so we would give up our own layout and style contract, and its README says there are no JavaScript bindings yet.
- **Servo** is a browser. That is what this project exists to avoid.
- **Vello** is the most interesting alternative. Its README now splits it in three: Vello CPU, Vello GPU and the original compute renderer, now "research". Re-check when Vello GPU calls itself production ready.

### 3.2 Text [M]

I rendered five lines through our C library and looked at the image: Arabic, mixed Arabic/English/Arabic-Indic digits, emoji (ZWJ family, flag, skin tone), Hebrew with Japanese, Hindi and Thai, and Latin ligatures. **All shaped correctly**, with joined Arabic letters, correct bidi order and color emoji. Fonts came from the normal fallback chain.

One difference from the web: Pango detects direction per paragraph, so an Arabic line with `align: left` was drawn **right-aligned**. A browser aligns to the element's `dir`. The contract has to state one rule (architecture.md §9).

### 3.3 What Cairo costs [M]

Median ms per operation, offscreen, scale 1, including clear:

| Operation | 1920x44 bar | 400x560 panel | 1920x1080 |
|---|---|---|---|
| Solid rounded rect | 0.03 | 0.05 | 0.38 |
| Linear gradient, rounded | 0.47 | 0.18 | 0.86 |
| 20 rounded pills 84x24 | 0.28 | 0.28 | 0.53 |
| 20 short texts, shaping cached | 0.07 | 0.08 | 0.27 |
| Opacity group around one small pill | 0.25 | 0.64 | **6.9** |
| Same, clipped to the pill first | 0.04 | 0.04 | **0.20** |
| Shadow, blur 20, box nearly fills the surface (mask cached) | 0.82 | **2.1** | **21.6** |
| Same, drawn as four clipped edge strips | 1.4 | 0.72 | **3.8** |
| Shadow under a 300x80 box | 0.17 | 0.43 | 0.96 |

What this says:

- `cairo_push_group` allocates a layer as big as the current clip. Today the painter pushes it with no clip, so **fading a 24 px dot on a full-screen surface costs a full-screen layer**. Clipping to the node's painted bounds first made it 34x cheaper.
- The shadow code clips to "outside the box", then masks the whole box. Its comment says a cached shadow costs "one mask composite"; that composite covers the box interior that the clip then throws away. Painting only the rim was 5.7x cheaper at 1920x1080 and slower on the 44 px bar, so choose by size.
- `CAIRO_ANTIALIAS_BEST` is not a problem: `GOOD` gave the same times within noise.

A launcher-style overlay at 1920x1080 (dim layer + 640x420 panel with shadow and nine texts, both fading):

| Variant | Median ms |
|---|---|
| A. What the painter does now: two opacity groups | 13.7–14.7 |
| B. Dim layer drawn as one rect with its opacity multiplied in | 7.0–9.0 |
| C. B + panel group clipped to its bounds | 5.3–5.4 |
| D. C without the shadow | 1.0 |

So **fixing the painter should take the launcher from barely inside a 60 Hz frame (16.7 ms) to inside a 120 Hz one (8.3 ms)**, before any GPU work. A 4K screen has four times the pixels [E]: variant C then lands near 20 ms, which is where the GPU becomes necessary.

### 3.4 Through Wayland [M]

`@react-shell/native` directly (no React), 300 frames, headless Hyprland, working tree of 23:25:

| Scene | CPU ms per frame | Core use at the rate reached |
|---|---|---|
| Bar, whole surface redrawn | 0.84 | 3.3% at 39 fps |
| Bar, small damage rect | 0.57 | 2.7% at 48 fps |
| Full-screen overlay, two opacity groups | 13.9 | 35% at 25 fps |
| Nothing moving | – | 0.09% over 15 s |

The whole MVP, `renderShell` with a 45-node bar, 10 s, snapshot of 23:27 while other lanes were editing it:

| Scene | CPU ms per frame | Layout | Paint | Damage + input region |
|---|---|---|---|---|
| One dot animating `transform` | 1.45 | 0 | 0.73 | **0.69** |
| One dot animating `width` | 1.57 | 0.60 | 0.47 | 0.20 |
| Idle | 0.22% of a core | – | – | – |

First frame 306–560 ms after process start; RSS 71–78 MB, PSS 33–41 MB. Damage bookkeeping cost as much as painting in one run; worth profiling on a quiet machine before acting.

At a real 60 fps, 1.5 ms per frame is about 9% of one of these cores, and 18% at 120 fps [E].

## 4. Layout: Yoga or Taffy

611 nodes (10 columns, 20 rows each, 2 leaves per row), median µs:

| | Yoga 3.2.1 wasm (Bun) [M] | Taffy 0.16.1 native Rust [M] | Ratio |
|---|---|---|---|
| All leaves changed | 2 900 | 1 555 | 1.9x |
| One leaf changed | 112 | 53 | 2.1x |
| Nothing changed | 0.4 | 33 | – |
| Reading all 611 results from JS | 144 | n/a | – |

Not equal terms: wasm against native, and Taffy from JS would add its own crossing cost. Taffy's own table has the two close on wide trees and Taffy far ahead on deep auto-sized ones (4,000 nodes: 4.7 ms against 32.9 ms) on an M1 Pro ([README](https://github.com/DioxusLabs/taffy#benchmarks-vs-yoga)).

| | Yoga | Taffy |
|---|---|---|
| Flexbox | Yes | Yes |
| CSS Grid | No Grid enum in the JS package (prior-art research) | Yes |
| JS binding | Official npm package | None official found; we would build one |
| Matches React Native habits | Yes | CSS defaults |

**Decision: Yoga.** Shell surfaces have tens to a few hundred nodes. Move to Taffy only together with a native core, when layout would no longer cross into wasm, or if grid becomes a requirement.

**Rule that follows:** animating layout on a large tree is a real cost. Animate transforms.

## 5. Animation

| System | Where frames run | What to copy |
|---|---|---|
| [Reanimated](https://docs.swmansion.com/react-native-reanimated/docs/guides/worklets) | Worklets on the UI thread; needs a Babel plugin [S] | `useSharedValue` / `useAnimatedStyle` names and shape |
| [Motion](https://motion.dev/docs/react-motion-value) | Motion values update the target without rendering React; rAF or WAAPI [S] | `AnimatePresence`-like exits |
| [One `one/values`](https://onestack.dev/docs/runtime) | Value expressions compile to bytecode evaluated natively per display tick, no JS per frame [D] | The end state for our native tick |
| Qt Quick | Scene graph on a render thread; see prior-art §3.2 | The bar to beat |

`packages/animation` already has the right shape: values, `withSpring` / `withTiming` / `withDecay`, and style handles that the scene node subscribes to. React is not involved after the commit.

The clock must be `wl_surface.frame`. The protocol asks servers not to send it for invisible surfaces and to leave time to draw before the next refresh ([spec](https://wayland.app/protocols/wayland#wl_surface:request:frame)). A timer cannot do that: `setInterval(8.33)` on this machine gave p95 9.0 ms, worst 17.6 ms [M].

**Arbitrary JS in `useAnimatedStyle` is the obstacle to a native tick.** A function cannot be sent to C. Reanimated solves it with a compiler and a second JS runtime; One with a bytecode. For us: let springs and timings on single properties run natively as plain data, and keep functions in JS.

## 6. Runtime

### 6.1 FFI [M]

ns per call, median:

| | Empty call | 14 arguments (2 ints, 12 doubles) |
|---|---|---|
| Bun `bun:ffi` | 3.8 | **14.5** |
| Deno FFI | 7.5 | 15.3 |
| Node N-API | 20.5 | 122 |
| Node koffi | 25 | 227 |
| Bun N-API | 80 | 197 |

| In Bun | ns |
|---|---|
| String argument, encoded on each call | 187 |
| String argument, cached buffer | 25 |
| Batch of 200 ops, filled in JS, one call, per op | 28 |

A 200-op frame spends about 3 µs on calls. So **do not build a display list to save FFI time.** Build it because:

1. The batch is data. It can be painted on another thread, replayed without JS, diffed and culled natively.
2. One call per frame makes N-API's cost irrelevant, which frees us from `bun:ffi`. [Bun's docs](https://bun.com/docs/runtime/ffi) call it "experimental, with known bugs and limitations. Do not rely on it in production" and recommend Node-API.

### 6.2 Choosing a runtime

| | Bun 1.4.4 | Node 22 | Deno 2.9 | quickjs-ng | Hermes |
|---|---|---|---|---|---|
| Start an empty script, median [M] | 15 ms | 39 ms | 29 ms | 2 ms | – |
| Peak RSS, empty [M] | 14 MB | 43 MB | 29 MB | 3 MB | – |
| Peak RSS, React + 600-node mount + 500 updates [M] | 60 MB | 55 MB | 47 MB | **6 MB** | – |
| First mount of 600 nodes [M] | 18 ms | 20 ms | 15 ms | 7 ms | – |
| One-component update, median [M] | 0.06 ms | 0.10 ms | 0.04 ms | **0.78 ms** | – |
| Runs TSX directly | Yes | No (types can be stripped, JSX not) [K] | Yes [K] | No | No |
| Node APIs (sockets, child processes) | Mostly [K] | Yes | Mostly [K] | No | No |
| Built-in FFI | Yes, experimental | Experimental, behind a flag, from v26 [S] | Yes | Embed in C | Embed in C++ |

React + reconciler + Yoga settled in Bun: 39 MB RSS, 17 MB PSS (shared pages excluded) [M]. Same in Node: 72 MB RSS, 54 MB PSS [M].

**Bun wins** on FFI, TSX, startup and settled memory, and runs npm packages. Deno is the closest and not worth a switch.

**QuickJS or Hermes with a Rust core** would save perhaps 50 MB. The price: no Node APIs, so most npm packages that do I/O fail; a one-component update 13x slower in QuickJS; and our own module loader, debugger and hot reload. Hermes' [README](https://github.com/facebook/hermes) says compiling ahead of time is the intended production path, with `eval` limited to global scope. That suits shipped apps, not user-edited desktop configs. Not measured.

**Embedding Bun in a native host** is what One does. Not worth it while the shell is one process and one `.so`.

### 6.3 Waking up

The JS loop must sleep until Wayland has something. The MVP blocks a worker in `poll()` and posts a message to the main thread. A standalone version of that path took 0.08 ms median, 1.2 ms p95, 3.8 ms p99 from write to handler on the loaded machine [M]. Fine at 60 Hz; p99 is worth watching at 120 Hz, where a frame is 8.3 ms.

## 7. Corrections to earlier research

| Claim | Where | What I found |
|---|---|---|
| Yoga pass ≈ 3.5 µs | feasibility spike §4b, reused in wayland-services §2.2 | It repeats `calculateLayout` on an unchanged tree. One changed leaf in 611 nodes: 112 µs; all changed: 2.9 ms [M] |
| 81 µs per 120 Hz frame, 0.97% CPU | wayland-services §2.2 | About 1.5 ms per frame end to end for a small animation on a 45-node bar [M] |
| `skia-canvas` needs `bun pm trust` | feasibility spike §4c | True for 2.0.2. Version 4.0.2 installed and ran without it here [M] |
| One native draw call per op is too chatty | prior-art §3.9 | Not for speed (§6.1). A batch is still right, for threading and portability |

## 8. Prior art, in one lesson each

[research-prior-art-dx.md](research-prior-art-dx.md) §3 has the full comparison. What bears on *this* decision:

| Project | Lesson |
|---|---|
| **Quickshell / Noctalia** | Noctalia left Qt for its own C++ and OpenGL ES stack. It reports roughly 300 MB per monitor before, "about one-sixth of that" after, and lists "JavaScript overhead" among its reasons ([announcement](https://noctalia.dev/blog/announcing-noctalia-v5)). Owning the renderer works for shells; JS cost per widget is a real risk for us |
| **AGS / Astal, Ignis** | GTK layout is the ceiling. Own the pixels |
| **react-gtk, GTKX** | Two layout engines in one window is a bad seam |
| **React Native Skia** | Moved from a mutable scene to an immutable display list because mutating from two threads hurt animation ([Shopify](https://shopify.engineering/webgpu-skia-web-graphics)). Design our list immutable from the start. Its v3 is reported to run on Skia Graphite, Vulkan on Android [S] |
| **Proton Native** | Wrapping OS widgets killed it. Keep host nodes to about five |
| **Slint** | Several renderers behind one scene, including software ([docs](https://docs.slint.dev/latest/docs/slint/guide/backends-and-renderers/backends_and_renderers/)). Keep Cairo as our fallback after a GPU path exists |
| **NativeScript** | Direct calls suit services, not drawing |
| **One** | See architecture.md §2. It has converged on the same shape: React on the main thread, a packed binary op stream per commit, native animation |

## 9. Not established

- Anything on a real GPU, at 120 Hz or above, at fractional scale, or on battery.
- What the compositor spends uploading our `wl_shm` buffers. Searching found no figures.
- Quickshell's and AGS's memory on the same machine. Only vendor and anecdotal figures were found.
- Long-run memory growth.

The first measurement to make next is the overlay scene on a real laptop.
