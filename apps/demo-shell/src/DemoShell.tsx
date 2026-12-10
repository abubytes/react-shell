import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Shell } from '@react-shell/core';
import { useApps, useNotifications, type AppEntry } from '@react-shell/services';
import { DemoBar } from './components/Bar.tsx';
import { Launcher } from './components/Launcher.tsx';
import { NotificationStack } from './components/NotificationStack.tsx';

export interface DemoShellProps {
  initialLauncherOpen?: boolean;
  initialLauncherQuery?: string;
  initialNotifications?: boolean;
  launcherOpen?: boolean;
  onLauncherOpenChange?: (open: boolean) => void;
}

/** Polished demo payloads for screenshots and HUD “Notify”. */
export const SAMPLE_NOTIFICATIONS = [
  {
    appName: 'Spotify',
    summary: 'Now Playing',
    body: 'Resonance · HOME',
    icon: 'music',
    urgency: 'normal',
    timeoutMs: 8000,
  },
  {
    appName: 'Hyprland',
    summary: 'Workspace 2 Active',
    body: '4 windows · tiling mode',
    icon: 'terminal',
    urgency: 'normal',
    progress: 68,
    timeoutMs: 6000,
  },
  {
    appName: 'System',
    summary: 'Critical Battery',
    body: '8% remaining — plug in power soon',
    icon: 'battery',
    urgency: 'critical',
    timeoutMs: 0,
    actions: [
      { key: 'power', label: 'Power Settings' },
      { key: 'dismiss', label: 'Dismiss' },
    ],
  },
  {
    appName: 'System',
    summary: 'Build Completed',
    body: '@react-shell/demo-shell web bundle succeeded in 142ms',
    icon: 'check',
    urgency: 'low',
    timeoutMs: 10_000,
    actions: [
      { key: 'open', label: 'View Logs' },
      { key: 'dismiss', label: 'Dismiss' },
    ],
  },
] as const;

let sampleCursor = 0;

export function pushNextDemoNotification(
  push: ReturnType<typeof useNotifications>['push'],
): void {
  const sample = SAMPLE_NOTIFICATIONS[sampleCursor % SAMPLE_NOTIFICATIONS.length]!;
  sampleCursor += 1;
  push({ ...sample });
}

export function pushDemoNotifications(
  push: ReturnType<typeof useNotifications>['push'],
  count = 3,
): void {
  const n = Math.min(count, SAMPLE_NOTIFICATIONS.length);
  for (let i = 0; i < n; i++) {
    push({ ...SAMPLE_NOTIFICATIONS[i]! });
  }
  sampleCursor = n % SAMPLE_NOTIFICATIONS.length;
}

export function DemoShell({
  initialLauncherOpen = false,
  initialLauncherQuery,
  initialNotifications = false,
  launcherOpen: launcherOpenProp,
  onLauncherOpenChange,
}: DemoShellProps) {
  const [launcherOpenInternal, setLauncherOpenInternal] = useState(initialLauncherOpen);
  const seededNotifications = useRef(false);
  const { push } = useNotifications();
  const { apps, launch } = useApps();

  const launcherOpen = launcherOpenProp ?? launcherOpenInternal;

  const setLauncherOpen = useCallback(
    (open: boolean) => {
      if (launcherOpenProp === undefined) {
        setLauncherOpenInternal(open);
      }
      onLauncherOpenChange?.(open);
    },
    [launcherOpenProp, onLauncherOpenChange],
  );

  useEffect(() => {
    if (!initialNotifications || seededNotifications.current) return;
    seededNotifications.current = true;
    pushDemoNotifications(push, 3);
  }, [initialNotifications, push]);

  const onToggleLauncher = useCallback(() => {
    setLauncherOpen(!launcherOpen);
  }, [launcherOpen, setLauncherOpen]);

  const onTriggerDemoNotification = useCallback(() => {
    pushNextDemoNotification(push);
  }, [push]);

  const onLaunchApp = useCallback(
    (app: { id: string; name: string; exec: string }) => {
      const full =
        apps.find((entry) => entry.id === app.id) ??
        ({
          id: app.id,
          name: app.name,
          exec: app.exec,
          genericName: '',
          comment: '',
          icon: 'folder',
          categories: [],
          keywords: [],
          terminal: false,
        } satisfies AppEntry);
      launch(full);
      setLauncherOpen(false);
    },
    [apps, launch, setLauncherOpen],
  );

  const launcherInitialQuery = useMemo(
    () => initialLauncherQuery,
    [initialLauncherQuery],
  );

  return (
    <Shell>
      <DemoBar
        launcherOpen={launcherOpen}
        onToggleLauncher={onToggleLauncher}
        onTriggerDemoNotification={onTriggerDemoNotification}
      />
      <Launcher
        open={launcherOpen}
        onClose={() => setLauncherOpen(false)}
        onLaunchApp={onLaunchApp}
        initialQuery={launcherInitialQuery}
      />
      <NotificationStack maxVisible={4} />
    </Shell>
  );
}