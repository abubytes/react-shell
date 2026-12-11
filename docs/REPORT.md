# react-shell: status report (2026-12-11)

Repo: https://github.com/abubytes/react-shell

One React/TSX codebase that renders a desktop shell natively on Wayland layer-shell surfaces and in a browser preview. Built overnight as an MVP; verified on a headless Hyprland.

![Launcher with real app icons on headless Hyprland](../artifacts/demo/launcher.png)

![Demo shell desktop](../artifacts/demo/desktop.png)

## Architecture

Bun, a custom `react-reconciler` host, Yoga layout, and a small C library (wayland-client, wlr-layer-shell, Cairo, Pango, xkbcommon) called through `bun:ffi`, with a `react-dom` adapter for the web preview.

- **Why:** the whole npm/React ecosystem stays usable, and a bar or small panel costs a few ms of CPU per frame and about 0.3% CPU at rest.
- **How it stays smooth:** animations run off Wayland frame callbacks and write straight to scene nodes without React re-renders; only the damaged part of a surface is redrawn.
- **Where it stops being enough:** full-screen animated surfaces on a CPU renderer. The staged roadmap to a GPU path is in [architecture.md](architecture.md); the evaluation of Skia, Vello, Taffy and other runtimes is in [research-renderer-runtime.md](research-renderer-runtime.md).

## What runs

- **Natively:** bar (workspaces, clock, media, volume, network), launcher with fuzzy search and real app icons, notification toasts, control center, volume popup, power menu, desktop backdrop. Click, hover, scroll, typing and workspace switching work.
- **Web preview:** `bun run demo:web` at `http://127.0.0.1:4747`, same component files with mock data.
- **Effect UI:** an `<EffectView>` component hosts real Effect UI kit components inside a React shell surface on Wayland, with working clicks and typing. Popup-based kit components (Menu, Select, Accordion and similar) do not work yet; see [research-effect-ui.md](research-effect-ui.md).
- **Tooling:** `react-shell` CLI (`dev`, `web`, `screenshot`, `notify`, `doctor`, `bench`), an end-to-end visual test harness, and hot reload that keeps surfaces alive (React state resets).
- **Tests:** 418 passing, typecheck clean, at the last full run.

Evidence is under `artifacts/`: `demo/` (native screenshots of every panel and `demo.mp4`), `web/`, `effect-ui/`, `core/`, `native/`, `e2e/`.

## Performance

Measured on a shared 16-vCPU VM with no GPU, at load 16-30. Hyprland itself used three to five cores rendering in software, so CPU per frame is the figure to trust; the fps says little about the shell.

| Animation | Shell CPU per frame | fps reached on this VM |
|---|---|---|
| Workspace pills | 3.3-4.0 ms | 31-48 |
| Bar hover | 3.8-4.2 ms | 19 |
| Toasts in and out | 4.7-5.4 ms | 32-39 |
| Launcher open/close | 17.7-20.0 ms | 9-10 |

- **At rest:** 0.34% CPU once settled (about 1.2% in the first 15 s), 89 MB RSS, about 127 MB after all the animations.
- **Startup to first bar frame:** median 602-658 ms.
- **Launcher:** 3.5 ms per frame with nothing else holding it up, but no clear gain under this compositor.
- **Not measured:** a real GPU, a 120 Hz output, a laptop.

Full tables and method: [perf.md](perf.md).

## Known gaps

- No clipboard, text selection or click-to-place caret in inputs.
- No anchored popup surfaces yet (needed by React components and Effect UI menus).
- Monitor hotplug and compositor-sent fractional scale are untested.
- `backdropBlur` is ignored by the native painter.
- Effect UI is an unversioned preview pinned to a commit; the spike lives in `spikes/effect-ui` and needs its own `bun install`.
- Capturing other programs' notifications is off unless `REACT_SHELL_DBUS_NOTIFICATIONS=1`.

## Next

1. Benchmark on real hardware with a GPU.
2. Fix the launcher animation under a real compositor, then decide on the GPU path (Skia or Vello with dmabuf).
3. Anchored popup surfaces.
4. Input gaps: clipboard, selection, caret placement.
5. Hotplug and fractional scale testing.
