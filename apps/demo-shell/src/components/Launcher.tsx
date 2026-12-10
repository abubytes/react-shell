import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Icon, Image, Input, Pressable, Text, View, type KeyEvent } from '@react-shell/core';
import { interpolate, useAnimatedStyle, useSpringValue } from '@react-shell/animation';
import { useApps, useIcon, type AppEntry } from '@react-shell/services';
import { highlightRuns, rankItems, type RankedItem } from './fuzzy.ts';
import { followSelection, launcherGlyph, stepSelection } from './launcherModel.ts';
import { Overlay } from './Overlay.tsx';
import { COLOR, FONT } from './theme.ts';

export interface LauncherProps {
  open: boolean;
  onClose: () => void;
  onLaunchApp: (app: AppEntry) => void;
  /** Query to start from the first time it opens. */
  initialQuery?: string;
}

const VISIBLE_ROWS = 7;
const ROW_HEIGHT = 52;
const LIST_HEIGHT = VISIBLE_ROWS * ROW_HEIGHT;

/** Wheel travel that moves the selection by one row. */
const WHEEL_STEP = 30;
/** Rows appearing under a resting pointer must not steal the selection. */
const HOVER_GRACE_MS = 250;

const SPRING_HIGHLIGHT = { stiffness: 520, damping: 38 } as const;
/** Slower than the panel, so rows cascade in after it. */
const SPRING_REVEAL = { stiffness: 150, damping: 22 } as const;

type Reveal = ReturnType<typeof useSpringValue>;

function Label({ className, lines, children }: { className: string; lines?: number; children: ReactNode }) {
  return (
    <Text className={className} style={FONT} numberOfLines={lines} ellipsize={lines != null}>
      {children}
    </Text>
  );
}

function Keycap({ children }: { children: string }) {
  return (
    <View className="flex flex-row items-center justify-center shrink-0 min-w-[20px] h-[20px] px-1.5 rounded-md bg-white/[0.07] border border-white/10">
      <Label className="text-[10px] font-semibold text-slate-400">{children}</Label>
    </View>
  );
}

function Hint({ keys, label }: { keys: readonly string[]; label: string }) {
  return (
    <View className="flex flex-row items-center shrink-0 gap-1">
      {keys.map((key) => (
        <Keycap key={key}>{key}</Keycap>
      ))}
      <Label className="text-[11px] text-slate-500">{label}</Label>
    </View>
  );
}

/** App name with the characters the query matched picked out. */
function AppName({ name, positions }: { name: string; positions: readonly number[] }) {
  if (positions.length === 0) {
    return (
      <Label className="text-[14px] font-semibold text-slate-100 text-left" lines={1}>
        {name}
      </Label>
    );
  }
  return (
    <View className="flex flex-row items-center w-full overflow-hidden">
      {highlightRuns(name, positions).map((run, index) => (
        <Label
          key={index}
          className={`shrink-0 text-[14px] font-semibold ${run.matched ? 'text-indigo-300' : 'text-slate-100'}`}
        >
          {/* A run's outer spaces would collapse on the web. */}
          {run.text.replace(/ /g, ' ')}
        </Label>
      ))}
    </View>
  );
}

/** The app's icon from the icon theme, or a stand-in for it. */
function AppTile({ app }: { app: AppEntry }) {
  // Larger than it is drawn, for screens with a scale.
  const icon = useIcon(app.icon, 64);
  return (
    <View className="shrink-0 w-[36px] h-[36px]">
      <Image src={icon} width={36} height={36} fallback={<AppGlyph app={app} />} />
    </View>
  );
}

function AppGlyph({ app }: { app: AppEntry }) {
  const glyph = launcherGlyph(app);
  return (
    <View
      className={`flex flex-row items-center justify-center shrink-0 w-[36px] h-[36px] rounded-[11px] border ${glyph.tileClass}`}
    >
      {glyph.icon ? (
        <Icon name={glyph.icon} size={18} color={glyph.color} />
      ) : (
        <Text className="text-[16px] font-bold" style={{ ...FONT, color: glyph.color }}>
          {glyph.monogram}
        </Text>
      )}
    </View>
  );
}

interface ResultRowProps {
  result: RankedItem<AppEntry>;
  slot: number;
  selected: boolean;
  reveal: Reveal;
  onSelect: () => void;
  onLaunch: () => void;
}

function ResultRow({ result, slot, selected, reveal, onSelect, onLaunch }: ResultRowProps) {
  const app = result.item;
  const subtitle = app.comment || app.genericName || app.exec;

  // One spring drives every row; each slot plays a later slice of it.
  const revealStyle = useAnimatedStyle(() => {
    const start = 0.08 + slot * 0.065;
    const t = interpolate(reveal.value, [start, start + 0.45], [0, 1], 'clamp');
    return { opacity: t, transform: { translateY: (1 - t) * 14 } };
  }, [reveal, slot]);

  return (
    <Pressable
      className="shrink-0 w-full h-[52px]"
      onPress={onLaunch}
      onHoverChange={(hovered) => {
        if (hovered) onSelect();
      }}
    >
      <View animatedStyle={revealStyle} className="w-full h-[52px]">
        <View className="flex flex-row items-center gap-3 w-full h-[52px] px-2.5">
          <AppTile app={app} />
          <View className="flex flex-col flex-1 min-w-0 gap-[2px]">
            <AppName name={app.name} positions={result.positions} />
            <Label className={`text-[11px] text-left ${selected ? 'text-slate-400' : 'text-slate-500'}`} lines={1}>
              {subtitle}
            </Label>
          </View>
          {selected ? <Keycap>enter</Keycap> : null}
        </View>
      </View>
    </Pressable>
  );
}

function EmptyState({ query }: { query: string }) {
  return (
    <View className="flex flex-col items-center justify-center gap-2 w-full h-full">
      <View className="flex flex-row items-center justify-center shrink-0 w-[48px] h-[48px] rounded-2xl bg-white/[0.05] border border-white/10">
        <Icon name="search" size={22} color={COLOR.dim} />
      </View>
      <Label className="text-[14px] font-semibold text-slate-300">
        {query ? 'No matching apps' : 'No apps installed'}
      </Label>
      <View className="max-w-[420px]">
        <Label className="text-[12px] text-slate-500 text-center" lines={1}>
          {query ? `Nothing matches “${query}”` : 'Desktop entries will show up here'}
        </Label>
      </View>
    </View>
  );
}

interface LauncherPanelProps {
  open: boolean;
  initialQuery: string;
  reveal: Reveal;
  onClose: () => void;
  onLaunchApp: (app: AppEntry) => void;
  keyHandler: { current: ((event: KeyEvent) => void) | null };
}

function LauncherPanel({ open, initialQuery, reveal, onClose, onLaunchApp, keyHandler }: LauncherPanelProps) {
  const { apps } = useApps();
  const [query, setQuery] = useState(initialQuery);
  const [nav, setNav] = useState({ selected: 0, offset: 0 });
  const quietUntil = useRef(0);
  const wheel = useRef(0);
  const mounted = useRef(false);

  const trimmed = query.trim();
  const results = useMemo(() => rankItems(apps, trimmed), [apps, trimmed]);
  const count = results.length;

  // The app list can shrink under the selection, so re-clamp rather than trust `nav`.
  const selected = Math.min(nav.selected, Math.max(0, count - 1));
  const offset = followSelection(nav.offset, selected, VISIBLE_ROWS, count);
  const visible = results.slice(offset, offset + VISIBLE_ROWS);

  const ignoreHover = () => {
    quietUntil.current = Date.now() + HOVER_GRACE_MS;
  };
  if (!mounted.current) {
    mounted.current = true;
    ignoreHover();
  }

  const select = (next: number) =>
    setNav((prev) => ({ selected: next, offset: followSelection(prev.offset, next, VISIBLE_ROWS, count) }));

  // Functional, because key repeats can outrun rendering.
  const step = (delta: number, wrap = true) =>
    setNav((prev) => {
      const from = Math.min(prev.selected, Math.max(0, count - 1));
      const next = wrap ? stepSelection(from, delta, count) : Math.max(0, Math.min(count - 1, from + delta));
      return { selected: next, offset: followSelection(prev.offset, next, VISIBLE_ROWS, count) };
    });

  const changeQuery = (text: string) => {
    ignoreHover();
    setQuery(text);
    setNav({ selected: 0, offset: 0 });
  };

  const launch = (index: number) => {
    const result = results[index];
    if (open && result) onLaunchApp(result.item);
  };

  /** Keys the launcher owns wherever focus is. Returns false to let the input have it. */
  const handleNavigation = (event: KeyEvent): boolean => {
    const { key } = event;
    if (key === 'Escape') onClose();
    else if (key === 'ArrowDown' || (key === 'Tab' && !event.shiftKey)) step(1);
    else if (key === 'ArrowUp' || key === 'Tab' || key === 'ISO_Left_Tab') step(-1);
    else if (key === 'PageDown') step(VISIBLE_ROWS, false);
    else if (key === 'PageUp') step(-VISIBLE_ROWS, false);
    else if (event.ctrlKey && (key === 'n' || key === 'j')) step(1);
    else if (event.ctrlKey && (key === 'p' || key === 'k')) step(-1);
    else return false;
    event.preventDefault();
    return true;
  };

  // Clicking the panel takes focus off the input. Keys then reach only the surface, so keep
  // navigation and typing working from there. (Keys the input used arrive here prevented.)
  keyHandler.current = (event) => {
    if (event.defaultPrevented || handleNavigation(event)) return;
    if (event.key === 'Enter') launch(selected);
    else if (event.key === 'Backspace') changeQuery(Array.from(query).slice(0, -1).join(''));
    else if (event.key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey) changeQuery(query + event.key);
  };

  const highlightY = useSpringValue((selected - offset) * ROW_HEIGHT, SPRING_HIGHLIGHT);
  const highlightStyle = useAnimatedStyle(
    () => ({ transform: { translateY: highlightY.value } }),
    [highlightY],
  );

  return (
    <>
      <View className="flex flex-row items-center gap-3 shrink-0 h-[60px] px-[18px]">
        <Icon name="search" size={20} color={COLOR.indigo} />
        <Input
          className="flex-1 h-[40px] text-[18px] font-medium text-slate-50"
          style={FONT}
          value={query}
          onChangeText={changeQuery}
          onSubmit={() => launch(selected)}
          onKeyDown={handleNavigation}
          placeholder="Search apps…"
          autoFocus
        />
        <Keycap>esc</Keycap>
      </View>

      <View className="shrink-0 w-full h-[1px] bg-white/10" />

      <View
        className="relative flex flex-col shrink-0 mx-2 my-2 overflow-hidden"
        style={{ height: LIST_HEIGHT }}
        onScroll={(event: { deltaY?: number }) => {
          const delta = event.deltaY ?? 0;
          // Reversing direction starts over.
          wheel.current = wheel.current * delta < 0 ? delta : wheel.current + delta;
          if (Math.abs(wheel.current) < WHEEL_STEP) return;
          step(Math.sign(wheel.current), false);
          wheel.current = 0;
        }}
      >
        {count === 0 ? (
          <EmptyState query={trimmed} />
        ) : (
          <>
            <View className="absolute top-0 left-0 right-0">
              <View animatedStyle={highlightStyle} className="w-full h-[52px]">
                <View className="w-full h-[52px] rounded-[14px] border border-indigo-400/35 bg-gradient-to-r from-indigo-500/30 to-violet-500/15" />
              </View>
            </View>
            {/* Keyed by slot: scrolling swaps contents in place, so nodes under a still pointer don't change. */}
            {visible.map((result, slot) => (
              <ResultRow
                key={slot}
                result={result}
                slot={slot}
                selected={offset + slot === selected}
                reveal={reveal}
                onSelect={() => {
                  if (Date.now() >= quietUntil.current) select(offset + slot);
                }}
                onLaunch={() => launch(offset + slot)}
              />
            ))}
          </>
        )}
      </View>

      <View className="shrink-0 w-full h-[1px] bg-white/[0.07]" />

      <View className="flex flex-row items-center justify-between shrink-0 h-[38px] px-[18px] bg-white/[0.02]">
        <View className="flex flex-row items-center gap-4">
          <Hint keys={['↑', '↓']} label="Navigate" />
          <Hint keys={['enter']} label="Open" />
        </View>
        <Label className="text-[11px] text-slate-500">
          {count === 0 ? 'No results' : `${selected + 1} of ${count}`}
        </Label>
      </View>
    </>
  );
}

export function Launcher({ open, onClose, onLaunchApp, initialQuery = '' }: LauncherProps) {
  const reveal = useSpringValue(open ? 1 : 0, { ...SPRING_REVEAL, from: 0 });
  const keyHandler = useRef<((event: KeyEvent) => void) | null>(null);

  return (
    <Overlay
      id="launcher"
      open={open}
      onClose={onClose}
      onKeyDown={(event) => keyHandler.current?.(event)}
      className="w-[620px] rounded-[22px]"
    >
      {(session) => (
        <LauncherPanel
          open={open}
          initialQuery={session === 1 ? initialQuery : ''}
          reveal={reveal}
          onClose={onClose}
          onLaunchApp={onLaunchApp}
          keyHandler={keyHandler}
        />
      )}
    </Overlay>
  );
}

export default Launcher;
