# react-shell: rules for every agent working in this repo

Goal: a Quickshell-class Linux desktop shell framework in React/TSX. One codebase renders
natively to Wayland wlr-layer-shell surfaces (custom react-reconciler -> Yoga layout ->
Cairo/Pango painter in a small C lib via bun:ffi) AND to the web (react-dom) for preview.
Runtime: Bun 1.4. React 19.3, react-reconciler 0.34, yoga-layout 3.2.

## Packages
- packages/style      tw()/ShellStyle/colors (done, tested)
- packages/layout     Yoga binding + hit-test (done, tested)
- packages/services   hooks: Hyprland IPC, audio, MPRIS, battery, network, clock, apps, notifications (done, tested)
- packages/web        react-dom primitives + DesktopStudio (done, tested)
- packages/perf       fps/CPU/RSS metrics + bench (done, tested)
- packages/animation  spring/timing values, useAnimatedStyle, frame clock
- packages/native     C lib (csrc/, built by build.ts into build/libreact_shell_native.so) + bun:ffi bindings in src/
- packages/core       reconciler, scene nodes, painter, input, Wayland runtime, primitives (Shell, Surface, View, Text, Pressable, Input, Icon), renderShell
- apps/demo-shell     demo bar, launcher, notifications, control center, OSD, power menu
- docs/, examples/, scripts/, tests/

## Hard rules
1. Stay inside the files/directories your task assigns you. Other agents are editing the
   rest of the repo RIGHT NOW in this same checkout. If another package has a bug or lacks
   an API you need, do not edit it: work around it and list it under "Requests for other
   lanes" in your final report.
2. Do NOT run `git add`, `git commit`, `git stash`, `git checkout`, `git reset` or any other
   git write command. The orchestrator commits. Read-only git is fine.
3. Do not run `bun install` at the repo root unless your task says so (lockfile races). If you need a new
   dependency, say so in your report.
4. Never touch a real display. The only compositor you may use is the headless Hyprland:
   `source scripts/hypr-env.sh` (sets WAYLAND_DISPLAY/HYPRLAND_INSTANCE_SIGNATURE), output
   HEADLESS-1. Capture with `scripts/capture.sh screenshot <out.png>` or
   `scripts/capture.sh video <out.mp4> <seconds>`. Do not restart the headless-hyprland
   systemd unit; other agents share it. Kill any process you start on it when done.
   Other agents may have surfaces up at the same time, so a full-output screenshot can
   contain their windows.
5. Save evidence under artifacts/<your-lane>/ (png/mp4). Look at your screenshots (Read the
   png) before claiming something renders.
6. Verify with `bun test <your paths>` and `bunx tsc --noEmit -p .` filtered to your files.
   Report results honestly: failing tests and things you did not verify must be stated.
7. Do not spawn sub-agents. No push, no network publishing.
8. Final report: what you built, files, how verified (commands + evidence paths), known
   gaps, requests for other lanes. Keep it under 40 lines.
