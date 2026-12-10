import { useState } from 'react';
import { Icon, Pressable, Text, View, type KeyEvent } from '@react-shell/core';
import { useAnimatedStyle, useSpringValue } from '@react-shell/animation';
import { Overlay } from './Overlay.tsx';
import { COLOR, FONT } from './theme.ts';

export type PowerMenuAction = 'lock' | 'suspend' | 'logout' | 'reboot' | 'shutdown';

export interface PowerMenuProps {
  open: boolean;
  onClose: () => void;
  onAction?: (action: PowerMenuAction) => void;
}

type ActionDef = {
  id: PowerMenuAction;
  label: string;
  hint: string;
  icon: string;
  accent: string;
  borderIdle: string;
  borderActive: string;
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

interface ActionTileProps {
  action: ActionDef;
  selected: boolean;
  onSelect: () => void;
  onPress: () => void;
}

function ActionTile({ action, selected, onSelect, onPress }: ActionTileProps) {
  const lift = useSpringValue(selected ? 1 : 0, { stiffness: 480, damping: 26 });
  const iconStyle = useAnimatedStyle(() => ({ transform: { scale: 1 + lift.value * 0.1 } }), [lift]);

  return (
    <Pressable
      className="flex-1 h-full min-w-0"
      onPress={onPress}
      onHoverChange={(hovered) => {
        if (hovered) onSelect();
      }}
    >
      <View
        className={`flex flex-col items-center justify-center gap-2 w-full h-full rounded-2xl border px-2 py-3 ${
          selected ? `${action.bgSelected} ${action.borderActive}` : `bg-white/[0.04] ${action.borderIdle}`
        }`}
      >
        <View animatedStyle={iconStyle} className="shrink-0">
          <View
            className={`flex flex-row items-center justify-center w-11 h-11 rounded-xl border shrink-0 ${
              selected ? 'bg-white/12 border-white/20' : 'bg-white/[0.06] border-white/10'
            }`}
          >
            <Icon name={action.icon} size={22} color={selected ? action.accent : COLOR.muted} />
          </View>
        </View>
        <Text className="text-[13px] font-semibold text-slate-50 text-center" style={FONT}>
          {action.label}
        </Text>
        <View className="flex flex-row items-center justify-center shrink-0 px-1.5 py-0.5 rounded-md bg-black/25 border border-white/10">
          <Text className="text-[10px] font-bold text-slate-300" style={FONT}>
            {action.hint}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

interface PowerMenuPanelProps {
  selectedIndex: number;
  onSelect: (index: number) => void;
  onTrigger: (id: PowerMenuAction) => void;
}

function PowerMenuPanel({ selectedIndex, onSelect, onTrigger }: PowerMenuPanelProps) {
  return (
    <>
      <View className="flex flex-row items-center justify-between shrink-0 h-[22px]">
        <View className="flex flex-row items-center gap-2 min-w-0">
          <View className="shrink-0 w-[6px] h-[6px] rounded-full bg-rose-400" />
          <Text className="text-[13px] font-bold text-slate-50" style={FONT}>
            {'Power & Session'}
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
            onSelect={() => onSelect(index)}
            onPress={() => onTrigger(action.id)}
          />
        ))}
      </View>
    </>
  );
}

export function PowerMenu({ open, onClose, onAction }: PowerMenuProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setSelectedIndex(0);
  }

  const trigger = (id: PowerMenuAction) => {
    // Clicks can still land while the menu animates out.
    if (!open) return;
    onAction?.(id);
    onClose();
  };

  const step = (delta: number) => setSelectedIndex((index) => (index + delta + ACTIONS.length) % ACTIONS.length);

  const handleKeyDown = (event: KeyEvent) => {
    const { key } = event;
    if (key === 'Escape') onClose();
    else if (key === 'ArrowRight' || (key === 'Tab' && !event.shiftKey)) step(1);
    else if (key === 'ArrowLeft' || key === 'Tab' || key === 'ISO_Left_Tab') step(-1);
    else if (key === 'Enter') trigger(ACTIONS[selectedIndex]!.id);
    else {
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      const action = SHORTCUT_TO_ACTION[key.toLowerCase()];
      if (!action) return;
      trigger(action);
    }
    event.preventDefault();
  };

  return (
    <Overlay
      id="power-menu"
      open={open}
      onClose={onClose}
      onKeyDown={handleKeyDown}
      className="w-[540px] h-[196px] rounded-[22px] px-4 py-3.5 gap-3"
    >
      {() => <PowerMenuPanel selectedIndex={selectedIndex} onSelect={setSelectedIndex} onTrigger={trigger} />}
    </Overlay>
  );
}

export default PowerMenu;
