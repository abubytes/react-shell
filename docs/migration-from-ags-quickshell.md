# Coming from AGS/Astal or Quickshell

Side-by-side translations of the patterns you already have. The [API guide](api-guide.md) covers the react-shell side in full.

Versions checked on 2026-12-10 against each project's own source: **AGS 3.1.2** (GTK 4, Gnim 1.9) and **Quickshell** development head after 0.3.2. Gnim 2.0 has since renamed `createBinding` to `bind` and `createComputed` to `computed`; AGS 3.1.2 still depends on 1.9, so the older names are used here. The AGS and Quickshell snippets were checked by reading, not run. react-shell snippets omit imports: primitives come from `@react-shell/core`, animation hooks from `@react-shell/animation`, data hooks from `@react-shell/services`.

## Vocabulary

| Idea | AGS / Astal | Quickshell | react-shell |
|---|---|---|---|
| Language | TSX on GJS, Gnim signals | QML | TSX on Bun, React 19 |
| Entry point | `app.start({ main() {} })` | `shell.qml` | `renderShell(<App />)` |
| Panel window | `<window>` (`Astal.Window`) | `PanelWindow` | `<Surface>` |
| Box | `<box>` | `Item`, `RowLayout`, `ColumnLayout` | `<View>` (flexbox, column by default) |
| Text | `<label>` | `Text` | `<Text>` |
| Click target | `<button onClicked>` | `MouseArea { onClicked }` | `<Pressable onPress>` |
| State | `createState` | `property` | `useState` |
| Derived state | `createComputed`, `accessor(fn)` | a binding expression | a plain expression |
| System data | `createBinding(object, "prop")` | a binding to a service property | a hook from `@react-shell/services` |
| Lists | `<For each>` | `Repeater`, `Variants` | `array.map()` with `key` |
| Conditionals | `<With>`, `visible` | `visible`, `Loader` | `condition && <X />`, `<Surface visible>` |
| Styling | GTK CSS or SCSS | properties on each item | `className` (a Tailwind subset) or `style` |
| Animation | CSS transitions, `<revealer>` | `Behavior`, `NumberAnimation`, `SpringAnimation` | `useSpringValue` with `useAnimatedStyle` |
| Reserve space | `exclusivity={Astal.Exclusivity.EXCLUSIVE}` | automatic, or `exclusiveZone` | `exclusiveZone={40}` |
| Layer | `layer={Astal.Layer.OVERLAY}` | `WlrLayershell.layer` | `layer="overlay"` |
| Run | `ags run app.tsx` | `qs` | `bun run app.tsx` |

## A bar window

**AGS**

```tsx
import app from "ags/gtk4/app"
import { Astal } from "ags/gtk4"
import { createPoll } from "ags/time"

app.start({
  css: `.bar { background: #09090b; color: #e2e8f0; padding: 0 12px; }`,
  main() {
    const { TOP, LEFT, RIGHT } = Astal.WindowAnchor
    const time = createPoll("", 1000, "date +%H:%M")
    return (
      <window visible anchor={TOP | LEFT | RIGHT} exclusivity={Astal.Exclusivity.EXCLUSIVE} application={app}>
        <centerbox class="bar" heightRequest={40}>
          <label $type="start" label="left" />
          <label $type="center" label={time} />
          <label $type="end" label="right" />
        </centerbox>
      </window>
    )
  },
})
```

**Quickshell**

```qml
import QtQuick
import Quickshell

PanelWindow {
  anchors { top: true; left: true; right: true }
  implicitHeight: 40
  color: "#09090b"

  SystemClock { id: clock; precision: SystemClock.Minutes }

  Text { anchors.left: parent.left; text: "left"; color: "#e2e8f0" }
  Text { anchors.centerIn: parent; text: Qt.formatTime(clock.date, "HH:mm"); color: "#e2e8f0" }
  Text { anchors.right: parent.right; text: "right"; color: "#e2e8f0" }
}
```

**react-shell**

```tsx
function Bar() {
  const { timeShort } = useClock(60_000);
  return (
    <Surface anchor={['top', 'left', 'right']} height={40} exclusiveZone={40}>
      <View className="flex-row items-center w-full h-full px-3 bg-zinc-950 text-slate-200">
        <View className="flex-1 items-start"><Text>left</Text></View>
        <Text>{timeShort}</Text>
        <View className="flex-1 items-end"><Text>right</Text></View>
      </View>
    </Surface>
  );
}

renderShell(<Shell><Bar /></Shell>);
```

- There is no `centerbox`. Two `flex-1` sides keep the middle truly centered.
- Space is never reserved automatically. Set `exclusiveZone` yourself.
- `useClock(60_000)` ticks on the minute, so the bar re-renders 60 times an hour rather than 3600.

## Hyprland workspaces

**AGS**

```tsx
import AstalHyprland from "gi://AstalHyprland"
import { For, createBinding } from "ags"

function Workspaces() {
  const hypr = AstalHyprland.get_default()
  const sorted = createBinding(hypr, "workspaces")((ws) =>
    ws.filter((w) => w.id > 0).sort((a, b) => a.id - b.id))
  const focused = createBinding(hypr, "focusedWorkspace")
  return (
    <box>
      <For each={sorted}>
        {(ws) => (
          <button class={focused((f) => (f?.id === ws.id ? "active" : ""))} onClicked={() => ws.focus()}>
            <label label={ws.name} />
          </button>
        )}
      </For>
    </box>
  )
}
```

**Quickshell**

```qml
import QtQuick
import Quickshell.Hyprland

Row {
  spacing: 4
  Repeater {
    model: Hyprland.workspaces
    Rectangle {
      required property HyprlandWorkspace modelData
      width: 24; height: 24; radius: 12
      color: modelData.focused ? "#6366f1" : "#27272a"
      Text { anchors.centerIn: parent; text: modelData.name; color: "white" }
      MouseArea { anchors.fill: parent; onClicked: modelData.activate() }
    }
  }
}
```

**react-shell**

```tsx
function Workspaces() {
  const { workspaces, switchWorkspace } = useHyprlandWorkspaces();
  return (
    <View className="flex-row gap-1">
      {workspaces.map(({ id, name, isActive }) => (
        <Pressable key={id} onPress={() => void switchWorkspace(id)}>
          <View className={`w-6 h-6 items-center justify-center rounded-full ${isActive ? 'bg-indigo-500' : 'bg-zinc-800'}`}>
            <Text className="text-xs text-white">{name}</Text>
          </View>
        </Pressable>
      ))}
    </View>
  );
}
```

- The list always includes workspaces 1 to 5, occupied or not. Filter on `isOccupied` to match the other two.
- `isActive` means *focused*, across all monitors. For the workspace visible on each monitor, read `activeWorkspaceId` from `useHyprlandMonitors()`.
- The pill switches color at once. [Sliding it](api-guide.md#sliding-selection-highlight) takes a few more lines.

## A popup

**AGS**

```tsx
<menubutton>
  <label label="Menu" />
  <popover>
    <label label="Hello" />
  </popover>
</menubutton>
```

**Quickshell**

```qml
PanelWindow {
  id: bar
  anchors { top: true; left: true; right: true }
  implicitHeight: 40

  MouseArea { anchors.fill: parent; onClicked: popup.visible = !popup.visible }

  PopupWindow {
    id: popup
    anchor.window: bar
    anchor.rect.x: 12
    anchor.rect.y: bar.height
    implicitWidth: 240
    implicitHeight: 120
    grabFocus: true
    Text { anchors.centerIn: parent; text: "Hello" }
  }
}
```

**react-shell**

```tsx
function BarWithMenu() {
  const [open, setOpen] = useState(false);
  const { mounted, progress } = usePresence(open);
  const style = useAnimatedStyle(
    () => ({
      opacity: interpolate(progress.value, [0, 1], [0, 1], 'clamp'),
      transform: { translateY: (1 - progress.value) * -8 },
    }),
    [progress],
  );
  return (
    <>
      <Surface anchor={['top', 'left', 'right']} height={40} exclusiveZone={40}>
        <Pressable onPress={() => setOpen((o) => !o)}><Text>Menu</Text></Pressable>
      </Surface>
      <Surface layer="overlay" anchor={['top', 'left']} margin={{ top: 8, left: 12 }} width={240} height={120} visible={mounted}>
        <View animatedStyle={style} className="w-full h-full">
          <View className="flex-1 items-center justify-center rounded-2xl bg-zinc-900"><Text>Hello</Text></View>
        </View>
      </Surface>
    </>
  );
}
```

This is the weakest translation. A popup here is a second layer surface placed by `margin`, not an `xdg_popup`:

- It is not anchored to the button. You supply the coordinates.
- Clicking elsewhere does not close it. Close it from the button, or on Escape through the surface's `onKeyDown`.

In exchange you get an exit animation, because `usePresence` keeps the content mounted until the spring settles.

## Variables and bindings become hooks

**AGS**

```tsx
import { createBinding, createComputed, createState } from "ags"
import AstalBattery from "gi://AstalBattery"

const [count, setCount] = createState(0)
const doubled = createComputed(() => count() * 2)
const percent = createBinding(AstalBattery.get_default(), "percentage")

<label label={doubled((d) => `${d}`)} />
<label label={percent((p) => `${Math.round(p * 100)}%`)} />
```

**Quickshell**

```qml
import QtQuick
import Quickshell.Services.UPower

Column {
  property int count: 0
  readonly property int doubled: count * 2
  Text { text: doubled }
  Text { text: `${Math.round(UPower.displayDevice.percentage * 100)}%` }
}
```

**react-shell**

```tsx
function Panel() {
  const [count, setCount] = useState(0);
  const doubled = count * 2;
  const battery = useBattery();
  return (
    <View>
      <Text>{doubled}</Text>
      {battery && <Text>{`${battery.percentage}%`}</Text>}
    </View>
  );
}
```

The important difference: in AGS a component function runs **once** and signals patch widgets; in QML a binding re-evaluates one expression. In React **the whole function runs again** on every change.

- Read values directly. There is no `.get()`, no accessor call and no `bind()`.
- Derived values are ordinary expressions. Reach for `useMemo` only if they are expensive.
- Hooks go at the top of a component, never in a condition or a loop.
- Subscribe low in the tree. Put `useClock()` in `<Clock />`, not in `<Bar />`, or the whole bar re-renders each tick.
- State changing 60 times a second must not be React state. Use an animated value.

Polling a command has no built-in hook. Write one:

```tsx
function usePoll(command: string[], intervalMs: number): string {
  const [output, setOutput] = useState('');
  const key = command.join('\0');
  useEffect(() => {
    let live = true;
    const run = async () => {
      const text = await new Response(Bun.spawn(key.split('\0')).stdout).text();
      if (live) setOutput(text.trim());
    };
    void run();
    const timer = setInterval(run, intervalMs);
    return () => { live = false; clearInterval(timer); };
  }, [key, intervalMs]);
  return output;
}
```

It uses `Bun`, so it will not run in the web preview.

## A spring animation

**AGS.** GTK CSS gives transitions with easing curves, not springs. For a spring, drop to libadwaita:

```tsx
import Adw from "gi://Adw"

function Pill() {
  const start = (self: Gtk.Widget) => {
    const target = Adw.CallbackAnimationTarget.new((v) => (self.marginStart = Math.max(0, Math.round(v))))
    // damping ratio, mass, stiffness
    const params = Adw.SpringParams.new(0.7, 1, 380)
    new Adw.SpringAnimation({ widget: self, valueFrom: 0, valueTo: 120, springParams: params, target }).play()
  }
  return <box class="pill" $={(self) => self.connect("map", () => start(self))} />
}
```

**Quickshell**

```qml
Rectangle {
  id: pill
  property bool open: false
  x: open ? 120 : 0
  Behavior on x { SpringAnimation { spring: 4; damping: 0.4 } }
}
```

**react-shell**

```tsx
function Pill({ open }: { open: boolean }) {
  const x = useSpringValue(open ? 120 : 0, { stiffness: 380, damping: 28 });
  const style = useAnimatedStyle(() => ({ transform: { translateX: x.value } }), [x]);
  return (
    <View animatedStyle={style}>
      <View className="w-6 h-6 rounded-full bg-indigo-500" />
    </View>
  );
}
```

`useSpringValue(target)` is the closest thing to `Behavior`: change the target and it springs there, keeping its velocity if interrupted. The numbers do not carry over. Qt's `spring` (0 to 5) and `damping` (0 to 1) are its own units; `stiffness` and `damping` here are the physical constants used by most web spring libraries. Start from the defaults, 320 and 28.

| Feel | stiffness | damping |
|---|---|---|
| Snappy, no visible overshoot | 420 | 36 |
| Default | 320 | 28 |
| Bouncy | 300 | 16 |
| Soft | 160 | 24 |

## A notification daemon

**AGS**

```tsx
import AstalNotifd from "gi://AstalNotifd"
import { For, createState, onCleanup } from "ags"

function Toasts() {
  const notifd = AstalNotifd.get_default()
  const [items, setItems] = createState(new Array<AstalNotifd.Notification>())

  const added = notifd.connect("notified", (_, id) => {
    const n = notifd.get_notification(id)
    setItems((ns) => [n, ...ns.filter((x) => x.id !== id)])
  })
  const gone = notifd.connect("resolved", (_, id) => setItems((ns) => ns.filter((n) => n.id !== id)))
  onCleanup(() => { notifd.disconnect(added); notifd.disconnect(gone) })

  return (
    <box>
      <For each={items}>
        {(n) => <button onClicked={() => n.dismiss()}><label label={n.summary} /></button>}
      </For>
    </box>
  )
}
```

**Quickshell**

```qml
import QtQuick
import Quickshell.Services.Notifications

Column {
  NotificationServer {
    id: server
    onNotification: (n) => { n.tracked = true }
  }
  Repeater {
    model: server.trackedNotifications
    Text {
      required property Notification modelData
      text: modelData.summary
      MouseArea { anchors.fill: parent; onClicked: modelData.dismiss() }
    }
  }
}
```

**react-shell**

```tsx
function Toasts() {
  const { notifications, dismiss } = useNotifications();
  return (
    <Surface layer="overlay" anchor={['top', 'right']} width={360} visible={notifications.length > 0}>
      <View className="gap-2">
        {notifications.map((n) => (
          <Pressable key={n.id} onPress={() => dismiss(n.id)}><Text>{n.summary}</Text></Pressable>
        ))}
      </View>
    </Surface>
  );
}

await getDefaultNotificationService().startControlSocket();
```

**These are not equivalent yet.** AGS and Quickshell own `org.freedesktop.Notifications`, so `notify-send` reaches them. react-shell does not:

- Notifications arrive through `push()` or a JSON control socket.
- `startDbusMonitor()` eavesdrops on D-Bus to also show what apps send to your daemon, without their actions. It is off unless you call it (the demo shell: `REACT_SHELL_DBUS_NOTIFICATIONS=1`).

Until the bus name is owned natively (planned), **keep mako, dunst or your existing daemon running**.

Expiry is simpler here: items leave on their own after `timeoutMs` (5 seconds by default, never for `critical`). Quickshell leaves that timer to you.

## What you lose, what you gain

### You lose

| | Coming from AGS/Astal | Coming from Quickshell |
|---|---|---|
| Notification daemon | AstalNotifd | NotificationServer |
| System tray | AstalTray | SystemTray |
| Bluetooth, power profiles | AstalBluetooth, AstalPowerProfiles | Bluetooth, UPower power profiles |
| Lock screen and login | AstalAuth (PAM), AstalGreet | PAM, WlSessionLock, greetd |
| Choosing a Wi-Fi network | AstalNetwork | Networking |
| Per-app volume, choosing a sink | AstalWp | PipeWire nodes |
| Anchored popups | `<popover>` | PopupWindow, HyprlandFocusGrab |
| Compositors besides Hyprland | River, workspace protocol | i3/Sway, generic window management |
| Images and icon themes | `<image>`, GTK icon theme | `Image`, `IconImage` |
| Ready-made widgets | calendar, slider, menus, text entry with input methods | Qt Quick Controls |
| Screen readers | GTK exposes widgets to them | Qt can expose controls |
| GPU rendering | GTK's GPU renderer | Qt's scene graph |
| Arbitrary drawing | Cairo, GSK | Canvas, shaders |
| Maturity | years of users | years of users |

react-shell paints on the CPU with Cairo and Pango. That suits bars and popups; large full-screen animation and blur are where a GPU renderer wins. Nothing here compares speed or memory: no head-to-head benchmark has been run.

### You gain

| | What it means |
|---|---|
| Real React | Hooks, context, keys, error boundaries, Suspense. Not a lookalike. Component libraries built for the DOM still will not work |
| One language | TypeScript for layout, logic and types, with normal editor support |
| npm and Bun | Any library that does not need a DOM. Coming from AGS: `fetch`, `node:fs` and the rest just work |
| Flexbox | Coming from AGS: real flex layout instead of `hexpand`, `halign` and boxes |
| Web preview | The same components run in a browser with mock data, for design work without reloading your desktop |
| Headless tests | Render a bar to a string and assert on it in milliseconds, in CI, with no compositor |
| Mock services | Every hook has simulated data. `REACT_SHELL_MODE=mock` gives you a battery on a desktop |
| Springs that keep velocity | Interrupted springs carry on smoothly, without CSS or QML transitions |

### Who should switch

- **Switch now** if you know React, run Hyprland, and want a bar, launcher and toasts you fully control.
- **Wait** if you need a tray, a lock screen, a real notification daemon, or Sway, River or Niri.
- **Stay on Quickshell** if GPU effects, shaders or breadth of services matter most. It is the more capable tool today.
- **Stay on AGS** if you rely on GTK widgets, input methods or accessibility.

## Sources

- AGS: [quick start](https://aylur.github.io/ags/guide/quick-start.html), [first widgets](https://aylur.github.io/ags/guide/first-widgets.html), [migration guide](https://aylur.github.io/ags/guide/migration-guide.html), [examples](https://github.com/Aylur/ags/tree/main/examples/gtk4), [Gnim changelog](https://github.com/Aylur/gnim/blob/main/CHANGELOG.md), [Astal libraries](https://github.com/Aylur/astal/tree/main/lib)
- Quickshell: [type reference](https://quickshell.org/docs/types/), [PanelWindow](https://quickshell.org/docs/v0.3.2/types/Quickshell/PanelWindow), [source](https://github.com/quickshell-mirror/quickshell)
- Qt: [SpringAnimation](https://doc.qt.io/qt-6/qml-qtquick-springanimation.html), [Behavior](https://doc.qt.io/qt-6/qml-qtquick-behavior.html)
