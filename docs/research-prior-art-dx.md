# Prior art, universal DX and styling (Lane 3)

Researched 2026-12-10. Scope: what to copy, what to avoid, and the proposed API, styling, reload and web-parity contracts.

Evidence labels: **[T]** tested here on Bun 1.4.4 / React 19.3.1 / react-reconciler 0.34.0; **[D]** read in the linked docs; **[K]** background knowledge, not re-verified. Code blocks are proposals unless marked [T].

## 1. Decisions for the architect

1. **Own a small React host; do not build on One, GTK or Slint.** None gives us React + layer-shell + our own pixels. The searches found no existing React reconciler that drives layer-shell without GTK (absence of results, not proof).
2. **Copy One's shape, not its runtime.** One app tree, two hosts, thin entry files, Bun as the only toolchain.
3. **Native renderer and DOM share one resolved style object.** `className -> ResolvedStyle -> {Yoga + paint} | CSS`. Do not let real Tailwind style the web while our parser styles native; they will drift.
4. **Promise "same layout, same tokens", not "pixel identical".** Text rasterization and compositor blur cannot match. §6.5 lists what can be tested.
5. **Fast Refresh must be module-granular.** Whole-app re-import destroys the Wayland surface if user code has a module-level `createContext` [T]. §7 has the working recipe.
6. **Put an error boundary inside every `<Surface>`.** An uncaught render error unmounts the root and kills the bar [T]. With the boundary inside, the surface survives [T].
7. **Services are external stores behind a transport** (`native | mock | bridge`), outside the hot-reload graph.
8. **Fix module resolution before writing platform files.** The current `tsconfig.json` `paths` would silently defeat platform conditions [T]. See §2.3.

## 2. One (onestack.dev)

### 2.1 What One is today

The brief describes the older Vite + React Native generation [K]. **Current One (npm `3.2.5`) is different**, and closer to what we want:

| Topic | Current One [D] |
|---|---|
| Model | React DOM elements and CSS as the shared language; DOM on web, a shared C++20 layout/CSS core on native ([runtime](https://onestack.dev/docs/runtime)) |
| Toolchain | "Bun is the whole toolchain... without Vite, Metro, or Babel" ([intro](https://onestack.dev/docs/introduction)) |
| Files | `.web`, `.native`, `.desktop`, `.linux`, `.macos`, `.ios`, `.android`, `.windows`; `web-only`/`native-only` guards **fail the build** in the wrong bundle ([environment](https://onestack.dev/docs/environment)) |
| Animation | Evaluated natively per display tick, "zero JS callbacks per frame" ([runtime](https://onestack.dev/docs/runtime)) |
| HMR | 22–49 ms warm on web; no Linux figure published ([runtime](https://onestack.dev/docs/runtime)) |
| Data | Route loaders; `one/data`; sync engines listed as "Outside One" ([data](https://onestack.dev/docs/data), [status](https://onestack.dev/docs/status)) |
| Linux | "Developing". A **GTK 4** host needing Wayland, Vulkan, libadwaita, WebKitGTK and more ([desktop guide](https://onestack.dev/docs/guides-desktop-native)) |

**Why not use One itself:** its Linux target is a GTK 4 application-window host, its pages never mention layer-shell, and its platform table lists Notifications and Device/Network/Battery as unavailable on Linux ([support](https://onestack.dev/native/platform-support)).

### 2.2 Translation

| One principle | react-shell rule |
|---|---|
| One tree, two hosts | `App.tsx` has zero platform imports; `entry.wayland.tsx` and `entry.web.tsx` each install a host |
| Platform file is the exception | Allow `.wayland.ts` / `.web.ts` in renderer, transport and user escape hatches; target none in the demo's UI |
| Wrong-platform import is a build error | CI bundles the demo with `target: "browser"` and fails on `bun:`/`node:` imports |
| Native owns frames | React commits *targets*; the host runs springs. No React render per animation frame |
| Data hook hides its origin | `useBattery()` has one signature; the entry file selects the transport |
| Loaders / local-first | Last-known snapshot renders synchronously, updates stream in. Routing and SSR do not apply |

### 2.3 Module resolution (tested)

| Mechanism | Result on Bun 1.4.4 [T] |
|---|---|
| `package.json` export conditions | Works: `bun --conditions=wayland`, and `browser` with `--target=browser` |
| Same, plus `tsconfig` `paths` for that package | **Conditions ignored**; `paths` wins |
| TypeScript `moduleSuffixes: [".wayland", ""]` | **Unsupported**: "moduleSuffixes is not supported yet" |

The repo currently maps every `@react-shell/*` through `paths`. Recommended:

- **Renderer seam: host injection.** `core` defines primitives that read an installed host and imports neither `native` nor `web`. This works with the repo as it is today.
- **User platform files: export conditions** (`wayland`, `browser`, `default`); remove `paths` for those packages and let workspace links resolve. Set `customConditions` for typechecking.
- If extension-based files are wanted for app code, add a Bun `onResolve` plugin. Do not assume Bun does it.

## 3. Prior art

### 3.1 Summary

| Project | Language / UI model | Pixels and layout | Reload | Layer-shell | Take | Avoid |
|---|---|---|---|---|---|---|
| **Quickshell** 0.3.2 | QML bindings | Qt Quick GPU scene graph | Live, in process | Built in | Surface model, variants, state-preserving reload | Second language; no web target |
| **AGS + Astal + Gnim** | TSX on GJS, signals, **not React** | GTK 3/4 widgets + GTK CSS | Not documented in pages read | gtk-layer-shell | Service breadth, `ags init`/`types` DX | GTK layout/CSS ceiling, GJS ecosystem |
| **Ignis** | Python bindings | GTK 4 | `ignis reload` command; no watcher documented | Yes | Simple `Service.get_default()` | Rewrite in progress, API churn |
| **react-gtk / GTKX** | Real React | GTK 4 widgets | GTKX: Fast Refresh | Not verified | Proof that React + Fast Refresh fits desktop Linux | Widget semantics leak into React |
| **node-gtk** | Imperative GObject bindings | GTK 4 | CSS hot reload | Via introspection [K] | – | Not a UI model |
| **React Native Skia** | React → display list | Skia; CanvasKit on web | RN's | No | Immutable display list, animated values bypass React | 2.9 MB gz WASM on web |
| **Proton Native** | React → Qt widgets | Qt + Yoga | v2 yes | No | Cautionary tale | Wide native widget matrix |
| **Slint** 1.19 | `.slint` DSL, compiled | femtovg / Skia / software | Live preview | Third-party crates only | Preview tooling; software fallback | DSL; Node binding is beta |
| **NativeScript** 9.1 | JS calls platform APIs directly | OS widgets | Vite HMR, no restart | No (iOS/Android/visionOS) | Typed direct bindings for services | Chatty per-property crossings; JS on UI thread |

### 3.2 Quickshell: where the polish comes from

This is the bar to beat. The causes, separated:

1. **GPU scene graph on a render thread.** On many configurations Qt renders on a dedicated thread; `Animator` types run there, though ordinary `NumberAnimation` runs on the GUI thread ([scene graph](https://doc.qt.io/qt-6/qtquick-visualcanvas-scenegraph.html)). Primitives are batched ([renderer](https://doc.qt.io/qt-6/qtquick-visualcanvas-scenegraph-renderer.html)).
   → Animate in the host, frame-callback paced, independent of React commits.
2. **Motion is declarative and everywhere.** `Behavior on x { ... }` animates any bound change [K].
   → `transition-*` must work on *any* animatable class change, with springs. This matters more to perceived quality than renderer choice.
3. **Fine-grained bindings.** A volume change touches one property [K].
   → Selector hooks, stable snapshots, and commits that upload only changed nodes.
4. **Window semantics are first-class** ([PanelWindow](https://quickshell.org/docs/v0.3.2/types/Quickshell/PanelWindow/)). `anchors`, `margins`, `exclusiveZone`, `exclusionMode`, `mask`, `screen`.
   → `mask` enables the signature look: a large transparent surface in which rounded popouts morph without resizing the surface. We need it in v1.
5. **`Variants`: one delegate per model value** ([docs](https://quickshell.org/docs/v0.3.2/types/Quickshell/Variants/)).
   → In React this is `screens.map(...)` with keys. No special primitive; key by connector name.
6. **Reload reuses windows.** `Reloadable` matches old and new objects by `reloadableId`; `PersistentProperties` survive; `LazyLoader` loads synchronously during reload "so windows can be reused" ([Reloadable](https://quickshell.org/docs/v0.3.2/types/Quickshell/Reloadable/)).
   → Fiber identity does the matching for us, if reload is done properly (§7).
7. **`ScriptModel` diffing** prevents list delegates being recreated ([docs](https://quickshell.org/docs/v0.3.2/types/Quickshell/ScriptModel/)). → React keys already do this.
8. **Deep services.** Hyprland, PipeWire, MPRIS, notifications, tray, UPower, Bluetooth, networking, PAM, greetd, polkit ([types](https://quickshell.org/docs/v0.3.2/types/)). We will trail here for a long time; do not claim parity.

Where react-shell can win: React/TypeScript, npm, a browser studio, and state-preserving reload via Fast Refresh. Where it will not: RAM and startup probably, service breadth certainly.

A market signal: [Noctalia](https://github.com/noctalia-dev/noctalia), originally a Quickshell shell [K], now describes itself as "built directly on Wayland and OpenGL ES with no Qt or GTK dependency". Owning the renderer is a viable path for shells.

### 3.3 AGS / Astal / Gnim

Three layers: Astal (Vala/C service and widget libraries), Gnim (JSX and signals for GJS), AGS (CLI) ([AGS](https://github.com/Aylur/ags), [Gnim](https://aylur.github.io/gnim/)). It looks like React but is not: no reconciler, no React hooks or ecosystem.

- **CSS ceiling, precisely.** GTK 4 now supports variables, `calc()`, media queries, transitions, keyframes, shadows, transform and `filter`. What is absent is *layout*: no flex, grid, `position`, `width`/`height` or `z-index` ([properties](https://docs.gtk.org/gtk4/css-properties.html)). Layout lives in widget props, so web skills transfer halfway.
- **GJS friction** [K]: SpiderMonkey + GObject lifetimes, limited npm/Node compatibility, toggle-ref leaks when signals are not disconnected. No benchmark was run here; treat memory claims as unmeasured.
- **Copy:** Astal's service list is the best backlog: Apps, Battery, Bluetooth, Hyprland, Mpris, Network, Notifd, PowerProfiles, Tray, WirePlumber and others ([list](https://aylur.github.io/astal/guide/libraries/references)).

### 3.4 Ignis

Python + GTK 4, `.bind()` reactivity, CSS/SCSS ([docs](https://ignis-sh.github.io/ignis/stable/)). Its README says it is "currently being rewritten in Rust" and the API may change ([repo](https://github.com/ignis-sh/ignis)). It inherits GTK's layout model.

### 3.5 react-gtk, GTKX, node-gtk

- [react-gtk](https://github.com/clayrisser/react-gtk): React renderer over node-gtk, Yoga flexbox, elements generated from GIR. Yoga plus GTK means two layout engines negotiating size, a bad seam.
- [GTKX](https://gtkx.dev/): the strongest React-on-Linux project found. Node owns the process, GLib runs inside Node's loop, generated bindings, Fast Refresh that "keeps its state". Needs Node 26.7+, GTK 4.20+. **This is the fallback if our renderer fails.**
- [node-gtk](https://github.com/romgrk/node-gtk): bindings only.

Lesson: integrating a foreign event loop with the JS loop is *the* design problem. Wayland's fd has the same issue.

### 3.6 React Native Skia

The scene graph moved from a mutable C++ SkiaDOM to "essentially an immutable display list with support for animation values", because mutation from JS and UI threads "created performance bottlenecks at animation time" ([Shopify](https://shopify.engineering/webgpu-skia-web-graphics)). Shared values go straight into props ([docs](https://wcandillon.github.io/react-native-skia/docs/animations/animations/)).

Take: commit → immutable paint list → host. Avoid: CanvasKit on web (2.9 MB gzipped, [docs](https://wcandillon.github.io/react-native-skia/docs/getting-started/web/)) and worklets, whose second JS runtime and compiler transform are disproportionate for springs and tweens. A future `<Canvas>` primitive could justify them.

### 3.7 Proton Native: why it struggled

v1 depended on `libui-node`; v2 on `node-qt-napi`, Yoga and React 16 (npm manifests). The README says the maintainer has no time ([repo](https://github.com/kusti8/proton-native)). Reading the causes from that history [K, inference]:

1. Wrapping OS widgets means owning a widget × platform × version matrix. → We paint five host node types.
2. It rewrote its backend between majors. → Freeze a narrow host interface first (§4.2).
3. "React Native compatible" invited unbounded expectations. → Publish a supported subset; unknown classes must error in dev.
4. Native add-on install pain. → One C ABI `.so`, no per-Node-version addon.

### 3.8 Slint

Compiles `.slint` to native; Rust, C++, JS, Python; GPL / royalty-free / commercial licences ([repo](https://github.com/slint-ui/slint)). Layer-shell comes from third parties such as [layer-shika](https://docs.rs/crate/layer-shika/latest), which says it is not production ready. Its DSL and compiled property graph make it a poor React target. Take: live preview as a headline feature.

### 3.9 NativeScript

"Platform APIs directly to the JavaScript runtime (with strong types)" ([docs](https://docs.nativescript.org/)), with JS on the UI thread ([threading](https://docs.nativescript.org/guide/multithreading)). Excellent for *services*. For *rendering* it implies many synchronous crossings; ours should be **one batched buffer per commit**.

## 4. API design

### 4.1 Example

```tsx
// App.tsx: no platform imports
import { Shell, Surface, View, Text, Icon, Pressable, useScreens } from "@react-shell/core";
import { useHyprlandWorkspaces, useClock } from "@react-shell/services";

export function App() {
  return (
    <Shell>
      {useScreens().map((s) => (
        <Surface key={s.name} screen={s.name} namespace="bar" anchor="top left right"
                 height={44} exclusive="auto" className="px-3 py-1.5">
          <View className="flex-1 flex-row items-center justify-between px-3 rounded-full bg-zinc-900/80 border border-white/10">
            <Workspaces monitor={s.name} />
            <Clock />
          </View>
        </Surface>
      ))}
    </Shell>
  );
}

function Workspaces({ monitor }: { monitor: string }) {
  const { status, data, actions } = useHyprlandWorkspaces({ monitor });
  if (status !== "ready") return null;
  return (
    <View className="flex-row items-center gap-1">
      {data.map((w) => (
        <Pressable key={w.id} onPress={() => actions.focus(w.id)}
          className={`h-2 rounded-full transition-all duration-200 hover:bg-white/60 ${w.focused ? "w-6 bg-sky-400" : "w-2 bg-white/30"}`} />
      ))}
    </View>
  );
}

function Clock() {
  const now = useClock({ precision: "minute" });
  return <Text className="text-sm font-medium text-white">{now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</Text>;
}
```

```tsx
// entry.wayland.tsx
render(<App />, { host: waylandHost(), services: nativeServices() });
// entry.web.tsx
render(<App />, { host: webHost({ screens: [{ name: "eDP-1", width: 1440, height: 900, scale: 1 }] }), services: mockServices() });
```

### 4.2 Primitives

Host nodes are kept to five: `surface`, `view`, `text`, `image`, `path`. Everything else is composition.

| Primitive | Contract | Wayland | Web |
|---|---|---|---|
| `Shell` | Provides theme, screens, services; renders no node | – | – |
| `Surface` | Layer surface, below | `zwlr_layer_surface_v1` | Positioned element in the desktop frame |
| `View` | Flex box, paint, pointer events | Yoga node + paint | `div` |
| `Text` | Only place strings may appear; nested `Text` = spans; `numberOfLines` | Shaped, measured via Yoga measure func | `div` / `span` |
| `Icon` | Bundled SVG paths by `name`, `size`, `color`; icon-theme lookup is separate (`appIcon`) | `path` | inline SVG |
| `Image` | `src`, `fit`, required or intrinsic size; async decode | texture/surface | `img` |
| `ScrollView` | One clip + offset; wheel, kinetic touchpad | host-owned offset | `overflow:auto` |
| `Input` | Controlled text; needs `keyboard="on-demand"` on its surface | xkb; IME through text-input-v3 **later** | `input` |
| `Pressable` | `onPress`, `onHoverChange`, states; role=button | hit test | `button`, reset |
| `Portal` | Renders into another surface, or `kind="popup"` anchored to a ref | `xdg_popup` via `get_popup`, or layer surface | positioned in frame overlay |

```ts
interface SurfaceProps {
  namespace: string;                       // fixed after creation
  screen?: string;                         // connector; change => recreate
  layer?: "background" | "bottom" | "top" | "overlay";   // default "top"
  anchor?: string;                         // "top left right"; "" centers
  width?: number | "auto"; height?: number | "auto";
  margin?: number | Partial<Record<"top" | "right" | "bottom" | "left", number>>;
  exclusive?: "auto" | "ignore" | number;  // default 0: reserve nothing, respect others
  keyboard?: "none" | "on-demand" | "exclusive";
  inputRegion?: "full" | "none" | "auto";  // auto = union of Pressable/Input/opaque Views
  blur?: boolean;                          // request only, see 6.4
  visible?: boolean;                       // keeps React state, unmaps the surface
  className?: string;
}
```

Dev errors on both hosts: nested `Pressable`s (invalid nested `<button>` on web), and bare strings outside `<Text>`.

### 4.3 Wayland rules the API must encode

From [layer-shell v5](https://wayland.app/protocols/wlr-layer-shell-unstable-v1):

- `set_size` of 0 requires opposite anchors, else a **protocol error that disconnects the client**. Validate in JS: if a dimension is unspecified and not double-anchored, use Yoga's measured size.
- Output and namespace are fixed at creation; layer is mutable since v2. Changing `screen`/`namespace` recreates the surface, with a dev warning.
- `ack_configure` precedes the commit that uses that size. First paint waits for configure.
- Exclusive zone applies to one edge, or an edge plus both perpendicular edges. `exclusive="auto"` is size + margin for those anchors only; warn otherwise. `-1` (`"ignore"`) extends under other panels.
- Popups: create `xdg_popup` with NULL parent, call `get_popup` before its first commit.
- **Do not animate surface size per frame**; each step is a configure round trip. Reserve the maximum size, animate inside, and restrict input with `inputRegion`.
- Shadows are clipped at the surface edge. The surface needs gutter padding, and the exclusive zone must not count the gutter.

### 4.4 Accessibility

Custom pixels have no AT-SPI tree. State this as a v1 limitation. Accept `role` and `label` props now: the web host emits ARIA, and native can add AccessKit/AT-SPI later. Honour reduced motion from the start.

## 5. The web preview ("Studio")

The web host uses **react-dom**, not a second custom reconciler: free devtools, inspector, text and accessibility. A `<DesktopFrame>` per simulated screen must reproduce compositor *arrangement*, or the preview will lie:

```
usable = screen
for layer in [overlay, top, bottom, background]:           # exclusive pass
  for surface with exclusive > 0: place in usable, then shrink usable by zone
for every other surface:
  exclusive === "ignore" ? place in screen : place in usable
paint: wallpaper < background < bottom < fake tiled windows (fill usable) < top < overlay
```

The ordering matches wlroots-style arrangement [K]; compositors may differ. Keep this a pure function (`arrange(screen, surfaces)`) with unit tests.

Studio features, in order of value: screen size/scale/second monitor; mock state panel (battery 4%, unplugged, player paused, notification burst); wallpaper and blur toggle; reduced motion; optional Yoga overlay to show layout drift.

Not simulated, label in the UI: real keyboard exclusivity, popup grabs, compositor blur quality, output hotplug timing, frame pacing.

## 6. Styling

### 6.1 Pipeline

```
className string
  -> tokenize + variants (hover: active: focus: disabled: group-hover: dark:)
  -> cached rule lookup -> ResolvedStyle (frozen; plain numbers, RGBA)
       |- native: Yoga setters + paint record
       '- web:    generated CSS class from the same ResolvedStyle
```

```ts
interface ResolvedStyle {
  layout: { flexDirection?; flexGrow?; flexShrink?; flexBasis?; alignItems?; justifyContent?; gap?;
            padding?; margin?; width?; minWidth?; position?; inset?; overflow?; display?; aspectRatio? /* ... */ };
  paint: { background?: RGBA; gradient?: { angle: number; stops: { color: RGBA; at: number }[] };
           border?: { width: Edges; color: RGBA }; radius?: Corners;
           shadows?: { x; y; blur; spread; color: RGBA }[];
           opacity?: number; transform?: { x; y; scale; rotate }; clip?: boolean };
  text: { family?; size?; weight?; lineHeight?; color?: RGBA; align?; tracking? };
  motion?: { props: string[]; duration: number; delay: number; easing: Easing | Spring };
  states: Record<StateKey, PartialStyle>;
}
```

`style={{...}}` takes the same typed shape and wins over classes.

### 6.2 Why not run Tailwind at runtime

Tailwind 4.3.5's `compile().build()` was tried on 12 candidate classes (38 ms cold) [T]. It emits CSS that assumes a browser engine: `oklch()`, `color-mix(in oklab, ...)` under nested `@supports`, `calc(var(--spacing) * 2)`, `calc(infinity * 1px)` for `rounded-full`, `@property`, `@layer`. Consuming it means writing a CSS engine, which is exactly what One did in C++20.

So: **write a small parser for a documented subset; use the Tailwind package only as a test oracle and as the source of default theme values.** NativeWind makes the opposite trade (compile to native styles, reuse Tailwind's stylesheet on web, [docs](https://www.nativewind.dev/v5)), which is reasonable for React Native and wrong for strict parity.

### 6.3 Supported subset (v1)

| Group | Utilities |
|---|---|
| Flex | `flex flex-row flex-col flex-wrap flex-1 grow shrink-0 items-* justify-* self-* gap[-x/-y]-*` |
| Box | `p* m* w-* h-* size-* min/max-* (incl. full, 1/2, [13px]) overflow-hidden aspect-*` |
| Position | `relative absolute inset-* top-* ... z-*` |
| Paint | `bg-{color}[/alpha] bg-linear-to-{dir}` (alias `bg-gradient-to-*`) `from/via/to-* rounded[-corner]-* border[-edge]-* shadow-* opacity-*` |
| Transform | `translate-x/y-* scale-* rotate-*` (do not affect layout) |
| Text | `text-{size} text-{color} font-{weight,family} leading-* tracking-* text-center truncate line-clamp-* tabular-nums` |
| Motion | `transition transition-{colors,opacity,transform,all} duration-* delay-* ease-* spring-{snappy,bouncy,soft}` |
| States | `hover: active: focus: disabled: group-hover: dark:` |

Excluded from v1: grid (no Grid enum in `yoga-layout` 3.2.1 [T]), `space-x-*` (use gap), `ring`, `inset-shadow`, arbitrary selectors, media queries, `backdrop-blur-*` (§6.4).

Rules:
- **Conflict order:** later class in the string wins, unlike CSS. It is what people expect from tailwind-merge and it is trivially identical on both hosts. Longhand beats shorthand (`px-4` over `p-2`); states beat base.
- **Unknown class:** dev warning with nearest match, once per class. Never silent.
- **Cache** by full class string, bounded; return frozen objects so unchanged strings cost one lookup and a reference compare.
- Interaction states resolve **in the host**. Hover must not cause a React render.
- `size`/`w`/`h` under `transition-all` animates layout. Permit it, but prefer transforms in the demo.

### 6.4 Parity rules

Yoga defaults differ from CSS ([Yoga](https://www.yogalayout.dev/docs/styling/)): column direction, shrink 0, `position: relative`, `align-content: flex-start`, border-box. Keep Yoga's defaults and reset the web:

```css
.rs-view { display:flex; flex-direction:column; flex-shrink:0; align-content:flex-start;
           position:relative; box-sizing:border-box; min-width:0; min-height:0;
           margin:0; padding:0; border:0 solid transparent; background:none; font:inherit; text-align:start; }
.rs-text { display:block; box-sizing:border-box; flex-shrink:0; white-space:pre-wrap; overflow-wrap:break-word;
           margin:0; font:400 14px/20px "Inter Shell"; color:#fff; }
```

| Topic | Canonical rule |
|---|---|
| `flex-1` | grow 1, shrink 1, basis `0px` on both; never `0%` |
| Colors | Convert theme `oklch` to sRGB once at generation; alpha modifier multiplies alpha |
| Gradients | sRGB interpolation on both (Tailwind v4 defaults to oklab on web; we override) |
| `rounded-full` | Resolve to a large radius, clamp to half the short side |
| Text inheritance | None through `View`; only nested `Text` inherits. Same on web |
| Fonts | **Ship the font file** and load the same bytes on both hosts; explicit line height always |
| Scale | Layout in logical px; `pointScaleFactor` = output scale |
| Opacity | Group opacity on both (native needs an offscreen layer when children overlap) |
| Clip | `overflow-hidden` clips to the rounded border |
| Shadow | CSS sigma = blur / 2; cache the blurred mask by size/radius/blur |

**Backdrop blur is not a style.** Layer-shell has no blur request. [`ext-background-effect-v1`](https://wayland.app/protocols/ext-background-effect-v1) (staging) sets only a *region* and leaves the algorithm to the compositor; on Hyprland the alternative is user `layerrule` config matched by namespace [K]. Hence `<Surface blur>` is a hint: protocol if advertised, else nothing; CSS `backdrop-filter` in preview. Designs must remain legible with no blur.

### 6.5 What "identical" means, as tests

1. Parser snapshots: class → `ResolvedStyle` (one implementation, both hosts).
2. **Layout conformance:** ~40 fixture trees with fixed-size leaves, Yoga rects vs `getBoundingClientRect`, tolerance 0.5 px. Must pass.
3. Text fixtures: same font, tolerance 1 px width per line; line breaks may differ. Report, do not block.
4. Paint: compare screenshots by eye for radii, borders, gradients, shadows; no pixel gate, since rasterizers differ.

## 7. Hot reload without losing the surface

### 7.1 What was tested [T]

A minimal custom reconciler + `react-refresh` 0.19 under Bun, with `Bun.build({ reactFastRefresh: true, packages: "external" })`. Counting host instances:

| Edit | Whole-app bundle re-import | Module-granular re-import |
|---|---|---|
| Change a class | State kept, surface kept | State kept, surface kept |
| Add a hook | That component resets, surface kept | Same |
| Syntax error | Build rejects, old UI stays | Same |
| App has module-level `createContext` above the surface | **Surface destroyed, state lost** (new context identity) | **State kept, surface kept** |
| Component throws, no boundary | Root unmounted, **surface destroyed** | not separately measured |
| Component throws, boundary *inside* `Surface` | Surface kept; recovers on fix | not separately measured |

Rebuild + import took about 3–7 ms on this three-file toy; it excludes layout, paint and file-watch debounce. Expect more in a real app.

**Do not use `bun --hot` as the mechanism.** It re-evaluates *all* files outside `node_modules` and keeps only `globalThis` ([Bun docs](https://bun.com/docs/runtime/watch-mode)). New component identities remount; the renderer, Wayland connection and services would be re-evaluated too.

### 7.2 Recipe

1. **Order:** before React or the reconciler loads, `RefreshRuntime.injectIntoGlobalHook(globalThis)`; after creating the renderer, call `injectIntoDevTools()`; define global `$RefreshReg$` and `$RefreshSig$`. Bun emits calls to those globals with stable `file:Component` ids.
2. **Boot runtime stays outside the graph:** `core`, `native`, `services`, React are external singletons and never re-evaluated. Wayland connection, outputs, buffers and stores live there.
3. **Build each app module separately.** A resolver plugin rewrites relative imports to the dependency's current versioned output, marked external (`m12.js`).
4. **On save** (debounce ~20 ms):
   - rebuild the changed module; on failure keep the old tree and show an error overlay;
   - if it exports only components, re-evaluate it alone;
   - otherwise invalidate importers upward until component-only modules;
   - call `performReactRefresh()`;
   - if a path reaches the entry with no boundary (shared store, context file), re-render the new root element into the **same** container.
5. **Web** gets the same behaviour free from Bun's dev server HMR, which is frontend-only ([docs](https://bun.com/docs/bundler/hot-reloading)). One save refreshes both.
6. **Theme or class edits** need no special path.

Known costs: old module versions cannot be unloaded, so dev memory grows; offer a full restart command. Editing `SurfaceProps` values must map to setters, not recreation, except `screen`/`namespace`. A `useEffect` re-runs on refresh, so services must not be started from user effects.

### 7.3 Zero-flicker requirements on the native side

- Never attach a null buffer during a reload; keep the last buffer until the next frame is ready.
- Coalesce React commits into one Wayland commit per frame callback.
- `<Surface>` wraps children in an error boundary automatically. On error it draws a compact red strip **within current bounds** (so the exclusive zone and windows do not jump), retries on the next refresh, and logs the stack.
- For full restarts, flicker is unavoidable: the process owns the surface. Persist opt-in state (`usePersistentState(key)`) to `$XDG_RUNTIME_DIR`.

### 7.4 Dev commands

```
react-shell dev            # wayland, Fast Refresh
react-shell dev --web      # Studio, mock services
react-shell dev --web --live   # Studio, real data through the bridge
react-shell msg toggle launcher # IPC to the running shell, for compositor keybinds
react-shell doctor         # compositor, protocols, D-Bus owners, fonts
```

`msg` is easily forgotten and essential: without it users cannot bind Super+Space to a launcher.

## 8. Services and data hooks

### 8.1 Contract

```ts
type ServiceState<T> =
  | { status: "loading" }
  | { status: "ready"; data: T; stale?: boolean }
  | { status: "unavailable"; reason: string };   // no battery, not Hyprland, name taken

interface Service<T, A> {
  subscribe(fn: () => void): () => void;   // ref-counted: first starts, last stops after a grace period
  getSnapshot(): ServiceState<T>;          // SAME reference until data changes
  actions: A;                              // async; reject with typed errors
}
interface ServiceTransport { get<K extends ServiceName>(name: K): ServiceMap[K] }
```

Hooks wrap `useSyncExternalStore` and accept an optional selector plus equality. React requires `getSnapshot` to return a cached immutable value; a fresh object each call loops forever ([React](https://react.dev/reference/react/useSyncExternalStore)). `unavailable` is a normal state, not an exception: desktops have no battery.

### 8.2 Hooks and sources

| Hook | Data | Actions | Linux source | Traps |
|---|---|---|---|---|
| `useHyprlandWorkspaces` | id, name, monitor, focused, occupied, urgent | `focus`, `moveWindow` | Sockets in `$XDG_RUNTIME_DIR/hypr/$HIS/`: `.socket.sock` for requests, `.socket2.sock` for events ([IPC](https://wiki.hypr.land/IPC/)) | Events are `EVENT>>DATA\n`: buffer partial lines; on any workspace event re-query JSON (coalesced) rather than trusting payload shapes, which vary by version. New connection per request |
| `useAudio` | volume, muted, sinks, default | `setVolume`, `toggleMute`, `setDefault` | PipeWire; `pactl subscribe` is an acceptable v1 | Optimistic update while dragging; ignore echoes |
| `useMpris` | players, active, metadata, position | `playPause`, `next`, `seek` | Session bus `org.mpris.MediaPlayer2.*` | `Position` **does not** emit `PropertiesChanged`; extrapolate by `Rate`, correct on `Seeked` ([spec](https://specifications.freedesktop.org/mpris/latest/Player_Interface.html)) |
| `useNotifications` | list, history, DND | `dismiss`, `invoke` | Own `org.freedesktop.Notifications` | Name has a single owner. Never steal silently: if taken, `unavailable("owned by mako")`. Honour `replaces_id`; emit close reasons ([spec](https://specifications.freedesktop.org/notification/latest/protocol.html)). Body is untrusted markup |
| `useBattery` | percent, state, time left | – | UPower display device, system bus | Seven states including pending charge ([UPower](https://upower.freedesktop.org/docs/Device.html)) |
| `useNetwork` | kind, ssid, strength, connectivity | `scan`, `connect` (later) | NetworkManager, system bus | May be absent (iwd, systemd-networkd) |
| `useClock` | `Date` | – | Timer aligned to the next boundary | `precision: "minute"` wakes 60×/h, not 3600; re-sync after resume |
| `useScreens` | name, size, scale | – | `wl_output` / frame config | Key by connector name |

Keep hooks compositor-neutral where possible: ship `useWorkspaces()` with a Hyprland adapter and let `useHyprlandWorkspaces()` be an alias, so niri/Sway do not force an API break.

### 8.3 Transports

```
             useBattery()
                  |
          ServiceTransport
   native         mock              bridge
 D-Bus/IPC   simulated + panel   WebSocket -> native
 (Wayland)   (web default, CI)   (web --live)
```

- **Mock is interactive, not static.** `actions.focus(3)` updates mock state; volume drags; the track position advances. Deterministic seed and clock for screenshots. Default for web, so a hosted demo needs no backend.
- **Bridge** runs the same native services and forwards snapshots: `{t:"sub",s}` → `{t:"snap",s,rev,state}`; `{t:"act",id,s,name,args}` → `{t:"ack",id,ok}`. On disconnect mark data `stale: true`; resubscribe with backoff.
- **Contract tests** run one suite against mock and native, so the preview cannot drift from reality.

**Bridge security.** It exposes notification bodies, SSIDs and media titles, plus session control, and browsers permit any website to open a WebSocket to localhost. Required: bind `127.0.0.1`; check `Origin`; random per-run token; read-only by default, `--allow-actions` to enable; explicit action allowlist and argument validation; **no generic exec or D-Bus passthrough**. Notifications stay off unless enabled.

## 9. Risks

| Risk | Severity | Mitigation |
|---|---|---|
| Text (shaping, fallback, emoji, metrics) consumes the schedule | High | Mature shaper, one shipped font, defer IME and rich text |
| "Identical" is over-promised | High | §6.5 tests define it; say so in the README |
| JS GC or slow renders stall animation | High | Host-side animation; measure p99 frame time, not average |
| Wayland fd vs Bun event loop causes latency or busy polling | High | Native thread or blocking wait handing events to JS; measure idle CPU (target near 0%) |
| Protocol errors kill every surface | Medium | Validate `SurfaceProps` in JS; test on headless compositor |
| Resize/configure races | Medium | One size authority: compositor configure → Yoga root → paint |
| Service scope creep | Medium | Workspaces, clock, battery, audio, MPRIS first; tray, Bluetooth, network actions later |
| Secrets via notifications/bridge | Medium | §8.3 |

## 10. Acceptance checklist

- [ ] Demo `App.tsx` runs on both hosts with no platform branches
- [ ] Browser bundle contains no `bun:` / `node:` import
- [ ] 40 layout fixtures within 0.5 px, Yoga vs DOM
- [ ] Editing a class keeps `useState` and the same `wl_surface`, with a module-level context in the app
- [ ] Throwing component keeps the surface and exclusive zone; a fix recovers
- [ ] Hover and running transitions cause zero React commits
- [ ] Idle: no repaint between clock ticks
- [ ] Every hook renders sensibly in `loading`, `ready` and `unavailable`
- [ ] Mock and native pass the same service contract suite
- [ ] Monitor unplug/replug restores its bar without restart

## 11. Not verified

- No Wayland surface was created in this lane; the reload tests counted reconciler instances.
- No memory, frame-time or startup benchmarks of Quickshell, AGS or others. Any comparative performance claim needs measuring.
- Whether GTKX supports layer-shell, and AGS hot-reload status: not found in pages read. React Native Skia's Node headless mode and React Strict DOM were not evaluated.
- `vxrn.dev` did not resolve; nothing here relies on it.
