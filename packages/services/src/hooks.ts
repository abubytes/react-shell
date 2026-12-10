// The services as React hooks.
import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { createAudioService } from './audio.ts';
import { useService, useStore } from './context.ts';
import { createHyprlandService } from './hyprland.ts';
import { createIconService } from './icons.ts';
import { createMprisService } from './mpris.ts';
import { getDefaultNotificationService, type NotificationService, type PushNotificationInput } from './notifications.ts';
import { createAppsService, createBatteryService, createClockService, createNetworkService, createSystemStatsService } from './system.ts';
import type {
  BatteryState,
  ClockState,
  HyprlandMonitor,
  HyprlandService,
  HyprlandWindow,
  NetworkState,
  SystemStatsState,
} from './types.ts';

/** The service itself, for `dispatch` and `exec`. */
export function useHyprland(): HyprlandService {
  return useService('hyprland', (mode) => createHyprlandService({ mode }));
}

export function useHyprlandWorkspaces() {
  const service = useHyprland();
  const { workspaces, activeId, isConnected, isMock } = useStore(service.store);
  return useMemo(
    () => ({ workspaces, activeId, isConnected, isMock, switchWorkspace: service.switchWorkspace }),
    [service, workspaces, activeId, isConnected, isMock],
  );
}

export function useHyprlandActiveWindow(): HyprlandWindow {
  return useStore(useHyprland().store, (state) => state.activeWindow);
}

export function useHyprlandMonitors(): readonly HyprlandMonitor[] {
  return useStore(useHyprland().store, (state) => state.monitors);
}

export function useAudio() {
  const service = useService('audio', (mode) => createAudioService({ mode }));
  const state = useStore(service.store);
  return useMemo(
    () => ({
      ...state,
      setVolume: service.setVolume,
      stepVolume: service.stepVolume,
      toggleMute: service.toggleMute,
    }),
    [service, state],
  );
}

export function useMpris() {
  const service = useService('mpris', (mode) => createMprisService({ mode }));
  const state = useStore(service.store);
  return useMemo(
    () => ({
      ...state,
      playPause: service.playPause,
      next: service.next,
      previous: service.previous,
      seek: service.seek,
    }),
    [service, state],
  );
}

/** The time, ticking exactly on wall-clock multiples of `intervalMs`. */
export function useClock(intervalMs = 1000): ClockState {
  return useStore(useService('clock', () => createClockService({ intervalMs }), String(intervalMs)).store);
}

/** Null on machines without a battery. */
export function useBattery(): BatteryState | null {
  const battery = useStore(useService('battery', (mode) => createBatteryService({ mode })).store);
  return battery.isPresent ? battery : null;
}

export function useNetwork(): NetworkState {
  return useStore(useService('network', (mode) => createNetworkService({ mode })).store);
}

export function useSystemStats(intervalMs = 2000): SystemStatsState {
  return useStore(
    useService('systemStats', (mode) => createSystemStatsService({ mode, intervalMs }), String(intervalMs)).store,
  );
}

/** One of the stats. Unlike with `useSystemStats`, only a change of this number renders. */
export function useSystemStat(
  stat: 'cpuPercent' | 'ramPercent' | 'ramUsedBytes' | 'ramTotalBytes',
  intervalMs = 2000,
): number {
  const { store } = useService('systemStats', (mode) => createSystemStatsService({ mode, intervalMs }), String(intervalMs));
  return useStore(store, (state) => state[stat]);
}

export function useApps() {
  const service = useService('apps', (mode) => createAppsService({ mode }));
  const { apps, isMock } = useStore(service.store);
  return useMemo(() => ({ apps, isMock, launch: service.launch }), [service, apps, isMock]);
}

/** The file of an icon from the user's icon theme, for `<Image>`, or null if there is none. `size` in pixels. */
export function useIcon(name: string | undefined, size = 48): string | null {
  const service = useService('icons', (mode) => createIconService({ mode }));
  return useMemo(() => (name ? service.lookup(name, size) : null), [service, name, size]);
}

export function useNotifications(service?: NotificationService) {
  const active = service ?? getDefaultNotificationService();

  const notifications = useSyncExternalStore(
    active.subscribe,
    active.getSnapshot,
    active.getSnapshot,
  );

  const push = useCallback(
    (input: PushNotificationInput) => active.push(input),
    [active],
  );
  const dismiss = useCallback((id: number) => active.dismiss(id), [active]);
  const dismissAll = useCallback(() => active.dismissAll(), [active]);
  const invokeAction = useCallback(
    (id: number, key: string) => active.invokeAction(id, key),
    [active],
  );

  return {
    notifications,
    push,
    dismiss,
    dismissAll,
    invokeAction,
  };
}
