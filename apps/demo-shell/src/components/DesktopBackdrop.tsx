import { Surface, View, Text, Icon } from '@react-shell/core';
import { useClock, useSystemStats, useHyprlandWorkspaces } from '@react-shell/services';

const FONT = { fontFamily: 'IBM Plex Sans, system-ui, sans-serif' } as const;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function DesktopBackdrop() {
  const { time, weekday, date } = useClock();
  const { cpuPercent, ramPercent } = useSystemStats();
  const { workspaces, activeId } = useHyprlandWorkspaces();

  const cpu = clamp(cpuPercent, 0, 100);
  const ram = clamp(ramPercent, 0, 100);

  const visibleWorkspaces = [...workspaces]
    .filter((ws) => ws.id > 0)
    .sort((a, b) => a.id - b.id)
    .slice(0, 8);

  return (
    <Surface
      id="desktop-backdrop"
      layer="background"
      anchor={['bottom', 'left']}
      margin={{ bottom: 36, left: 40 }}
      width={560}
      height={160}
      keyboardInteractivity="none"
    >
      <View className="flex flex-col justify-end w-full h-full gap-3">
        <View className="flex flex-row items-end justify-between w-full">
          <View className="flex flex-col gap-1">
            <Text className="text-[52px] leading-none font-bold text-white/90 tracking-tight" style={FONT}>
              {time}
            </Text>
            <Text className="text-base text-slate-300/90 font-medium" style={FONT}>
              {`${weekday}, ${date}`}
            </Text>
          </View>

          <View className="flex flex-col items-end gap-2 pb-1">
            <View className="flex flex-row items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/5 border border-white/10">
              <Icon name="cpu" size={13} color="#22d3ee" />
              <Text className="text-[11px] text-slate-300 font-medium tabular-nums" style={FONT}>
                {`${Math.round(cpu)}%`}
              </Text>
              <View className="w-[1px] h-3 bg-white/10 mx-0.5" />
              <Icon name="memory" size={13} color="#a78bfa" />
              <Text className="text-[11px] text-slate-300 font-medium tabular-nums" style={FONT}>
                {`${Math.round(ram)}%`}
              </Text>
            </View>
          </View>
        </View>

        <View className="flex flex-row items-center justify-between w-full">
          <View className="flex flex-row items-center shrink-0 gap-2">
            <Text className="text-[10px] uppercase tracking-widest text-slate-500 font-semibold shrink-0" numberOfLines={1} style={FONT}>
              Workspace
            </Text>
            <View className="flex flex-row items-center gap-1.5">
              {visibleWorkspaces.length > 0 ? (
                visibleWorkspaces.map((ws) => {
                  const active = ws.id === activeId || ws.isActive;
                  return (
                    <View
                      key={ws.id}
                      className={`flex flex-row items-center justify-center min-w-[26px] h-[26px] px-2 rounded-full border ${
                        active
                          ? 'bg-gradient-to-r from-indigo-500/80 to-violet-500/80 border-white/25'
                          : ws.isOccupied
                            ? 'bg-white/8 border-white/12'
                            : 'bg-transparent border-white/8'
                      }`}
                    >
                      <Text
                        className={`text-xs font-semibold ${
                          active ? 'text-white' : ws.isOccupied ? 'text-slate-300' : 'text-slate-600'
                        }`}
                        style={FONT}
                      >
                        {String(ws.id)}
                      </Text>
                    </View>
                  );
                })
              ) : (
                <View className="flex flex-row items-center justify-center min-w-[26px] h-[26px] px-2 rounded-full bg-gradient-to-r from-indigo-500/80 to-violet-500/80 border border-white/25">
                  <Text className="text-xs font-semibold text-white" style={FONT}>
                    {String(activeId > 0 ? activeId : 1)}
                  </Text>
                </View>
              )}
            </View>
          </View>

          <View className="flex flex-row items-center shrink-0 gap-1.5 px-2.5 py-1 rounded-lg bg-[#12131f]/35 border border-white/8">
            <Icon name="sparkles" size={12} color="#94a3b8" />
            <Text className="text-[10px] text-slate-400 font-medium tracking-wide" numberOfLines={1} style={FONT}>
              React Shell · Wayland Layer-Shell
            </Text>
          </View>
        </View>
      </View>
    </Surface>
  );
}