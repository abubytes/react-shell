# API guide

How to build a desktop shell with react-shell: bars, launchers, toasts and panels, written in React.

**Contents:** [Quick start](#quick-start) · [Mental model](#mental-model) · [Primitives](#primitives) · [Styling](#styling) · [Animation](#animation) · [Services](#services) · [Input and focus](#input-and-keyboard-focus) · [Multi-monitor](#multi-monitor) · [Hot reload and preview](#hot-reload-and-web-preview) · [Testing](#testing) · [Performance](#performance-rules) · [Status](#status)

Code samples leave out imports for things named in the [import map](#import-map). Anything marked **in progress** is in the source, but not complete or not yet proven end to end when this was written; **planned** means there is no code yet. [Status](#status) collects both.

## Quick start

You need Bun 1.4, a Wayland compositor with `wlr-layer-shell` (Hyprland is the one supported by the hooks), and the Cairo, Pango and Wayland development libraries.

```sh
bun install
bun run build:native
bun run examples/minimal-bar/src/bar.tsx
```

The smallest useful shell is one file:

```tsx
import { renderShell, Shell, Surface, Text, View } from '@react-shell/core';
import { useClock } from '@react-shell/services';

function Clock() {
  const { timeShort } = useClock(60_000);
  return <Text className="text-sm font-bold text-white">{timeShort}</Text>;
}

function App() {
  return (
    <Shell>
      <Surface namespace="my-bar" anchor={['top', 'left', 'right']} height={40} exclusiveZone={40}>
        <View className="flex-row items-center justify-center w-full h-full bg-zinc-950/90">
          <Clock />
        </View>
      </Surface>
    </Shell>
  );
}

renderShell(<App />);
```

Larger examples: [minimal-bar](../examples/minimal-bar), [minimal-launcher](../examples/minimal-launcher), [notification-toast](../examples/notification-toast). Coming from another framework? See [migration-from-ags-quickshell.md](migration-from-ags-quickshell.md).

### Import map

| Package | Exports you will use |
|---|---|
| `@react-shell/core` | `renderShell` · `Shell` `Surface` `View` `Text` `Pressable` `Input` `ScrollView` `Icon` · `PlatformProvider` |
| `@react-shell/services` | `useHyprlandWorkspaces` `useAudio` `useClock` and the other [hooks](#services) · `ShellServicesProvider` `filterApps` |
| `@react-shell/animation` | `useSpringValue` `useTimingValue` `useAnimatedValue` `useAnimatedStyle` `usePresence` · `withSpring` and friends · `interpolate` `Easing` |
| `@react-shell/style` | `tw` `mergeStyles` `parseColor` · type `ShellStyle` |
| `@react-shell/web` | DOM versions of the primitives, and `DesktopStudio` |

## Mental model

1. **One React root.** `renderShell` is called once. Everything below it is ordinary React: hooks, context, keys, error boundaries.
2. **Each `<Surface>` is a window.** It becomes one `wlr-layer-shell` surface. Surfaces do not nest visually; render them side by side under `<Shell>` and they share state through React.
3. **Everything inside a surface is flexbox.** Yoga lays it out and Cairo paints it. There is no DOM and no CSS engine: `<div>` throws.
4. **Two kinds of change.** React handles *discrete* changes: a click, a new workspace, a volume step. Animated values handle *continuous* ones, writing straight to the painted node without React.
5. **The same components run on the web.** The primitives look up their implementation, so `PlatformProvider` can swap in DOM versions.

```
 state / service hook ─► React render ─► scene nodes ─► Yoga layout ─► Cairo paint ─► Wayland
                                             ▲
 animated value ─────────────────────────────┘   per frame, no React
```

## Primitives

Units are logical pixels. Wherever `style` appears below, it takes a `ShellStyle` or an array of them (falsy entries are skipped), and it beats `className`.

### Shell

The root wrapper. Only prop: `children`.

### Surface

| Prop | Type | Default | |
|---|---|---|---|
| `anchor` | `('top' \| 'bottom' \| 'left' \| 'right')[]`, or `{ top?: boolean, … }` | none | Screen edges to attach to. None centers the surface |
| `width`, `height` | `number \| '100%'` | | Omitted: stretches between two opposite anchors, otherwise fits its content |
| `layer` | `'background' \| 'bottom' \| 'top' \| 'overlay'` | `'top'` | Stacking relative to windows |
| `exclusiveZone` | `number` | | Pixels to reserve, so windows do not go underneath |
| `margin` | `number \| { top?, right?, bottom?, left? }` | | Only affects anchored edges |
| `keyboardInteractivity` | `'none' \| 'on_demand' \| 'exclusive'` | `'none'` | See [focus](#input-and-keyboard-focus) |
| `visible` | `boolean` | `true` | Hides the surface but keeps its React state |
| `namespace` | `string` | | Layer-shell namespace, for Hyprland `layerrule`s |
| `output` | `string \| number` | compositor's choice | Native only. See [multi-monitor](#multi-monitor) |
| `onKeyDown` | `(event: KeyEvent) => void` | | Keys nothing inside handled |
| `onPressOutside` | `() => void` | | A press elsewhere on the screen. Hyprland tells the surface with `exclusive` focus, and only that one, so a full-screen surface behind it never sees them. Use both |
| `id`, `className`, `style`, `children` | | | |

```tsx
function Panels() {
  return (
    <>
      {/* bar */}
      <Surface anchor={['top', 'left', 'right']} height={40} exclusiveZone={40} />
      {/* side panel */}
      <Surface anchor={['top', 'right', 'bottom']} width={360} margin={8} />
      {/* centered dialog */}
      <Surface layer="overlay" width={480} height={320} keyboardInteractivity="exclusive" />
      {/* wallpaper */}
      <Surface layer="background" anchor={['top', 'right', 'bottom', 'left']} exclusiveZone={-1} />
    </>
  );
}
```

- Shadows are cut off at the surface edge. Make the surface larger than its content, and do not count the gutter in `exclusiveZone`.
- Empty parts are click-through: natively, only painted boxes and nodes with pointer handlers take input, so a large transparent surface does not block the windows under it.
- A surface that is one color all over, like a scrim, costs next to nothing to fade at any size. Put the panel in front of it on a surface of its own, as the demo's [Overlay](../apps/demo-shell/src/components/Overlay.tsx) does.
- Put layout classes such as `flex-row` on a `<View>` inside, not on the `<Surface>`. The web version wraps children in an extra element.
- Treat `layer`, `anchor`, `namespace` and `output` as fixed for the life of a surface.

### View

A flex container, **column** by default.

| Prop | Type | |
|---|---|---|
| `className`, `style` | | |
| `animatedStyle` | handle from `useAnimatedStyle` | See [animation](#animation) |
| `onClick` | `(event: PointerEvent) => void` | Left click: pressed and released here. Bubbles |
| `onHoverChange` | `(hovered: boolean) => void` | |
| `onScroll` | `(event: ScrollEvent) => void` | Positive `deltaY` is down. Bubbles |
| `onKeyDown` | `(event: KeyEvent) => void` | |
| `onHoverIn`, `onHoverOut` | `() => void` | |
| `onPressIn`, `onPressOut` | `(event: PointerEvent) => void` | Left button |
| `onPointerMove` | `(event: PointerEvent) => void` | Keeps firing during a drag that started here |
| `onWheel` | `(event: ScrollEvent) => void` | Alias of `onScroll` |

### Text

The only place to put a string. Color and font inherit from ancestors within the surface.

| Prop | Type | |
|---|---|---|
| `className`, `style`, `animatedStyle` | | |
| `numberOfLines` | `number` | Limit, then an ellipsis. 0 or omitted is unlimited |
| `ellipsize` | `boolean` | Defaults to on when `numberOfLines` is set |

Nested `<Text>` joins into one string and takes the outer style: there are no styled spans. For two colors on a line, use two `<Text>`s in a row.

### Pressable

Everything on `View`, plus:

| Prop | Type | |
|---|---|---|
| `onPress` | `() => void` | Left click |
| `hoverClassName`, `pressedClassName` | `string` | Added while hovered or pressed |
| `disabled` | `boolean` | |

```tsx
<Pressable className="px-3 py-1 rounded-lg" hoverClassName="bg-white/10" pressedClassName="bg-white/20" onPress={() => {}}>
  <Text>Open</Text>
</Pressable>;
```

On the web it is a `<button>`, so do not nest them.

### Input

A controlled, single-line text field.

| Prop | Type | |
|---|---|---|
| `value`, `onChangeText` | `string`, `(text: string) => void` | Required |
| `onSubmit` | `() => void` | Enter |
| `onKeyDown` | `(event: KeyEvent) => void` | Runs first. `preventDefault()` skips the built-in editing and `onSubmit` |
| `placeholder`, `autoFocus`, `className`, `style` | | |

Arrows, Home, End, Backspace and Delete work, as do Ctrl+A/E (start, end), Ctrl+U (clear to start), Ctrl+W and Ctrl+Backspace (delete word). There is no selection, clipboard or input method (IME) support.

### ScrollView

`className`, `style`, `horizontal`, `onScroll`, `children`. Give it a bounded size. The wheel scrolls the innermost one that can still move; call `event.preventDefault()` in `onScroll` to stop it. On the web it scrolls like any element.

### Icon

| Prop | Type | Default |
|---|---|---|
| `name` | `string` | |
| `size` | `number` | 20 |
| `color` | `string` | the inherited text color |
| `className`, `style` | | |

Built in on **both** renderers: `alert` `battery` `battery-charging` `bell` `browser` `check` `clock` `close` `code` `cpu` `folder` `memory` `music` `pause` `play` `search` `settings` `skip-next` `power` `skip-prev` `sparkles` `terminal` `volume` `volume-mute` `wifi`.

The native renderer has more, listed in [icons.ts](../packages/core/src/icons.ts). On the web those show as their first letter.

These are the shell's own glyphs. For an app's icon, see [Image](#image).

### Image

| Prop | Type | Default |
|---|---|---|
| `src` | `string \| null` | |
| `width`, `height` | `number` | With one of them, the other follows. With neither, the natural size |
| `fit` | `'contain' \| 'cover' \| 'fill'` | `contain` |
| `fallback` | `ReactNode` | Shown if there is no such picture |
| `className`, `style`, `animatedStyle` | | Rounded corners clip the picture |

`src` is an absolute path, or a `file:` or `data:` URL. Nothing is downloaded: `https:` URLs show the fallback. PNG always works; SVG, JPEG and others need librsvg and gdk-pixbuf installed, but not to build. Pictures are decoded once and kept, and reloaded when the file changes.

```tsx
function AppIcon({ app }: { app: AppEntry }) {
  const file = useIcon(app.icon, 64); // from the user's icon theme
  return <Image src={file} width={36} height={36} fallback={<Icon name="terminal" />} />;
}
```

On the web, paths are those of the machine that runs the shell, so they show the fallback.

## Styling

### className and tw()

`className` takes a Tailwind subset. `tw()` parses the same classes to a `ShellStyle` object, for constants and for the `style` prop. Results are cached and frozen.

```tsx
const card = tw('p-3 gap-2 rounded-2xl border border-white/10 bg-zinc-900/95');

function Card({ urgent, children }: { urgent?: boolean; children: ReactNode }) {
  return <View style={[card, urgent && { borderColor: 'rose-500' }]}>{children}</View>;
}
```

Merging rules, which differ from CSS:

- **The last class wins.** `p-2 p-4` is `p-4`.
- A later layer's shorthand clears earlier sides: `style={{ padding: 0 }}` overrides `px-4`.
- `transform` merges by field, so a class can set the scale and `style` the translation.
- **Unknown classes are ignored silently.** If a style does nothing, check the list below.

### Supported classes

| Group | Classes |
|---|---|
| Flex | `flex` (a row, as in Tailwind) `flex-row` `flex-col` `-reverse` · `flex-wrap` `flex-nowrap` · `flex-1` `flex-auto` `flex-none` `grow` `shrink` `basis-*` · `items-*` `justify-*` `self-*` · `gap-*` `gap-x-*` `gap-y-*` |
| Size | `w-*` `h-*` `size-*` `min-w-*` `min-h-*` `max-w-*` `max-h-*` · numbers (1 = 4px), `full`, `auto`, `1/2`, `[13px]`, `[50%]` · `max-w-xs` to `max-w-7xl` · `aspect-square` `aspect-video` `aspect-[4/3]` |
| Spacing | `p-*` `px-*` `pt-*` … · `m-*` `mx-*` `mt-*` …, negatives like `-mt-2` |
| Position | `relative` `absolute` `top-*` `right-*` `bottom-*` `left-*` `inset-*` `z-*` · `hidden` · `overflow-hidden` `overflow-scroll` |
| Color | `bg-*` `text-*` `border-*`, with opacity: `zinc-900/80` |
| Border | `border` `border-2` `border-t` `border-x-2` … · `rounded` `rounded-sm` to `rounded-3xl` `rounded-full` `rounded-t-xl` `rounded-[10px]` |
| Gradient | `bg-gradient-to-{t,tr,r,br,b,bl,l,tl}` (or `bg-linear-to-*`) with `from-*` `via-*` `to-*` |
| Effects | `opacity-*` · `shadow-sm` to `shadow-2xl`, `shadow-{color}` · `backdrop-blur-*` (web only) |
| Transform | `scale-*` `scale-x-*` `translate-x-*` `translate-y-*` `rotate-*`, and negatives |
| Text | `text-xs` to `text-6xl`, `text-[13px]`, `text-sm/6` · `font-thin` to `font-black`, `font-sans` `font-mono` `font-[Inter]` · `leading-*` `tracking-*` · `text-left` `text-center` `text-right` · `truncate` `line-clamp-*` |
| Cursor | `cursor-default` `cursor-pointer` `cursor-text` |

**Colors:** the Tailwind v3 palette, `white`, `black`, `transparent`, `catppuccin-mauve` and the rest of Catppuccin Mocha, and arbitrary `[#1e1e2e]` or `[rgb(30,30,46)]`.

**Not supported:**

| Instead of | Use |
|---|---|
| `hover:` `active:` and all other variants | `hoverClassName`, `pressedClassName` |
| `transition-*` `animate-*` | [animated values](#animation) |
| `grid`, `space-x-*` | nested flex, `gap-*` |
| `border-t-red-500` | one border color for the whole box |
| `translate-x-1/2` | a pixel value |
| `w-screen` `h-screen` | `w-full` `h-full`, or an anchored surface |
| `uppercase` `italic` `underline` `tabular-nums` | transform the string; the others have no equivalent |
| `ring-*` `outline-*` `blur-*` | `border-*` |

### Variants

```tsx
<View className="bg-zinc-800 hover:bg-zinc-700 active:bg-indigo-500 data-[open=true]:rounded-b-none" data-open={open} />
```

`hover:` `active:` `focus:` `disabled:` follow the element, and natively without rendering. `data-[name]:` `data-[name=value]:` `aria-name:` follow its attributes. Several can be combined: `hover:data-[open]:bg-x`. Classes with variants beat those without. Others, like `sm:` and `group-hover:`, are ignored.

`tw(className, state)` resolves them for a given `{ hovered, pressed, focused, disabled, attributes }`.

### ShellStyle

The object form, for values computed at run time. The full type is in [types.ts](../packages/style/src/types.ts).

```tsx
const style: ShellStyle = {
  width: 240,
  paddingHorizontal: 12,
  backgroundColor: 'zinc-900/80', // a token, hex, rgb() or { r, g, b, a } in 0..1
  backgroundGradient: {
    angleDeg: 90, // as in CSS: 0 up, 90 right
    stops: [
      { offset: 0, color: { r: 0.39, g: 0.4, b: 0.95, a: 1 } },
      { offset: 1, color: { r: 0.13, g: 0.83, b: 0.93, a: 1 } },
    ],
  },
  shadow: { offsetX: 0, offsetY: 8, blur: 24, spread: 0, color: { r: 0, g: 0, b: 0, a: 0.4 } },
  transform: { translateX: 8, scale: 1.02, rotateDeg: 2 },
  lineHeight: 20, // pixels, not a multiplier
};
```

Layout defaults are Yoga's, not CSS's: column direction, `flexShrink: 0`, `position: relative`, border-box. Transforms apply about the center and never affect layout. Natively, the clickable area moves with them.

## Animation

An `AnimatedValue` is a number that changes over time. `useAnimatedStyle` turns values into a style, and `animatedStyle` attaches it to a `View`, `Text` or `Pressable`. React renders once; frames bypass it.

```tsx
function Meter({ percent }: { percent: number }) {
  const fill = useSpringValue(percent / 100); // springs whenever `percent` changes
  const style = useAnimatedStyle(() => ({ transform: { translateX: (fill.value - 1) * 160 } }), [fill]);
  return (
    <View className="w-[160px] h-2 rounded-full overflow-hidden bg-white/10">
      <View className="w-full h-2 bg-indigo-500" animatedStyle={style} />
    </View>
  );
}
```

### Hooks

| Hook | Returns | |
|---|---|---|
| `useSpringValue(target, config?)` | `AnimatedValue` | Springs to `target` when it changes, keeping its velocity |
| `useTimingValue(target, config?)` | `AnimatedValue` | Eases to `target` when it changes |
| `useAnimatedValue(initial)` | `AnimatedValue` | One you drive yourself. Also exported as `useSharedValue` |
| `useAnimatedStyle(compute, deps)` | style handle | Reads through `.value` are tracked. List everything else in `deps` |
| `usePresence(visible, config?)` | `{ mounted, progress }` | Keeps something mounted while it animates out. `progress` runs 0 to 1 |

Both follow hooks also take `from` (the value on mount; the default is the target, so **nothing moves on mount**) and `onComplete`. `usePresence` takes spring options and `appear: false` to skip the first entrance.

### Animations

Assign one to `.value`, or pass it to `.animate()`:

| Function | Options and defaults |
|---|---|
| `withSpring(target, config?, onComplete?)` | `stiffness` 320, `damping` 28, `mass` 1, `velocity`, `overshootClamping`, `restDisplacementThreshold`, `restSpeedThreshold` |
| `withTiming(target, config?, onComplete?)` | `duration` 200 ms, `easing` `Easing.bezier(0.22, 1, 0.36, 1)` |
| `withDecay(config?, onComplete?)` | `velocity`, `deceleration` 0.998, `clamp: [min, max]`, `restSpeedThreshold` 1 |
| `withDelay(ms, animation)` | |
| `withSequence(...steps)` | A bare number jumps there |
| `withRepeat(animation, count?, reverse?, onComplete?)` | `count` -1 repeats forever |

`AnimatedValue` has `.value` (read or assign), `.velocity`, `.isAnimating`, `.animate(animation)`, `.stop()` and `.subscribe(listener)`. `onComplete` gets `true` if the animation finished, `false` if interrupted.

Helpers: `interpolate(value, input, output, 'clamp'?)` maps ranges of numbers or colors, `interpolateColor(t, from, to)` mixes two colors, and `Easing` has `linear` `quad` `cubic` `sin` `exp` `back()` `bezier()` `ease` `easeIn` `easeOut` `easeInOut` plus the `in()` `out()` `inOut()` modifiers.

### Writing portable animated styles

- Return `transform` as an **object**, `{ translateX: 8 }`.
- Springs overshoot. Clamp `opacity`.

### Recipe: hover spring

```tsx
function HoverButton({ onPress }: { onPress: () => void }) {
  const [hovered, setHovered] = useState(false);
  const scale = useSpringValue(hovered ? 1.08 : 1, { stiffness: 420, damping: 22 });
  const style = useAnimatedStyle(() => ({ transform: { scale: scale.value } }), [scale]);
  return (
    <Pressable onPress={onPress} onHoverChange={setHovered}>
      <View className="px-3 py-1.5 rounded-xl bg-white/10" animatedStyle={style}>
        <Text>Hover me</Text>
      </View>
    </Pressable>
  );
}
```

One render when the pointer enters and one when it leaves; none in between. The hover target is the outer, unscaled box, so it cannot flicker at the edge.

### Recipe: enter and exit

```tsx
function Popup({ open, children }: { open: boolean; children: ReactNode }) {
  const { mounted, progress } = usePresence(open, { stiffness: 380, damping: 30 });
  const style = useAnimatedStyle(
    () => ({
      opacity: interpolate(progress.value, [0, 1], [0, 1], 'clamp'),
      transform: { translateY: interpolate(progress.value, [0, 1], [-12, 0]), scale: interpolate(progress.value, [0, 1], [0.96, 1]) },
    }),
    [progress],
  );
  return (
    <Surface layer="overlay" anchor={['top', 'right']} margin={{ top: 48, right: 8 }} width={320} height={200} visible={mounted}>
      <View className="w-full h-full" animatedStyle={style}>
        {mounted && children}
      </View>
    </Surface>
  );
}
```

Pass `visible={mounted}`, not `visible={open}`, or the surface disappears before the exit plays. For items leaving a *list*, see `useLingering` in [toasts.tsx](../examples/notification-toast/src/toasts.tsx).

### Recipe: staggered list

```tsx
function StaggeredRow({ index, children }: { index: number; children: ReactNode }) {
  const shown = useAnimatedValue(0);
  useEffect(() => shown.animate(withDelay(index * 40, withSpring(1))), [shown, index]);
  const style = useAnimatedStyle(
    () => ({
      opacity: interpolate(shown.value, [0, 1], [0, 1], 'clamp'),
      transform: { translateX: (1 - shown.value) * 24 },
    }),
    [shown],
  );
  return <View animatedStyle={style}>{children}</View>;
}
```

Key rows by identity, not index, or they will animate again when the list changes.

### Recipe: sliding selection highlight

Draw one highlight behind equal-sized items and move it, rather than restyling each item:

```tsx
const TAB = 72;

function Tabs({ tabs, selected, onSelect }: { tabs: string[]; selected: number; onSelect: (index: number) => void }) {
  const x = useSpringValue(selected * TAB, { stiffness: 420, damping: 32 });
  const style = useAnimatedStyle(() => ({ transform: { translateX: x.value } }), [x]);
  return (
    <View className="flex-row">
      <View className="absolute left-0 top-0">
        <View className="w-[72px] h-8 rounded-full bg-indigo-500" animatedStyle={style} />
      </View>
      {tabs.map((tab, index) => (
        <Pressable key={tab} onPress={() => onSelect(index)}>
          <View className="w-[72px] h-8 items-center justify-center"><Text className="text-xs">{tab}</Text></View>
        </Pressable>
      ))}
    </View>
  );
}
```

### Recipe: looping pulse

```tsx
function Pulse() {
  const t = useAnimatedValue(0.4);
  useEffect(() => t.animate(withRepeat(withTiming(1, { duration: 900, easing: Easing.easeInOut }), -1, true)), [t]);
  const style = useAnimatedStyle(() => ({ opacity: t.value }), [t]);
  return <View className="w-2 h-2 rounded-full bg-rose-500" animatedStyle={style} />;
}
```

A loop keeps the frame clock awake. Mount it only while it means something.

## Services

Each hook shares one connection per process, started by the first component that mounts and stopped shortly after the last unmounts. Use them freely in many components.

When the real source is missing, most hooks return **demo data with `isMock: true`** rather than failing. Check `isMock` before trusting a value. Real data is used on Linux under Bun, mock data everywhere else; `REACT_SHELL_MODE=mock` forces mock.

### useHyprlandWorkspaces()

```ts
{
  workspaces: readonly { id: number; name: string; monitor: string; windows: number; isActive: boolean; isOccupied: boolean }[];
  activeId: number;
  isConnected: boolean; // live event socket is open
  isMock: boolean;
  switchWorkspace(target: number | string): Promise<void>; // 3, 'name:web', 'e+1'
}
```

Always includes 1 to 5; special workspaces are left out. `isActive` is the focused workspace. Switching updates the state at once, ahead of Hyprland's confirmation.

### useHyprlandActiveWindow()

`{ title: string; className: string; address: string }`. `address` is `''` when nothing is focused.

### useHyprlandMonitors()

`readonly { id, name, x, y, width, height, scale, refreshRate, focused, activeWorkspaceId }[]`

### useHyprland()

The service itself: `dispatch(command)`, `exec(command)`, `switchWorkspace(target)`, `store`. `dispatch` rejects if Hyprland refuses. It sends the classic `dispatch killactive` syntax.

```tsx
function CloseButton() {
  const { dispatch } = useHyprland();
  return <Pressable onPress={() => void dispatch('killactive').catch(console.error)}><Icon name="close" /></Pressable>;
}
```

### useAudio()

```ts
{
  volume: number; // 0..100
  muted: boolean;
  sinkName: string;
  isMock: boolean;
  setVolume(volume: number): void;
  stepVolume(delta: number): void;
  toggleMute(): void;
}
```

The default output, through `wpctl` or `pactl`. A drag's rapid `setVolume` calls collapse to the latest.

### useMpris()

```ts
{
  title: string; artist: string; album: string; artUrl: string;
  status: 'Playing' | 'Paused' | 'Stopped';
  positionSec: number; lengthSec: number;
  playerName: string;
  isMock: boolean;
  playPause(): void; next(): void; previous(): void; seek(sec: number): void;
}
```

Updates every second while playing. With no player open you get a demo playlist, so test `isMock` before showing it.

### useClock(intervalMs = 1000)

`{ now: Date; time: '14:05:09'; timeShort: '14:05'; date: 'Dec 10'; weekday: 'Thursday'; seconds: number }`

Ticks on the wall clock. Pass `60_000` if you do not show seconds.

### useBattery()

`{ percentage: number; status: 'Charging' | 'Discharging' | 'Full' | 'Not charging' | 'Unknown'; isPresent: boolean; isMock: boolean } | null`

`null` on a machine without a battery. Hide the widget then.

### useNetwork()

`{ connected: boolean; type: 'wifi' | 'ethernet' | 'disconnected'; interfaceName: string; ssid: string; strength: number; isMock: boolean }`

`strength` is 0 to 100. Read-only: there is no scanning or connecting.

### useSystemStats(intervalMs = 2000)

`{ cpuPercent: number; ramPercent: number; ramUsedBytes: number; ramTotalBytes: number; isMock: boolean }`

Renders at each poll, as some byte count always changes. `useSystemStat('cpuPercent')` gives one number and renders when that does.

### useApps()

```ts
{
  apps: readonly { id; name; genericName; comment; exec; icon: string; categories; keywords: readonly string[]; terminal: boolean }[];
  isMock: boolean;
  launch(app: AppEntry): void;
}
```

`filterApps(apps, query)` is the matching fuzzy search, best result first.

### useIcon(name, size = 48)

The file of an icon, as in an app's `icon`, for [Image](#image). Null if there is none, and in the web preview. Looks in the icon theme chosen in GTK's or KDE's settings or with `$REACT_SHELL_ICON_THEME`, in those it inherits from, in hicolor, and in `/usr/share/pixmaps`. Without a theme chosen, it is Adwaita.

On a screen with a scale, ask for a larger `size` than you draw.

### useNotifications(service?)

```ts
{
  notifications: {
    id: number; appName: string; summary: string; body: string; icon?: string;
    urgency: 'low' | 'normal' | 'critical';
    timeoutMs: number; timestamp: number;
    actions?: { key: string; label: string }[];
    progress?: number;
  }[]; // oldest first
  push(input): NotificationItem; // needs appName and summary; replacesId updates one in place
  dismiss(id: number): void;
  dismissAll(): void;
  invokeAction(id: number, key: string): void;
}
```

Items remove themselves after `timeoutMs`: 5000 by default, and 0 (never) for `critical`.

**This is not a system notification daemon.** Nothing owns `org.freedesktop.Notifications`, so on its own `notify-send` does not arrive, but `startDbusMonitor()` also shows what apps send to whichever daemon does (needs `dbus-monitor`; without their actions). Nothing calls that for you, because real notifications are private and end up in screenshots: the demo shell does only with `REACT_SHELL_DBUS_NOTIFICATIONS=1` or `--dbus-notifications`. Or feed it with `push()`, or over a control socket:

```tsx
const service = getDefaultNotificationService();
const path = await service.startControlSocket(); // $XDG_RUNTIME_DIR/react-shell-notify.sock
service.onAction((id, key) => console.log(path, id, key));
```

```sh
echo '{"cmd":"notify","appName":"ci","summary":"Build passed"}' | socat - UNIX-CONNECT:$XDG_RUNTIME_DIR/react-shell-notify.sock
```

The other commands are `dismiss` (with `id`), `clear` and `list`.

### Overriding services

```tsx
function Preview({ audio }: { audio: AudioService }) {
  return (
    <ShellServicesProvider mode="mock" services={{ audio }}>
      <Text>everything simulated, except audio</Text>
    </ShellServicesProvider>
  );
}
```

Overridable: `hyprland` `audio` `mpris` `clock` `battery` `network` `systemStats` `apps`. Notifications use `setDefaultNotificationService()` instead, before the first render.

### Writing your own

```tsx
const caffeine = createStore({ enabled: false }, () => {
  // runs for the first subscriber; the returned function runs after the last leaves
  return () => {};
});

function Caffeine() {
  const { enabled } = useStore(caffeine);
  return <Pressable onPress={() => caffeine.set({ enabled: !enabled })}><Text>{enabled ? 'Awake' : 'Sleepy'}</Text></Pressable>;
}
```

`useStore(store, selector)` re-renders only when the selected part changes. The selector must return a stable reference for equal state.

## Input and keyboard focus

Pointer events work on any surface. The keyboard is the compositor's to give, and `keyboardInteractivity` asks for it:

| Value | Use for |
|---|---|
| `none` (default) | Bars, toasts, on-screen displays. Never steals focus |
| `on_demand` | Panels with a text field. Focus comes from clicking |
| `exclusive` | Launchers, power menus. Takes the keyboard at once, so **always provide an Escape** |

Within a surface, clicking an `<Input>` focuses it, `autoFocus` does so on mount and again when a hidden surface reappears, and Tab and Shift+Tab move between inputs. Only `Input` takes focus; a `Pressable` cannot be reached by keyboard. Keys bubble from the focused node to `Surface`:

```tsx
function Dialog({ onClose }: { onClose: () => void }) {
  return (
    <Surface layer="overlay" width={400} height={200} keyboardInteractivity="exclusive" onKeyDown={({ key }) => key === 'Escape' && onClose()}>
      <Text>Press Escape</Text>
    </Surface>
  );
}
```

`KeyEvent` has a DOM-style `key` (`'a'`, `'Enter'`, `'ArrowLeft'`), the `text` it types, and `ctrlKey` `shiftKey` `altKey` `metaKey`. Click and scroll events carry `x` and `y` in surface pixels. All have `stopPropagation()` and `preventDefault()`.

`onPointerDown` and `onPointerUp` come from every mouse button, told apart by `event.button` (0 left, 1 middle, 2 right); `onContextMenu` from the right one. `onPressIn`, `onPressOut` and `onClick` are the left button's. `onKeyUp` bubbles like `onKeyDown`.

**Global shortcuts** belong to the compositor, and there is no command to toggle part of a running shell (**planned**). For now either start a one-shot process from a Hyprland `bind`, as [minimal-launcher](../examples/minimal-launcher) does, or open a Unix socket of your own.

## Multi-monitor

Without `output`, the compositor picks one monitor, usually the focused one.

`output` accepts a connector name (`"DP-1"`), an index, or `"all"`, which makes an independent copy, with its own React state, on every monitor. The web preview ignores it.

To give monitors different content, map over them, keyed by connector name:

```tsx
function Bars() {
  const monitors = useHyprlandMonitors();
  return monitors.map(({ name, activeWorkspaceId }) => (
    <Surface key={name} output={name} anchor={['top', 'left', 'right']} height={40} exclusiveZone={40}>
      <Text>{`${name}: workspace ${activeWorkspaceId}`}</Text>
    </Surface>
  ));
}
```

Sizes are logical pixels; scaling, including fractional, is handled for you.

## Hot reload and web preview

The CLI (**in progress**) is run from the repository:

```sh
bun run packages/cli/src/main.ts dev examples/minimal-bar/src/bar.tsx   # restart on save
bun run packages/cli/src/main.ts doctor                                 # check the machine
```

`dev` restarts the shell when a source file changes, and keeps the old one running if the new one does not build. Restarting loses component state, and the bar blinks. State-preserving reload through `renderShell`'s `hotReload` option (`dev --reload runtime`) is **planned**.

For design work, the browser is quicker. The same components run on `react-dom` with mock data:

```sh
bun run demo:web     # the demo shell, at http://localhost:4747
```

For your own shell, add an entry that swaps in the DOM primitives, then run `bun run packages/cli/src/main.ts web path/to/entry.web.tsx`:

```tsx
import { createRoot } from 'react-dom/client';
import { PlatformProvider } from '@react-shell/core';
import { ShellServicesProvider } from '@react-shell/services';
import { DesktopStudio, Icon, Input, Pressable, ScrollView, Shell, Surface, Text, View } from '@react-shell/web';
import { MinimalBar } from '../examples/minimal-bar/src/bar.tsx';

const primitives = { Shell, Surface, View, Text, Pressable, Input, ScrollView, Icon };

createRoot(document.getElementById('root')!).render(
  <ShellServicesProvider mode="mock">
    <PlatformProvider primitives={primitives}>
      <DesktopStudio><MinimalBar /></DesktopStudio>
    </PlatformProvider>
  </ShellServicesProvider>,
);
```

Keep `renderShell` behind `if (import.meta.main)`, as the examples do, so importing the component does not open a window.

**The preview is for layout and look, not pixels.** It differs in text rendering, focus rules, exclusive zones (drawn but not reserved), `backdrop-blur` (web only) and the sizes of surfaces, which scale with the window.

## Below React

Two entries are for code that isn't React:

`@react-shell/core/scene` is the tree of nodes that React draws with: `ShellNode`, `createShellContainer`, `InputDispatcher` and others, documented in [scene.ts](../packages/core/src/scene.ts). Another UI library can draw into a `<SceneView>` (native only):

```tsx
function Host() {
  const mount = (node: ShellNode | null) => {
    if (!node) return;
    const child = new ShellNode('view', { className: 'w-10 h-10 bg-white', focusable: true });
    node.appendChild(child);
    child.focus();
    return () => node.removeChild(child);
  };
  return <Surface width={100} height={100} keyboardInteractivity="exclusive"><SceneView ref={mount} /></Surface>;
}
```

It is an inner API: expect it to change. The [Effect UI spike](../spikes/effect-ui) is built on it.

`@react-shell/services/vanilla` has the services without their hooks:

```ts
const clock = createClockService();
const stop = clock.store.subscribe(() => console.log(clock.store.get().time));
```

## Testing

Components render to a string, with no compositor and no browser:

```tsx
import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { PlatformProvider } from '@react-shell/core';
import { ShellServicesProvider } from '@react-shell/services';
import * as web from '@react-shell/web';
import { MinimalBar } from '../examples/minimal-bar/src/bar.tsx';

test('the bar shows the volume', () => {
  const html = renderToStaticMarkup(
    <ShellServicesProvider mode="mock">
      <PlatformProvider primitives={web as any}><MinimalBar /></PlatformProvider>
    </ShellServicesProvider>,
  );
  expect(html).toContain('72%'); // the mock volume
});
```

A static render runs no effects, so animations sit at their starting value. See [examples.test.tsx](../examples/examples.test.tsx).

Test motion with a clock you step by hand:

```tsx
import { expect, test } from 'bun:test';
import { createAnimatedValue, ManualFrameClock, withSpring } from '@react-shell/animation';

test('the spring settles on its target', () => {
  const clock = new ManualFrameClock();
  const x = createAnimatedValue(0, clock);
  x.animate(withSpring(100));
  clock.advance(50);
  expect(x.value).toBeGreaterThan(0);
  clock.runUntilIdle();
  expect(x.value).toBe(100);
});
```

Pass `setFrameClock(clock)` to control hooks too. Fake a service by passing one to `ShellServicesProvider`.

## Performance rules

1. **Never set React state per frame.** Use animated values for anything that moves.
2. **Animate `transform` and `opacity`.** They only repaint. Animating `width`, `height`, `padding`, `margin`, `gap` or font size re-runs layout for the surface each frame. Colors and `borderRadius` repaint too, so they are fine.
3. **Subscribe low.** Call `useClock()` inside `<Clock />`, not at the top of the bar.
4. **Ask for less.** `useClock(60_000)` renders 60 times an hour, the default 3600.
5. **Never animate a surface's size or margins.** Each step is a round trip to the compositor. Make the surface as large as it will get and animate inside it.
6. **Keep moving things small.** Only the changed area is repainted, but on the CPU: sliding a full-screen panel repaints the whole screen each frame.
7. **Mind shadows, gradients and `opacity` on large groups.** They are the expensive things to paint.
8. **Let it sleep.** The frame clock stops when nothing animates, so avoid endless loops and `setInterval`.
9. **Keep `className` strings finite.** They are parsed once and cached; put changing numbers in `style`, not in `w-[${x}px]`.

`bun run perf` runs the benchmarks.

## Status

Checked against the source on 2026-12-10.

| In progress | |
|---|---|
| `renderShell` and the Wayland runtime | The demo shell and [readme-bar](../examples/readme-bar.tsx) run on headless Hyprland. The samples in this guide are type-checked, not run |
| CLI | Written; not exercised for this guide |

| Planned | |
|---|---|
| Owning `org.freedesktop.Notifications` | Keep your current daemon |
| State-preserving hot reload | |
| Toggling a running shell from a keybind | |
| Images and icon themes | |
| Anchored popups that close on an outside click | |
| Tray, Bluetooth, Wi-Fi control, lock screen, compositors other than Hyprland | |
| Text selection, clipboard, input methods, accessibility | |
