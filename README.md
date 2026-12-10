# react-shell

Build Linux desktop shells (bars, launchers, notifications, control centers) in React.

The same TSX renders natively to Wayland `wlr-layer-shell` surfaces, and to the DOM for a live preview in a browser. The idea of one codebase for native and web is inspired by [One](https://onestack.dev/); the kind of thing you build with it, by [Quickshell](https://quickshell.org/) and [AGS](https://aylur.github.io/ags/).

![The demo bar on Hyprland](artifacts/demo/bar.png)

| Launcher | Notifications |
|---|---|
| ![Launcher](artifacts/demo/launcher.png) | ![Notifications](artifacts/demo/notifications.png) |
| **Control center** | **Web preview, same code** |
| ![Control center](artifacts/demo/control-center.png) | ![Web preview](artifacts/demo/web-preview.png) |

The native screenshots are of the [demo shell](apps/demo-shell) on a headless Hyprland. There is also a [video](artifacts/demo/demo.mp4).

## A bar

```tsx
import { Pressable, renderShell, Surface, Text, View } from '@react-shell/core';
import { useClock, useHyprlandWorkspaces } from '@react-shell/services';

function Bar() {
  const { workspaces, switchWorkspace } = useHyprlandWorkspaces();
  const { timeShort } = useClock(60_000);
  return (
    <Surface anchor={['top', 'left', 'right']} height={40} exclusiveZone={40}>
      <View className="flex-row items-center justify-between w-full h-full px-3 bg-zinc-950/90">
        <View className="flex-row gap-1">
          {workspaces.map(({ id, name, isActive }) => (
            <Pressable key={id} className={`px-3 py-1 rounded-full ${isActive ? 'bg-indigo-500' : ''}`} hoverClassName="bg-white/10" onPress={() => switchWorkspace(id)}>
              <Text className="text-xs font-semibold text-white">{name}</Text>
            </Pressable>
          ))}
        </View>
        <Text className="text-sm font-bold text-white">{timeShort}</Text>
      </View>
    </Surface>
  );
}

renderShell(<Bar />);
```

That is all of [examples/readme-bar.tsx](examples/readme-bar.tsx). React handles state, Yoga does flexbox, Cairo and Pango paint, and animations run without re-rendering. You write Tailwind classes, but there is no CSS engine or browser.

## Quick start

You need [Bun](https://bun.sh) 1.4 and Hyprland, plus a C compiler and some development packages. On Ubuntu or Debian:

```sh
sudo apt install build-essential pkg-config libwayland-dev libwayland-bin wayland-protocols \
  libcairo2-dev libpango1.0-dev libxkbcommon-dev
```

For SVG icons and JPEG pictures, also `librsvg2-2` and `libgdk-pixbuf-2.0-0`, which most desktops have.

```sh
bun install
bun run build:native
bun run demo                      # the demo shell, on your Wayland session
bun examples/readme-bar.tsx       # the bar above
bun run demo:web                  # no Wayland needed: http://localhost:4747
bun packages/cli/src/main.ts doctor   # check what is missing
```

In the demo, click the sparkle for the launcher, the bell for a notification, the gear for the control center. The power menu only pretends.

The demo doesn't show other programs' notifications, which are private, unless you ask: `REACT_SHELL_DBUS_NOTIFICATIONS=1 bun run demo`.

### Without a display

Development happens on a headless Hyprland, run by a systemd user unit (not in this repository; it runs [headless-hyprland-start.sh](scripts/headless-hyprland-start.sh) and [-post.sh](scripts/headless-hyprland-post.sh)):

```sh
systemctl --user start headless-hyprland
source scripts/hypr-env.sh        # point this terminal at it
bun run demo &
scripts/capture.sh screenshot out.png
scripts/capture.sh video out.mp4 10
```

### Tests

```sh
bun test                          # with hypr-env.sh sourced, also on the real compositor
bun run typecheck
```

## Packages

| | |
|---|---|
| [core](packages/core) | Reconciler, layout and painting, input, the Wayland runtime, and the components: `Surface` `View` `Text` `Pressable` `Input` `ScrollView` `Icon` `Image` |
| [services](packages/services) | Hooks for Hyprland, audio, media, battery, network, clock, apps, icon themes and notifications. `services/vanilla` has them without React |
| [animation](packages/animation) | Springs and timing, in the style of Reanimated |
| [style](packages/style) | Tailwind classes to style objects |
| [layout](packages/layout) | Yoga |
| [native](packages/native) | C library: Wayland, Cairo, Pango |
| [web](packages/web) | The components on `react-dom` |
| [cli](packages/cli) | `dev`, `web`, `screenshot`, `notify`, `doctor` |
| [perf](packages/perf) | Benchmarks |
| [apps/demo-shell](apps/demo-shell), [examples](examples) | What to copy from |

## Performance

On a busy VM with no GPU. Details and method: [docs/perf.md](docs/perf.md).

| | |
|---|---|
| CPU per frame: bar animation / toast / launcher opening over a dimmed screen | 3–4 / 5 / 3.5 ms |
| Demo shell at rest, with clocks showing seconds | under 0.5% of a core, 89 MB RSS (48 MB PSS) |
| Start to first frame | 0.6 s at load 20; 0.32 s at best |

The launcher's number is without a compositor, which here is too slow to show more than a few frames of it. The frame rates measured with one (9–48 fps) are those of the software-rendered compositor. On real hardware none has been measured yet.

## Documentation

- [API guide](docs/api-guide.md)
- [Coming from AGS or Quickshell](docs/migration-from-ags-quickshell.md)
- [Architecture](docs/architecture.md): how it works, why, and where it goes next
- [Effect UI research](docs/research-effect-ui.md)

## Status

An early prototype. The demo shell works, on the one compositor it has been tried on: Hyprland 0.56, headless, with a single 1080p output. Nobody has used it as a daily shell.

**Known gaps**

- **Pictures only from files**: album art on the web isn't downloaded.
- **No background blur** of its own. Hyprland's `blur` layer rule works, and is what you see behind the launcher.
- **No clipboard, text selection or input methods** in text fields, so no CJK input.
- **Painting is on the CPU.** Fine for bars, panels and dimming the screen behind one; a full-screen surface with detail that moves should manage 60 Hz at 1080p, but not 120 Hz or 4K (estimated).
- **Monitor hotplug is untested** on a real compositor.
- **Not a notification daemon.** It can show what others send to yours, without their action buttons.
- **Hyprland only** for workspaces and windows. No tray, Bluetooth, Wi-Fi control or lock screen.
- **Hot reload** restarts the shell and loses state.
- **No accessibility** natively.
- **npm packages** work if they don't touch the DOM: state, data and headless logic, but not Radix or MUI.
- Without audio output, the volume widget shows a simulated one.

**Roadmap**

1. Measure on real hardware.
2. Popups, clipboard, tray.
3. A native paint thread, then GPU painting, if the measurements call for it. [Details](docs/architecture.md#11-roadmap).

**Effect UI** is a [spike](spikes/effect-ui), not a package: an `<EffectView>` shows its components among React's, on Wayland and on the web. Tried with its Button, Switch, Progress and a text field. About 33 of its 55 kit modules, among them all the popups, need real DOM elements and would have to be replaced.
