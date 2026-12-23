#!/usr/bin/env bun
// obsessive-rice on react-shell: the QML shell's surfaces, per screen as shell.qml makes them.
import { renderShell } from '@react-shell/core';
import { useStore } from '@react-shell/services';
import { hypr } from './rice/hypr.ts';
import { workstationsFile, monitorNameForRole } from './rice/services.ts';
import { TopBar } from './bars/TopBar.tsx';
import { InfoBar } from './info/InfoBar.tsx';

const isInfoScreen = (w: number, h: number) => !!w && !!h && (w / h < 0.5 || w < 700);
const ONLY = (process.env.RICE_PORT_ONLY ?? '').split(',').filter(Boolean); // e.g. topbar,infobar

function Rice() {
  const monitors = useStore(hypr, (s) => s.monitors);
  const roles = useStore(workstationsFile, (s) => s.data.monitors);
  const want = (k: string) => ONLY.length === 0 || ONLY.includes(k);
  return (
    <>
      {monitors.map((m) => {
        const info = isInfoScreen(m.width, m.height);
        const role = Object.keys(roles).find((r) => monitorNameForRole(roles, r) === m.name) ?? '';
        if (info) return want('infobar') ? <InfoBar key={`info-${m.name}`} output={m.name} width={m.width} screenHeight={m.height} /> : null;
        return want('topbar') ? <TopBar key={`top-${m.name}`} output={m.name} role={role} /> : null;
      })}
    </>
  );
}

const handle = renderShell(<Rice />);
const stop = () => {
  handle.destroy();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
