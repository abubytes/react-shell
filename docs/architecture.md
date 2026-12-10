# Architecture

Status: accepted for the MVP, 2026-12-10. Evidence: [research-renderer-runtime.md](research-renderer-runtime.md). Public API: [api-guide.md](api-guide.md).

Describes the tree as of 2026-12-10 23:30, while other lanes were still editing it. Things that do not exist yet are marked **planned**.

Every performance number is marked **[M]**, measured by Lane F, or **[E]**, estimated. Measurements come from a busy 16-vCPU VM with no GPU (load 14–45), so wall-clock times are pessimistic. **No frame rate on real hardware has been measured yet.**

**Done since then:** all of Stage 0 but the CI (an error boundary in each `Surface`, keyboard mode `none`, shared prop types), and Stage 1 items 1–3 (clipped opacity groups, no group for a plain fill, rim shadows). Instead of item 4: a surface of one color is a single pixel that the compositor stretches, and what moves or fades as a whole is drawn into a layer, so a launcher over a dimmed screen costs 3.5 ms a frame [M]. Damage is up to four rectangles, not one. There is an `Image` primitive. Current measurements: [perf.md](perf.md).

## 1. Decision

**React 19 runs in one Bun process. A custom reconciler keeps a scene tree, Yoga lays it out, and a small C library paints it with Cairo and Pango into shared memory for Wayland layer-shell surfaces. The same components render through `react-dom` in a browser.**

Three rules make it smooth and quiet:

1. **React does not run per frame.** React sets targets. The animation engine moves values and writes them to scene nodes.
2. **The compositor is the clock.** Frames start from `wl_surface.frame`, never from a timer.
3. **No work means no wakeup.** With nothing dirty and nothing animating, the process blocks in `poll()`.

| Choice | Picked | Runner-up | Deciding reason |
|---|---|---|---|
| Runtime | Bun 1.4 | Node + N-API | FFI, TSX and npm with no build step; 17 MB PSS settled with React and Yoga [M] |
| Reconciler | `react-reconciler` 0.34 | Our own | Real React, so the ecosystem works |
| Layout | Yoga 3.2 wasm | Taffy | Official npm package; fast enough at shell sizes |
| Painting | Cairo + Pango | Skia | Correct Arabic and emoji, 7 ms to load, already on every desktop |
| Buffers | `wl_shm` | EGL / dmabuf | No GPU driver in the process |
| Web | `react-dom` | CanvasKit | Free devtools, text and accessibility |

The MVP is right for bars and small panels. It is a **stepping stone** for full-screen animated surfaces, which cost about ten times more CPU per frame. §5 and §11 say where it stops and what comes next.

## 2. What we take from One

[One](https://onestack.dev/) was the inspiration. Its current version runs React on the main thread of an embedded Bun, with a shared C++ core for layout and drawing, and has a GTK 4 Linux target ([runtime](https://onestack.dev/docs/runtime), [desktop](https://onestack.dev/docs/guides-desktop-native)).

### Ideas that transfer

| One | Here |
|---|---|
| One tree, two hosts | `App.tsx` imports no platform code. An entry file per host: `entry.wayland.tsx`, `entry.web.tsx` |
| Platform files (`.web`, `.native`, `.linux`) are the exception | Only in our packages. App code should need none. Bun has no suffix resolution, so use package export conditions (prior-art §2.3) |
| `web-only` / `native-only` imports **fail the build** | CI bundles the demo with `target: "browser"`. Any `bun:ffi` in the graph breaks it |
| React on the main thread, so input and layout fit in one frame | Same. No bridge, no serialization |
| A packed op stream per commit, not a call per property | Our Stage 2 display list (§11) |
| Values compiled to bytecode and evaluated natively per tick | Our Stage 3, in a much smaller form |
| `useLoader`: a component does not know where its data comes from | Services as hooks (§8). Snapshot now, updates later |
| `one/data` local tables with `persistence: 'device'` or `'memory'` | A small persisted store for pinned apps, history, theme. **Planned** |

### Ideas that do not

| One | Why not |
|---|---|
| File routes and URLs | A shell is not pages. A bar, two toasts and a launcher are on screen together. The unit is the **surface**, and JSX already composes surfaces |
| Links and back navigation | There is no history. "Open the launcher" is state, or a command from a compositor keybind |
| SSR, SSG, API routes, deploy targets | There is no server |
| Sync engines | One itself lists sync as outside its scope. Our data is live OS state with one writer: the OS |
| GTK controls mixed into the tree | Two layout engines in one window. We own all pixels |
| Building on One itself | Its Linux host opens GTK application windows; its docs never mention layer-shell |

Two ideas survive in changed form. One's **inactive modes** (`keep`, `pause`, `unmount` for hidden screens) become a surface's `visible` prop: hidden surfaces keep React state and stop drawing. One's **commands** (`defineCommands`) become a `react-shell msg` IPC for keybinds. **Planned.**

## 3. From JSX to pixels

```
 ┌──────────────────────── Bun, main thread ────────────────────────┐
 │                                                                  │
 │  Linux services                    App.tsx                       │
 │  sockets, D-Bus tools ──store──▶  React 19                       │
 │                                      │ commit                    │
 │                                      ▼                           │
 │  animation engine ──writes──▶  ShellNode scene tree              │
 │       ▲                              │ dirty: layout / paint     │
 │       │ tick                         ▼                           │
 │       │                        flush (coalesced in a microtask)  │
 │       │                              │                           │
 │       │          per surface:  1 Yoga, only if layout is dirty   │
 │       │                        2 damage rectangle                │
 │       │                        3 paint nodes touching it         │
 │       │                              │ bun:ffi, one call per op  │
 ├───────┼──────────────────────────────┼───────────────────────────┤
 │       │   libreact_shell_native.so (C)                           │
 │       │                              ▼                           │
 │   event queue               Cairo + Pango into wl_shm            │
 │   input, configure, frame     2–3 buffers, damage, commit        │
 └───────▲──────────────────────────────┼───────────────────────────┘
         │                              ▼
         │                         compositor ──▶ screen
         └── wl_surface.frame ──────────┘

 worker thread: blocks in poll() on the Wayland fd, wakes the main thread
```

Where each step lives:

| Step | File |
|---|---|
| Host config | [reconciler.ts](../packages/core/src/reconciler.ts) |
| Scene node, dirty flags, text measuring, layout | [nodes.ts](../packages/core/src/nodes.ts) |
| Flush loop, surface lifecycle, frame pacing | [runtime.ts](../packages/core/src/runtime.ts) |
| Damage | [damage.ts](../packages/core/src/damage.ts) |
| Paint order and drawing | [painter.ts](../packages/core/src/painter.ts) |
| Hit testing, hover, focus, keys | [input.ts](../packages/core/src/input.ts) |
| Backend interface and its Wayland side | [types.ts](../packages/core/src/types.ts), [wayland.ts](../packages/core/src/wayland.ts) |
| FFI bindings | [native/src](../packages/native/src/index.ts) |
| Wayland, Cairo, Pango | [react_shell_native.c](../packages/native/csrc/react_shell_native.c) |

`RenderBackend` and `SurfacePaintContext` in `types.ts` are the two seams that every later migration plugs into. **Keep them narrow.** Nothing above them may know about Cairo or Wayland.

### Three paths through the pipeline

| Change | React | Yoga | Paint |
|---|---|---|---|
| State or props | yes | if a layout style changed | damage only |
| Animated `transform`, `opacity`, color | **no** | **no** | damage only |
| Animated `width`, `padding`, `gap` | **no** | yes | damage only |

## 4. Packages

```
 apps/demo-shell ─ entry.wayland.tsx ─────┐    entry.web.tsx ─┐
        │                                 │                   │
        ▼                                 ▼                   ▼
   services ─▶ react                    core                 web ─▶ react-dom
   (no Bun or Node imports            ┌──┼────┬───────┐     ┌─┴────┐
    at load time)                     ▼  ▼    ▼       ▼     ▼      ▼
                                 native layout style animation  style animation
                                   │     │       ▲       │
                                   ▼     ▼       └───────┘
                              C library  yoga-layout
        perf, cli: tools, not imported by apps
```

| Package | Owns | Must not import |
|---|---|---|
| `style` | `tw()`, `ShellStyle`, colors, style to CSS | anything of ours |
| `layout` | Yoga wrapper, hit test | React, native |
| `animation` | Values, springs, frame clock | core, native, web |
| `native` | C library and bindings | React, core |
| `core` | Reconciler, scene, painter, input, runtime, primitives | web; `native` only on use |
| `services` | OS state as stores and hooks | core; Bun or Node statically |
| `web` | DOM primitives, `DesktopStudio` | core, native |

`core` loads `native` with a late `require`, so importing components in a browser bundle never loads the C library.

`web` takes its prop types from `core`, as types only: nothing of `core` ends up in the browser bundle.

## 5. Why it is smooth, and where it is not

### A frame

1. The compositor sends `frame` for a surface. The worker's `poll()` returns and wakes the main thread.
2. The animation engine advances all values by elapsed time.
3. Style handles that read a changed value recompute and write to their scene node.
4. Each dirty surface that is not waiting for its own frame event does layout if needed, finds its damage, paints, and commits with a new `frame` request.
5. If nothing changed, nothing is committed and no frame is requested.

A surface never paints twice between two of its own frame events, so React commits arriving in a burst cost one paint.

### The budget

A frame lasts 16.7 ms at 60 Hz and 8.3 ms at 120 Hz. The compositor needs part of it, so **aim for 4 ms of our CPU at p95.**

| Scene | CPU per frame | Fits 60 Hz | Fits 120 Hz |
|---|---|---|---|
| Bar, 45 nodes, one `transform` animating | 1.5 ms [M] | yes | yes |
| Same, `width` animating | 1.6 ms [M] | yes | yes |
| 1080p overlay fading in, painted whole, as in the first version | 14 ms [M] | barely | **no** |
| Same, as a one-color surface and a panel in a layer (today) | 3.5 ms [M] | yes | yes |
| Same, after the Stage 1 painter fixes | about 5 ms [M, C prototype] | yes | yes |
| Same at 4K | about 20 ms [E] | **no** | **no** |
| 1080p overlay composited by the compositor (Stage 1) | under 1 ms [E] | yes | yes |

The first two rows ran the whole MVP. The third called the C library directly with no React. "Fits" compares with the frame length; it is not an observed frame rate.

### Idle

| | Measured | Target |
|---|---|---|
| CPU, full MVP bar, nothing moving | 0.22% of a core [M] | under 0.3% |
| CPU, native layer alone | 0.09% [M] | – |
| Memory, full MVP bar | 71–78 MB RSS, 33–41 MB PSS [M] | under 80 MB RSS |
| First frame after process start | 306–560 ms [M] | under 400 ms |

What breaks idle is app code: an endless pulse, a `setInterval`, a service that polls. A clock showing seconds wakes 3,600 times an hour; `useClock(60_000)` wakes 60.

### Where the MVP falls short

| Weakness | Effect | Fixed in |
|---|---|---|
| `pushOpacity` makes a layer as big as the clip | Fading one small node on a 1080p surface costs 6.9 ms [M] | Stage 1 |
| A shadow masks its whole box, not just the rim | 21.6 ms for a nearly full-screen box, 2.1 ms for a 400x560 panel [M] | Stage 1 |
| Painting is on the JS thread | A slow render or GC pause drops animation frames | Stages 2 and 3 |
| Pixels are painted on the CPU | Cost grows with area: 4K is four times 1080p | Stage 4 |
| One animation clock for all outputs | See §7, mixed refresh rates | Stage 1 |

## 6. Animation

The API follows Reanimated: `useSharedValue`, `useSpringValue`, `useAnimatedStyle`, `withSpring`, `withTiming`, `usePresence`.

```tsx
const x = useSpringValue(open ? 0 : 24, { stiffness: 420, damping: 32 });
const style = useAnimatedStyle(() => ({ transform: { translateX: x.value } }), [x]);
return <View animatedStyle={style} />;
```

- `useAnimatedStyle` records which values it reads. When one changes, only that node is written.
- The engine asks its clock for one frame at a time and stops asking when every value rests. On Wayland the clock is the runtime; on the web it is `requestAnimationFrame`; in tests it is manual.
- Springs integrate elapsed time, so a dropped frame changes smoothness, not position or duration. A step is capped at 100 ms, so a stall does not jump to the end.
- If no frame event arrives, animations advance on a 100 ms fallback timer. **Consequence:** an endless animation on a covered surface wakes the process 10 times a second. Prefer finite animations.

## 7. Outputs, popups, input, HiDPI

### Multiple monitors

`useOutputs()` lists them; `<Surface output="DP-1">` picks one. A surface's output is fixed by the protocol, so changing it recreates the surface. React state survives, because state lives in the tree and not in the surface.

```tsx
const outputs = useOutputs();
return outputs.map((o) => <Bar key={o.name} output={o.name} />);
```

**Key by name, never index**: indexes shift on unplug. When an output goes, the compositor sends `closed`, the runtime destroys that surface, and the node waits for an output to come back.

**Mixed refresh rates.** All surfaces share one clock, and any surface's frame event ticks it. With animations on a 60 Hz and a 144 Hz output, values can advance up to 204 times a second [E]. Each surface still paints only on its own frame event, so the cost is JS work and uneven sampling. Fix: evaluate per surface, at that surface's frame time. Stage 1.

### Popups

Today there are no `xdg_popup`s. Use one of:

| Pattern | Use for | Cost |
|---|---|---|
| Full-output transparent `overlay` surface | Launcher, power menu, anything that closes on an outside click | A large surface; see §5 |
| A small layer surface anchored to a corner | Toasts, OSD, menus attached to the bar | Cheap. Outside clicks are not seen |

`xdg_popup` through `zwlr_layer_surface_v1.get_popup` is **planned** as `<Popover anchorRef>`: the compositor positions it, keeps it on screen and dismisses it on an outside click. It is the right base for tray menus and tooltips.

Do not resize a surface every frame; each size needs a configure round trip. Reserve the maximum size and animate inside it. The input region keeps the empty part click-through.

### Input

- Wayland events go into a C queue that JS drains; consecutive pointer motions are merged. There are no C-to-JS callbacks.
- Hit testing walks the layout tree with animated transforms applied, so a sliding button is clickable where it appears.
- Handlers run at React's discrete priority and commit before returning.
- Each surface's input region is computed from what it paints. Transparent areas pass clicks through.
- Keys come through xkbcommon with compose and repeat. **Not supported:** input methods (text-input-v3), text selection, clipboard, drag and drop, touch. CJK input in the launcher therefore does not work.
- Global shortcuts belong to the compositor.

The default keyboard mode is `none`, so clicking a bar doesn't take focus from the active window. Launchers ask for `exclusive`.

### HiDPI

Layout is always in logical pixels. The C library picks the buffer scale: `wp_fractional_scale_v1` + `wp_viewporter` when the compositor has both, else integer `wl_output` scale. A scale change sends `configure` and repaints everything. `RS_SCALE=1.5` forces a scale for testing.

Text advances are unhinted, so layout is the same at every scale. Buffer memory is `width × height × 4 × scale²` per buffer, up to three buffers: 0.3 MB each for a 1920x44 bar, 33 MB each for a full-screen surface on a 4K output.

## 8. Services as hooks

A service is an external store. A hook subscribes to it. Nothing else in the system knows that D-Bus exists.

```ts
interface Service<T> { store: ReadableStore<T>; dispose(): void }   // plus typed actions
const { volume, setVolume } = useAudio();
```

1. **Lazy.** The first subscriber starts the socket or process; the last one leaving stops it after a short grace period.
2. **One instance per process**, shared by all surfaces, so the bar and the control center agree.
3. **Cached snapshots.** `set()` ignores shallow-equal states. A new object on every read would loop in `useSyncExternalStore`.
4. **Replaceable.** `<ShellServicesProvider mode services>` injects mocks for the web, tests and screenshots.
5. **No static Bun or Node imports.** All OS access goes through `SystemIO` in [runtime.ts](../packages/services/src/runtime.ts), so the package bundles for a browser unchanged.

| Transport today | Used for | Next step |
|---|---|---|
| Unix socket | Hyprland | Keep |
| Child process that streams lines (`pactl subscribe`, `busctl`, `udevadm monitor`) | Audio, MPRIS, power | One D-Bus connection in-process. Trigger: more than three helper processes at idle, or a tray, which must *own* a bus name |
| Timers | System stats, audio without `pactl` | Accept, but only while something on screen subscribes |

**Never show invented data on a real desktop.** With no battery, `useBattery()` returns null, and the widget renders nothing.

Wrap compositor-specific hooks before the API freezes: `useWorkspaces()` with a Hyprland adapter, so niri or Sway support does not break users.

## 9. The universal component contract

> A component that uses only the nine primitives, `ShellStyle` or `className`, `animatedStyle`, and service hooks runs unchanged on Wayland and in a browser, with the same layout within 0.5 px (**planned** test) and the same colors. Glyph edges and background blur will differ.

Primitives: `Shell`, `Surface`, `View`, `Text`, `Pressable`, `Input`, `ScrollView`, `Icon`, `Image`. Host nodes behind them: root, surface, view, text, icon, image. Resist adding more.

How the platform is chosen: each primitive looks for an implementation in `PlatformProvider` context, then `setPlatformPrimitives()`, then the Wayland default.

| Topic | Rule |
|---|---|
| Layout | Yoga's defaults are canonical: column, shrink 0, border-box. The web resets CSS to match |
| `className` | Parsed by *our* `tw()` on both hosts. Real Tailwind on one side would drift |
| Strings | Only inside `<Text>` |
| `<div>`, `document`, `window` | Not allowed. The native reconciler throws on unknown elements |
| Shadows, margins outside the box | Clipped at the surface edge on Wayland. Leave a gutter |
| Background blur | A request to the compositor (`ext-background-effect-v1`, **planned**). Designs must stay readable without it |
| Text direction | **Open.** Pango detects direction per paragraph, so Arabic with `align: left` draws right-aligned; a browser uses `dir`. Proposed: both hosts use auto direction (`dir="auto"`), and `align` gains `start` and `end` |
| RTL layout | Not mirrored: Yoga runs left-to-right. A `direction` prop on `Surface` is **planned** |
| Fonts | Ship the font files, or text widths differ between hosts |
| Accessibility | `react-dom` gives it on the web. Native has none yet; AccessKit is the likely route |

**Which npm packages work?** Those that need only React: state (Zustand, Jotai, XState), data (TanStack Query), hooks, headless logic without DOM types, formatting. Packages that render DOM or measure it (Radix, MUI, Motion's DOM components, Recharts) do not. "The whole React ecosystem" means the whole *non-DOM* half, and the README should say so.

## 10. Hot reload and failure

| | Now | Target |
|---|---|---|
| Edit a component natively | `bun --hot`: tree remounts, **state lost**, surfaces handed over | Fast Refresh: state kept |
| Edit on the web | Rebuild and page reload | Bun dev server HMR |
| Syntax error | CLI `dev` restarts only if the new build passes | Same, with an overlay |
| A component throws | Its surface shows an error strip, or goes if the error is above the `<Surface>`; the others stay | Only that surface shows an error strip |

The target recipe, already prototyped, is in prior-art §7: load `react-refresh` before React, keep `core`, `native`, `services` and React outside the reloaded graph, rebuild **one module at a time**, and fall back to re-rendering the entry into the same container. Whole-bundle reload is not enough, because a module-level `createContext` gets a new identity and remounts everything under it.

**Every `<Surface>` has an error boundary**, and `<Shell>` has one around each child. A crashed surface keeps its size and exclusive zone, so windows do not jump.

If the process dies, all surfaces vanish; a supervisor (systemd user unit, `Restart=on-failure`) is the answer. If the compositor dies, the runtime exits with status 1.

## 11. Roadmap

Each stage ships alone and has a **trigger**. Do not start one because it is interesting. All triggers refer to the reference benchmark: the demo's launcher opening, at native resolution, on a real integrated-GPU laptop. **Setting that up comes first; no trigger can be checked without it.**

| Stage | What | Trigger | Size [E] |
|---|---|---|---|
| 0 | MVP, safe | Now | days |
| 1 | Cheap painting wins | Now | days |
| 2 | Display list, native paint thread | Main-thread paint p95 over 4 ms after Stage 1, **or** over 1% of frames missed while React commits | 2–3 weeks |
| 3 | Native animation tick | After Stage 2, still over 1% of animation frames missed, traced to JS pauses | 2–3 weeks |
| 4 | GPU painting with Skia | Native paint p95 over 50% of the frame at the user's resolution, **or** a feature needs it (in-surface blur, shaders, large images) | 4–8 weeks |
| 5 | Leave `bun:ffi` or Bun | A Bun release breaks our FFI, **or** we ship to people who do not have Bun | 1–2 weeks for N-API |

### Stage 0: safe

- Error boundary inside every `Surface`.
- Default `keyboardInteractivity` to `none`.
- One shared set of prop types for `core` and `web`.
- CI: browser bundle check, plus the overlay and bar scenes as benchmarks recording **CPU ms per frame**, which is steadier than fps on shared machines.

### Stage 1: cheap wins

1. **Clip opacity groups** to the node's painted bounds before `pushOpacity`. `damage.ts` already computes `node.bounds`. 6.9 → 0.2 ms [M].
2. **Skip the group** when a node paints a single primitive: multiply its alpha instead.
3. **Paint only the rim of large shadows** (four or eight clipped strips); keep today's path for small boxes. 21.6 → 3.8 ms [M].
4. **Let the compositor animate whole panels.** Give the dim layer and panel their own surfaces, then:
   - dim layer: a 1x1 `wp_single_pixel_buffer` stretched by `wp_viewporter`;
   - fades: `wp_alpha_modifier_v1`, one multiplier per commit, no repaint;
   - slides: subsurface position.

   Our headless Hyprland advertises all three protocols; **nothing here has been tried**. Fall back to painting where they are missing. The risk is keeping two surfaces in step; synchronized subsurfaces commit atomically.
5. **Per-surface animation sampling** for mixed refresh rates.

Item 4 is the most valuable idea on this list. It makes the worst case nearly free at any resolution, and may remove the need for Stage 4.

### Stage 2: display list

JS writes one binary buffer per dirty surface; C reads it.

```
header: surface id, sequence, damage rectangles, op count
op:     u16 kind, u16 flags, u32 node id, then f32 operands
text:   index into a per-surface string table
```

- **Not for FFI speed.** A draw call costs 14.5 ns and packing one op costs 28 ns [M]. The gain is that a list is data: paint it on a native thread, clip it to several damage rectangles, replay it when only the scale changes.
- Lists are **immutable once handed over**. React Native Skia went the other way first and reversed.
- Only `SurfacePaintContext` gets a new implementation. The painter does not change.
- Pango objects stay on one thread. The text caches are already per-thread; the **shadow cache is global and needs a lock or the same treatment**. Measuring stays on the main thread, so caches are duplicated.
- Buffer release and frame events then arrive on the paint thread. Use a separate `wl_event_queue`.

### Stage 3: native tick

JS sends *descriptions* of running animations: node, property, from, to, spring or curve. The native thread evaluates them on each frame event and repaints from the last display list.

- Only `transform`, `opacity` and colors. Layout properties stay in JS.
- `useAnimatedStyle(fn)` with arbitrary JS **stays in JS**. A function cannot cross. Add a declarative form (`animate={{ opacity: spring(1) }}`) that can, and document that it is the fast one.
- JS must be able to read the current value when it interrupts a spring. Share a small `Float64Array` of value and velocity per animation.
- Hit testing needs the same transforms. Read them from that array.

Stop at this subset. Worklets and a second JS runtime are out of scope.

### Stage 4: GPU

- **Skia**, not Vello, for now: proven text, blur filters and drivers. Re-evaluate when Vello GPU calls itself production ready.
- **EGL on a `wl_egl_window`**, not hand-made dmabufs: the driver then owns buffer allocation and synchronization.
- **Keep Pango for shaping and measuring** and hand Skia the glyphs, so no layout changes at the switch.
- **Keep Cairo** as the fallback for VMs and broken drivers, and choose per surface. A static bar gains nothing from a GPU context, which adds memory and startup time.
- One surface must never mix both: attaching shm buffers to a surface under explicit sync can be a protocol error.
- Input to this stage is the Stage 2 list. Without it, Stage 4 means rewriting the painter.

### Stage 5: runtime

Order of preference: N-API addon loaded by Bun; the same addon in Node. After Stage 2 there are only a few native calls per frame, so N-API's higher cost per call (197 against 14.5 ns in Bun [M]) stops mattering.

Embedded QuickJS or Hermes with a Rust core is **rejected**. It would save around 50 MB [E] and lose Node APIs, and with them much of npm. Reopen only if memory becomes the main complaint and Stage 4 has not caused it.

## 12. Risks

| Risk | Likelihood | Impact | Response |
|---|---|---|---|
| Full-screen animation stutters on real hardware | High before Stage 1 | High: it is the first thing people try | Stage 1, then measure on a laptop |
| `bun:ffi` breaks. Bun's docs call it experimental and say not to rely on it in production | Medium | High | Pin Bun. ABI stays plain C with no callbacks. Stage 5 is ready |
| A widget bug takes the desktop down | High today | High | Error boundary (Stage 0), supervisor |
| A user's npm package blocks the JS thread | Medium | Medium | Stages 2–3; a dev warning for tasks over 8 ms |
| C memory bug crashes the shell | Medium | High | One small C file; add an ASan run and an offscreen fuzz test in CI |
| Wayland protocol error disconnects us (a bad size or anchor) | Medium | High | Validate in JS before the call, as `native` does for size 0 |
| `react-reconciler` changes its unversioned host API | Certain over time | Medium | Pin exactly; a host config of about 220 lines; upgrade on purpose |
| Web and native drift | High | Medium | Shared types, layout conformance tests (prior-art §6.5) |
| Only tested on Hyprland, headless | Certain | Medium | Add niri and Sway to CI before claiming support |
| Memory grows past what shell users accept. Noctalia left Qt over this, among other reasons | Medium | Medium | Budget of 80 MB for the bar, tracked in CI |
| Missing services compared with Quickshell | Certain | Medium | Do not claim parity; tray and Bluetooth next |
| No accessibility on native | Certain | High for those affected | Accept `role` and `label` props now, so AccessKit can be added without API changes |

## 13. Rules for contributors

1. Never set React state per frame.
2. Animate `transform` and `opacity`; not size.
3. No `bun:` or `node:` import reachable from a component.
4. No timer that runs while nothing is subscribed.
5. New drawing features go through `SurfacePaintContext`; new platform features through `RenderBackend`.
6. A performance claim comes with a CPU-ms-per-frame number and the machine it came from.

## 14. Open questions

1. What does the launcher cost per frame on a real laptop at 60 and 120 Hz? *Blocks every trigger in §11.*
2. Does compositor-driven fading (Stage 1, item 4) stay in step with painted content on Hyprland, niri and Sway?
3. Do we detect text direction on both hosts? *Needs an answer before the API freezes.*
4. How large can a user's shell get before one JS thread is the limit? A 611-node full relayout already takes 2.9 ms [M].
