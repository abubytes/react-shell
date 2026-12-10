# Effect UI on react-shell

**Update, 2026-12-11:** plan step 1 is done but for moving the spike to a package. [What changed](#changes-needed-elsewhere-in-priority-order).

Researched 2026-12-10 against Effect UI commit `9a74c82` (2026-12-01) and `effect` 4.1.6.
Paths starting with `packages/ui*` are in [Effect-TS/ui](https://github.com/Effect-TS/ui). The proof is in [spikes/effect-ui](../spikes/effect-ui).

## Summary

- **Effect UI is not a React library.** It is a frontend framework with its own virtual DOM, written on Effect and the Elm Architecture. It ships browser, terminal (OpenTUI) and React Native (Fabric, "without React") renderers, and an unstyled component kit.
- **It can be used with react-shell.** Its renderer draws through a public `Renderer.Host` interface meant for third parties. We implement that interface over `ShellNode`, below React.
- **Recommendation: a host adapter (option b)**, showing Effect UI's HTML vocabulary, plus `packages/services` exposed as Effect services (option c). The host takes a small part of option (a): a fixed table of elements and class variants, not a DOM.
- **It already runs.** One component file using Effect UI Kit's `Button`, `Switch` and `Progress` and our audio service runs on a Wayland layer-shell surface, and in Chrome beside our react-dom primitives.
- **The hard part is popups.** 33 of the 55 kit modules depend on "mounts", code that receives a real DOM element. Menus, selects, comboboxes and anything positioned or animated needs native replacements for those.

## What Effect UI is

| Question | Answer | Source |
| --- | --- | --- |
| Renders through | Its own diffing renderer, over a `Host` | `packages/ui/src/Renderer.ts`: "the renderer only talks to a `Host` … `Host` is public so third parties can implement one" |
| React | Not used. `react` and `react-dom` 19.3.1 are devDependencies of `@effect/ui` only | `packages/ui/package.json` |
| Runtime dependencies | None. Peer: `effect` ^4.1.4 (`ui-kit` wants ^4.1.6) | `packages/*/package.json` |
| Packages | `@effect/ui`, `ui-kit`, `ui-devtools`, `ui-opentui`, `ui-native` | `packages/` |
| Distribution | Public preview, **not on npm**. Snapshot builds at pkg.pr.new, version `0.0.0` | README, "Snapshots" |
| Elements | `Html.component` gives `h.div`, `h.button`, all HTML and SVG tags. A component names its vocabulary and a host lists those it shows | `packages/ui/src/html/Html.ts`, `Host.elements` |
| Styling | None provided. `class` and inline `style` strings; state is exposed as `data-*` and `aria-*` attributes. No Tailwind, no required CSS | `packages/ui-kit/src/Switch.ts`, `internal/attributes.ts` |
| Events | Stored as data. The host finds the innermost handler and calls `dispatch` with a plain payload | `Renderer.Host.setEvents` |
| DOM access | Through `Mount` (a body given the element) and Commands through `Html.Host` (focus, measure, select) | `packages/ui/src/Mount.ts`, `Html.ts` |
| Portals | None. Popups use the browser's `popover` attribute and top layer | `packages/ui-kit/src/Positioning.ts`, `Menu.ts` |
| Effect runtime | One scoped fiber per mount. Side effects are Commands and Subscriptions, with services from Layers | `Renderer.mount` |

TypeScript needs `exactOptionalPropertyTypes`. Our root config doesn't set it, and parts of `packages/core` and `packages/style` don't compile under it.

### What the kit needs from a DOM

A static import walk finds **22 of 55 modules with no mount** anywhere beneath them: AlertDialog, Avatar, Button, Checkbox, CheckboxGroup, ContextMenu, DateField, DirectionProvider, Field, Fieldset, FileDrop, Form, Input, ListNavigation, Meter, Progress, Separator, Switch, TimeField, Toaster, Toggle, Typeahead. Some of these still draw a component that has mounts: AlertDialog draws Dialog and ContextMenu draws Menu.

The other 33 use mounts for popup positioning, focus trapping, dismissal on outside press, exit transitions, drags and scroll measurement. `packages/ui-kit/src/internal/dom.ts` shows the surface: `activeElement`, `getClientRects`, `getComputedStyle`, `matches`, `setPointerCapture`, `showPopover`, `document` listeners.

## Options

| | Effort | Fidelity | Performance | Maintenance |
| --- | --- | --- | --- | --- |
| (a) DOM shim | Months | High on paper, poor in practice | Worst: layout reads force Yoga passes | Endless; chases browsers |
| **(b) Host adapter** | **Days for the base, 3 to 5 weeks with popups** | **Full for mount-free components; popups as ported** | **Best: no React in the path** | **About 12 methods plus a mount table** |
| (c) Non-visual layer only | Days | Logic is full, no kit visuals | Same as (b) | Low |
| (d) Web engine surface | 2 to 4 weeks | Complete | One web process group per shell | Second renderer, second look |

Efforts are estimates.

### (a) DOM shim in the React reconciler

As first imagined (accept `div`, `button`, `className` in our reconciler) this doesn't help: Effect UI never calls React. What it would need is a `document` for `BrowserHost`, so that unmodified kit mounts run. Every item in `internal/dom.ts` above would have to behave like a browser, including selectors, capture and bubble phases, CSS custom properties and `transitionend`. happy-dom implements the API but has no layout, and layout is what those mounts read.

Worth keeping: the HTML vocabulary. Components should be written once with `h.div` and `h.button`.

### (b) Host adapter: recommended

`Renderer.Host<Node>` is create, set, insert, remove, parent, next, events and commit. `OpenTuiHost.ts` and `NativeHost.ts` are the precedents, and both are small next to what they adapt.

```
React tree (packages/core)
 └ Surface > View > <EffectView component={VolumeCard} layer={…}/>   one shell-view
      └ Effect UI renderer ─ Renderer.Host ─ ShellNode … Yoga ─ Cairo

React tree (packages/web)
 └ div[data-effect-ui] ─ Effect UI BrowserHost ─ DOM, styled by the same tw()
```

- React owns one container node and Effect UI owns its children. Neither diffs the other's nodes.
- Classes resolve through our `tw()`, `hover:`, `active:`, `focus:`, `disabled:`, `data-[x]:` and `aria-x:` included.
- On the web a style sheet is generated from the same `tw()`, one rule per class string, so no Tailwind build is needed.
- `Host.runsMounts` may be a function that stands in for each mount and sends the result its body would have sent. That is the route to popups: one native implementation per mount name (`TrackPosition`, `TrackPanel`, `TrackDialog`, `TrackMenu`, `TrackSelect`, …).

**Alternative vocabulary.** We could define `Shell.component` with `h.view` and `h.text`, as OpenTUI does. It would type-check better, but no kit component would work in it, so HTML comes first. Shell-only elements go through `h.el('shell-icon')`.

### (c) Effect UI's non-visual layer

Two separate things:

- **Services as Effect services: do it.** Every service already has `store.get` and `store.subscribe`. Twenty lines turn that into a `Stream`, and each service becomes a `Context.Service` (`spikes/effect-ui/src/services.ts`). Subscribing starts the sockets and the Stream's scope stops them.
- **Effect UI logic with React views: don't.** `Component.logic` separates logic from view, but the view still belongs to an Effect UI host. React developers wanting Effect state can use Effect's own reactivity modules.

### (d) Web engine

WebKitGTK 6 is installed on this machine. A layer-shell WebKit window would run all of Effect UI unmodified. The cost is a separate process group, probably 150 MB or more (not measured), GTK in the stack, and text that doesn't match Cairo's. It contradicts the point of the project. Keep it as an escape hatch for content that is truly web, not for UI.

## What works today

Evidence is in `artifacts/effect-ui/`: `wayland-crop.png` and `wayland-after-input.png` (an `<EffectView>` between React components in one surface on headless Hyprland, before and after real pointer clicks and keys), `native-initial.png`, `native-after-input.png` (Cairo, after synthetic input) and `web.png` (Chrome).

Covered by tests (13 pass):

- Kit Button, Switch and Progress draw; presses run Commands; disabled buttons ignore presses.
- Tab and Enter work. A controlled input edits, and gives way when the Model rejects text.
- Audio service state reaches the component, and unmounting from React unsubscribes.
- React props reach the component.
- The same component under react-dom (in happy-dom).

Probed, not in the tests. I extracted a documentation example from each kit module and mounted it natively; three modules had no component example, leaving 52:

- **48 draw their nodes.**
- **3 fail** (Calendar, RangeCalendar, DatePicker) because we have no `<table>`.
- **1 fails** (Toaster) for a missing service, which the extracted example didn't provide.

Drawing isn't working. Of the mount-using ones I pressed:

| Module | Result |
| --- | --- |
| Dialog, Popover | Example starts open; pressing closes it. Opening and placement not tested |
| Tabs | The new panel appears, the old one stays |
| Accordion, Collapsible, Menu, Select, NumberField | No visible response |

I did not diagnose each. Missing mounts are the likely cause (exit transitions never report finishing). Pointer events now carry coordinates and buttons; pressing these again gave the same results.

Measured on this machine, inside Bun: importing Effect UI adds **33 MB RSS** (42 to 75 MB) and about **450 ms** of startup from unbundled files. A service change reaches the scene in **0.6 ms** at the median and 3 to 7 ms at p95, before layout and paint.

Not verified: HiDPI, accessibility, DevTools, Effect UI's routing and queries on our host.

## Known gaps in the adapter

- Inline text flow is approximated by wrapping rows; mixed bold and plain text won't wrap like a paragraph.
- `svg`, `img`, `canvas`, `select`, `textarea`, `dialog` and `table` throw a clear error.
- Inputs have no selection, clipboard or IME.
- No drag or document-level listeners. Pointer enter and leave carry no coordinates.
- `group-*`, `sm:` and `not-*` variants and CSS custom properties are ignored.
- On the web, focus and hover come from the browser, so `focus:` rules can differ slightly.

## Changes needed elsewhere, in priority order

### Done

| | Where |
| --- | --- |
| The scene API: `ShellNode`, `walkNodes`, `computeSurfaceLayout`, `createShellContainer`, `InputDispatcher`, and `SceneView` to host foreign nodes | `@react-shell/core/scene` |
| Focusing a node | `node.focus()`, `node.blur()`, `handle.focus(node)` |
| Pointer events with coordinates and the button; right click; key up | `onPointerDown`, `onPointerUp`, `onContextMenu`, `onKeyUp` |
| `hover:`, `active:`, `focus:`, `disabled:`, `data-[x]:`, `aria-x:` | `tw(className, state)`; `variantRules` for style sheets. Scene nodes keep track of their own state, so they also work in `className` of any `<View>` |
| Services without React | `@react-shell/services/vanilla` |
| Compiling under `exactOptionalPropertyTypes` | all packages the spike uses |
| `<EffectView>` | [EffectView.native.tsx](../spikes/effect-ui/src/EffectView.native.tsx) |

### packages/core

1. **Anchored popups**: an xdg-popup or overlay surface placed against a node's rect, dismissed by an outside press. This unlocks Menu, Select, Combobox, Tooltip and Popover, and React components need it too. Of the pieces, `onPressOutside` exists, on surfaces with exclusive keyboard focus and on Hyprland only. What is missing is:
   - `get_popup` and an `xdg_positioner` in the C library, with the events `configure` and `popup_done`;
   - a scene node that becomes one, and stays inside its parent in the React tree;
   - a host element in the adapter for `popover`, and stand-ins for the kit's `TrackPosition`, `TrackPanel`, `TrackMenu`, `TrackSelect` and `TrackDialog` mounts.
2. **Export the input editor** as a pure function (text, caret, key) so React's `Input` and this host share one.
3. **Placeholder and input text is clipped at the left edge**: the "T" of "Type a note" loses its overhang in `native-initial.png`. `paintText` clips to the content box.

### packages/style

1. **`styleToCssText`**: a string form of `styleToCss`, for style sheets.
2. An SVG node, for `svg` written out in a view. `<img>` can now be mapped to the `image` node; the adapter doesn't do it yet.

### packages/services

1. **Publish an Effect entry** (`@react-shell/services/effect`) with one `Context.Service` per service and `changes(store)`. Keep `effect` an optional peer.

### Repository

1. Accept `effect`, `@effect/ui` and `@effect/ui-kit` in the root lockfile, pinned to a commit SHA, then move the spike to `packages/effect-ui`.
2. Until then, root `bun test` also runs `spikes/`, which needs `bun install` in `spikes/effect-ui` first.

## Plan

| Step | Work | Estimate |
| --- | --- | --- |
| 1 | ~~Scene API, focus, events, variants~~ done; move the spike to `packages/effect-ui` | 1 day |
| 2 | `@react-shell/services/effect` for every service | 2 days |
| 3 | Mount stand-ins for transitions and focus: Accordion, Collapsible, Tabs, Toast | 1 week |
| 4 | Anchored popups: Positioning, Menu, Select, Combobox, Tooltip, Popover | 2 weeks |
| 5 | Drags and scroll: Slider, ScrollArea, VirtualList | 1 week |

**Main risk: churn.** Effect UI is an unversioned preview due to move into the Effect monorepo. `Renderer.Host` is public but marked experimental, and mount names are internal to the kit, so steps 3 to 5 can break on any upgrade. Pin the commit, and run `probe/` before moving it.
