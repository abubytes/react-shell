import { useEffect, useState } from 'react';
import { Icon, Pressable, Surface, Text, View } from '@react-shell/core';
import { interpolate, useAnimatedStyle, useSpringValue } from '@react-shell/animation';
import type { KeyEvent } from '@react-shell/core';

export type PowerMenuAction = 'lock' | 'suspend' | 'logout' | 'reboot' | 'shutdown';

export interface PowerMenuProps {
  open: boolean;
  onClose: () => void;
  onAction?: (action: PowerMenuAction) => void;
}

const FONT = { fontFamily: 'IBM Plex Sans, system-ui, sans-serif' } as const;

const SPRING_ENTER = { stiffness: 380, damping: 26 } as const;

const PANEL_SHADOW = {
  offsetX: 0,
  offsetY: 20,
  blur: 44,
  spread: -6,
  color: { r: 0, g: 0, b: 0, a: 0.62 },
} as const;

type ActionDef = {
  id: PowerMenuAction;
  label: string;
  hint: string;
  icon: string;
  accent: string;
  borderIdle: string;
  borderActive: string;
  bgHover: string;
  bgSelected: string;
};

const ACTIONS: readonly ActionDef[] = [
  {
    id: 'lock',
    label: 'Lock',
    hint: 'L',
    icon: 'settings',
    accent: '#818cf8',
    borderIdle: 'border-indigo-400/20',
    borderActive: 'border-indigo-400/55',
    bgHover: 'bg-indigo-500/22',
    bgSelected: 'bg-indigo-500/28',
  },
  {
    id: 'suspend',
    label: 'Suspend',
    hint: 'S',
    icon: 'clock',
    accent: '#22d3ee',
    borderIdle: 'border-cyan-400/20',
    borderActive: 'border-cyan-400/55',
    bgHover: 'bg-cyan-500/20',
    bgSelected: 'bg-cyan-500/26',
  },
  {
    id: 'logout',
    label: 'Logout',
    hint: 'O',
    icon: 'terminal',
    accent: '#fbbf24',
    borderIdle: 'border-amber-400/20',
    borderActive: 'border-amber-400/55',
    bgHover: 'bg-amber-500/18',
    bgSelected: 'bg-amber-500/24',
  },
  {
    id: 'reboot',
    label: 'Reboot',
    hint: 'R',
    icon: 'cpu',
    accent: '#34d399',
    borderIdle: 'border-emerald-400/20',
    borderActive: 'border-emerald-400/55',
    bgHover: 'bg-emerald-500/18',
    bgSelected: 'bg-emerald-500/24',
  },
  {
    id: 'shutdown',
    label: 'Shutdown',
    hint: 'P',
    icon: 'power',
    accent: '#fb7185',
    borderIdle: 'border-rose-400/20',
    borderActive: 'border-rose-400/55',
    bgHover: 'bg-rose-500/20',
    bgSelected: 'bg-rose-500/28',
  },
] as const;

const SHORTCUT_TO_ACTION: Record<string, PowerMenuAction> = {
  l: 'lock',
  s: 'suspend',
  o: 'logout',
  r: 'reboot',
  p: 'shutdown',
};

function actionIndex(id: PowerMenuAction): number {
  return ACTIONS.findIndex((a) => a.id === id);
}

interface ActionTileProps {
  action: ActionDef;
  selected: boolean;
  onPress: () => void;
}

function ActionTile({ action, selected, onPress }: ActionTileProps) {
  const [hovered, setHovered] = useState(false);

  const accent = hovered || selected ? action.accent : '#94a3b8';
  const surfaceClass = selected
    ? hovered
      ? `${action.bgSelected} ${action.borderActive}`
      : `${action.bgSelected} ${action.borderActive}`
    : hovered
      ? `${action.bgHover} ${action.borderActive}`
      : `bg-white/[0.04] ${action.borderIdle}`;

  return (
    <Pressable className="flex-1 h-full min-w-0" onPress={onPress} onHoverChange={setHovered}>
      <View
        className={`flex flex-col items-center justify-center gap-2 h-full rounded-2xl border backdrop-blur-md px-2 py-3 ${surfaceClass}`}
      >
        <View
          className={`flex flex-row items-center justify-center w-11 h-11 rounded-xl border shrink-0 ${
            selected || hovered ? 'bg-white/12 border-white/20' : 'bg-white/[0.06] border-white/10'
          }`}
        >
          <Icon name={action.icon} size={22} color={accent} />
        </View>
        <Text className="text-[13px] font-semibold text-slate-50 text-center" style={FONT}>
          {action.label}
        </Text>
        <View className="flex flex-row items-center justify-center shrink-0 px-1.5 py-0.5 rounded-md bg-black/25 border border-white/10">
          <Text className="text-[10px] font-bold text-slate-300 tabular-nums" style={FONT}>
            {action.hint}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

export function PowerMenu({ open, onClose, onAction }: PowerMenuProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);

  const enter = useSpringValue(open ? 1 : 0, SPRING_ENTER);
  const panelStyle = useAnimatedStyle(() => {
    const t = enter.value;
    return {
      opacity: interpolate(t, [0, 1], [0, 1], 'clamp'),
      transform: `scale(${interpolate(t, [0, 1], [0.88, 1], 'clamp')})`,
    };
  }, [enter]);

  useEffect(() => {
    if (open) {
      setSelectedIndex(0);
    }
  }, [open]);

  const trigger = (id: PowerMenuAction) => {
    onAction?.(id);
    onClose();
  };

  const handleKeyDown = (event: KeyEvent) => {
    if (!open) return;

    const key = event.key;

    if (key === 'Escape') {
      onClose();
      return;
    }

    if (key === 'ArrowLeft') {
      setSelectedIndex((idx) => (idx - 1 + ACTIONS.length) % ACTIONS.length);
      return;
    }

    if (key === 'ArrowRight') {
      setSelectedIndex((idx) => (idx + 1) % ACTIONS.length);
      return;
    }

    if (key === 'Enter') {
      const action = ACTIONS[selectedIndex];
      if (action) trigger(action.id);
      return;
    }

    if (event.ctrlKey || event.altKey || event.metaKey) return;

    const shortcut = key.length === 1 ? key.toLowerCase() : '';
    const shortcutAction = SHORTCUT_TO_ACTION[shortcut];
    if (shortcutAction) {
      const idx = actionIndex(shortcutAction);
      if (idx >= 0) setSelectedIndex(idx);
      trigger(shortcutAction);
    }
  };

  return (
    <Surface
      id="power-menu"
      layer="overlay"
      anchor={[]}
      width={540}
      height={190}
      keyboardInteractivity="exclusive"
      visible={open}
      onKeyDown={handleKeyDown}
    >
      <View
        animatedStyle={panelStyle}
        className="flex flex-col w-[540px] h-[190px] rounded-[22px] bg-[#0f101a]/94 border border-white/12 backdrop-blur-xl px-4 py-3.5 gap-3 overflow-hidden"
        style={{ shadow: PANEL_SHADOW }}
      >
        <View className="flex flex-row items-center justify-between shrink-0 h-[22px]">
          <View className="flex flex-row items-center gap-2 min-w-0">
            <View className="shrink-0 w-[6px] h-[6px] rounded-full bg-rose-400" />
            <Text className="text-[13px] font-bold text-slate-50" style={FONT}>
              Power & Session
            </Text>
          </View>
          <Text className="text-[10px] text-slate-500 shrink-0" style={FONT}>
            ← → navigate · Enter confirm · Esc dismiss
          </Text>
        </View>

        <View className="flex flex-row gap-2 flex-1 min-h-0 w-full">
          {ACTIONS.map((action, index) => (
            <ActionTile
              key={action.id}
              action={action}
              selected={selectedIndex === index}
              onPress={() => {
                setSelectedIndex(index);
                trigger(action.id);
              }}
            />
          ))}
        </View>
      </View>
    </Surface>
  );
}