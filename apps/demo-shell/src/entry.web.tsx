import { StrictMode, useCallback, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { PlatformProvider } from '@react-shell/core';
import {
  DesktopStudio,
  Icon,
  Input,
  Pressable,
  ScrollView,
  Shell,
  Surface,
  Text,
  View,
} from '@react-shell/web';
import {
  ShellServicesProvider,
  useHyprlandWorkspaces,
  useNotifications,
} from '@react-shell/services';
import {
  DemoShell,
  pushNextDemoNotification,
} from './DemoShell.tsx';

const webPrimitives = {
  Shell,
  Surface,
  View,
  Text,
  Pressable,
  Input,
  ScrollView,
  Icon,
};

/** Same pattern as `WebPlatformProvider`: wire universal `@react-shell/core` primitives to DOM. */
function WebPlatformProvider({ children }: { children: ReactNode }) {
  return (
    <PlatformProvider primitives={webPrimitives}>{children}</PlatformProvider>
  );
}

function WebPreviewApp() {
  const [launcherOpen, setLauncherOpen] = useState(false);
  const { push } = useNotifications();
  const { workspaces, activeId, switchWorkspace } = useHyprlandWorkspaces();

  const onToggleLauncher = useCallback(() => {
    setLauncherOpen((open) => !open);
  }, []);

  const onSendNotification = useCallback(() => {
    pushNextDemoNotification(push);
  }, [push]);

  const onCycleWorkspace = useCallback(() => {
    if (!workspaces.length) return;
    const order = workspaces.map((workspace) => workspace.id);
    const currentIndex = Math.max(0, order.indexOf(activeId));
    const next = order[(currentIndex + 1) % order.length]!;
    void switchWorkspace(next);
  }, [workspaces, activeId, switchWorkspace]);

  return (
    <ShellServicesProvider mode="mock">
      <WebPlatformProvider>
        <DesktopStudio
          onToggleLauncher={onToggleLauncher}
          onSendNotification={onSendNotification}
          onCycleWorkspace={onCycleWorkspace}
        >
          <DemoShell
            launcherOpen={launcherOpen}
            onLauncherOpenChange={setLauncherOpen}
          />
        </DesktopStudio>
      </WebPlatformProvider>
    </ShellServicesProvider>
  );
}

const mount = document.getElementById('root');
if (mount) {
  createRoot(mount).render(
    <StrictMode>
      <WebPreviewApp />
    </StrictMode>,
  );
}