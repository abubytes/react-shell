import { useCallback, useEffect, useRef, useState } from 'react';
import { Shell } from '@react-shell/core';
import { createStore, getDefaultNotificationService, useApps, useNotifications, useServiceMode, useStore } from '@react-shell/services';
import { DemoBar } from './components/Bar.tsx';
import { ControlCenter } from './components/ControlCenter.tsx';
import { DesktopBackdrop } from './components/DesktopBackdrop.tsx';
import { Launcher } from './components/Launcher.tsx';
import { NotificationStack } from './components/NotificationStack.tsx';
import { OsdPopup } from './components/OsdPopup.tsx';
import { PowerMenu, type PowerMenuAction } from './components/PowerMenu.tsx';

// ---------------------------------------------------------------- panel state

export type ShellPanel = 'launcher' | 'control-center' | 'power-menu';

const panelStore = createStore<{ open: ShellPanel | null }>({ open: null });

/** Which panel is open, at most one. Lives outside React so IPC and keyboard shortcuts can drive it. */
export const shellPanels = {
  get: () => panelStore.get().open,
  subscribe: panelStore.subscribe,
  open: (panel: ShellPanel) => panelStore.set({ open: panel }),
  close: () => panelStore.set({ open: null }),
  toggle: (panel: ShellPanel) => panelStore.set({ open: panelStore.get().open === panel ? null : panel }),
};

export function useShellPanel(): ShellPanel | null {
  return useStore(panelStore).open;
}

// ---------------------------------------------------------------- demo notifications

type Push = ReturnType<typeof useNotifications>['push'];
type NotificationInput = Parameters<Push>[0];

const SAMPLE_NOTIFICATIONS: readonly NotificationInput[] = [
  {
    appName: 'Build',
    summary: 'Web bundle ready',
    body: '@react-shell/demo-shell rebuilt, preview reloaded',
    icon: 'check',
    urgency: 'low',
    timeoutMs: 8000,
  },
  {
    appName: 'Files',
    summary: 'Copying screenshots',
    body: '17 of 25 files · 4 seconds left',
    icon: 'folder',
    progress: 68,
    timeoutMs: 9000,
  },
  {
    appName: 'Power',
    summary: 'Battery is getting low',
    body: '18% remaining, about 40 minutes',
    icon: 'battery',
    urgency: 'critical',
    timeoutMs: 0,
    actions: [
      { key: 'saver', label: 'Power saver' },
      { key: 'dismiss', label: 'Dismiss' },
    ],
  },
];

let sampleCursor = 0;

export function pushNextDemoNotification(push: Push): void {
  push({ ...SAMPLE_NOTIFICATIONS[sampleCursor++ % SAMPLE_NOTIFICATIONS.length]! });
}

export function pushDemoNotifications(push: Push, count = SAMPLE_NOTIFICATIONS.length): void {
  for (let i = 0; i < count; i++) pushNextDemoNotification(push);
}

// ---------------------------------------------------------------- shell

export interface DemoShellProps {
  initialPanel?: ShellPanel;
  initialLauncherOpen?: boolean;
  initialLauncherQuery?: string;
  initialNotifications?: boolean;
  /** Receives power menu choices. Without it the demo only shows what would have happened. */
  onPowerAction?: (action: PowerMenuAction) => void;
}

/** The whole desktop shell. Identical on Wayland and in the web preview. */
export function DemoShell({
  initialPanel,
  initialLauncherOpen = false,
  initialLauncherQuery,
  initialNotifications = false,
  onPowerAction,
}: DemoShellProps) {
  const panel = useShellPanel();
  const [doNotDisturb, setDoNotDisturb] = useState(false);
  const { push, dismiss } = useNotifications();
  const { apps, launch } = useApps();
  const simulated = useServiceMode() === 'mock';

  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current) return;
    seeded.current = true;
    const first = initialPanel ?? (initialLauncherOpen ? 'launcher' : null);
    if (first) shellPanels.open(first);
    if (initialNotifications) pushDemoNotifications(push);
  }, [initialPanel, initialLauncherOpen, initialNotifications, push]);

  const closeLauncher = useCallback(() => {
    if (shellPanels.get() === 'launcher') shellPanels.close();
  }, []);
  const closeControlCenter = useCallback(() => {
    if (shellPanels.get() === 'control-center') shellPanels.close();
  }, []);
  const closePowerMenu = useCallback(() => {
    if (shellPanels.get() === 'power-menu') shellPanels.close();
  }, []);

  const launchApp = useCallback(
    ({ id, name }: { id: string; name: string }) => {
      const app = apps.find((entry) => entry.id === id);
      if (app) launch(app);
      if (simulated) push({ appName: 'Launcher', summary: `Launched ${name}`, body: 'Simulated in the web preview', icon: 'sparkles', urgency: 'low', timeoutMs: 4000 });
      closeLauncher();
    },
    [apps, launch, simulated, push, closeLauncher],
  );

  const runPowerAction = useCallback(
    (action: PowerMenuAction) => {
      if (onPowerAction) onPowerAction(action);
      else push({ appName: 'Session', summary: `Demo: ${action} requested`, body: 'The demo shell leaves your session alone', icon: 'power', urgency: 'low', timeoutMs: 4000 });
    },
    [onPowerAction, push],
  );

  // Every sample action is a way of acknowledging the notification.
  useEffect(() => getDefaultNotificationService().onAction((id) => dismiss(id)), [dismiss]);

  // The control center opens over the toasts' corner.
  const hideToasts = doNotDisturb || panel === 'control-center';

  return (
    <Shell>
      <DesktopBackdrop />
      <DemoBar
        launcherOpen={panel === 'launcher'}
        onToggleLauncher={() => shellPanels.toggle('launcher')}
        onTriggerDemoNotification={() => pushNextDemoNotification(push)}
        controlCenterOpen={panel === 'control-center'}
        onToggleControlCenter={() => shellPanels.toggle('control-center')}
        onOpenPowerMenu={() => shellPanels.open('power-menu')}
      />
      <NotificationStack maxVisible={hideToasts ? 0 : 4} />
      <OsdPopup />
      <ControlCenter
        open={panel === 'control-center'}
        onClose={closeControlCenter}
        dndEnabled={doNotDisturb}
        onToggleDnd={() => setDoNotDisturb((on) => !on)}
      />
      <Launcher
        open={panel === 'launcher'}
        onClose={closeLauncher}
        onLaunchApp={launchApp}
        initialQuery={initialLauncherQuery}
      />
      <PowerMenu open={panel === 'power-menu'} onClose={closePowerMenu} onAction={runPowerAction} />
    </Shell>
  );
}

export default DemoShell;
