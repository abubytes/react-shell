#!/usr/bin/env bun
// obsessive-rice on react-shell: the QML shell's surfaces, per screen as shell.qml makes them.
import './textdefaults.ts';
import { Fragment } from 'react';
import { renderShell } from '@react-shell/core';
import { useStore } from '@react-shell/services';
import { hypr } from './rice/hypr.ts';
import { workstationsFile, monitorNameForRole } from './rice/services.ts';
import { TopBar } from './bars/TopBar.tsx';
import { InfoBar } from './info/InfoBar.tsx';
import { VolumeOsd } from './popups/VolumeOsd.tsx';
import { ToastLayer } from './popups/Toasts.tsx';
import { Launcher } from './popups/Launcher.tsx';
import { Background } from './desktop/Background.tsx';
import { FingerBite } from './popups/FingerBite.tsx';
import { AlarmOverlay } from './alarm/AlarmOverlay.tsx';
import { Clipboard } from './popups/Clipboard.tsx';
import { SettingsPanel } from './settings/SettingsPanel.tsx';
import { KeyboardPanel } from './settings/KeyboardPanel.tsx';
import { InfoChatCover } from './info/InfoChatCover.tsx';
import { PieOverlay } from './popups/PieMenu.tsx';
import { WorkstationLauncher } from './popups/WorkstationLauncher.tsx';
import './alarm/ipc.ts';
import { NotiCenter } from './popups/NotiCenter.tsx';
import { LimboDashboard } from './limbo/LimboDashboard.tsx';
import { Lock } from './lock/Lock.tsx';
import { SnipOverlay } from './snip/SnipOverlay.tsx';
import { loadFont } from './rice/fonts.ts';
import { shellPath } from './rice/env.ts';
import { join } from 'node:path';
import './rice/compatIpc.ts';
import { startTimelineEffects } from './rice/timelineEffects.ts';

// LimboDashboard.qml's FontLoader: Anton is bundled with the shell, not installed.
loadFont(join(shellPath, 'assets/fonts/Anton-Regular.ttf'));

const isInfoScreen = (w: number, h: number) => !!w && !!h && (w / h < 0.5 || w < 700);
const ONLY = (process.env.RICE_PORT_ONLY ?? '').split(',').filter(Boolean); // e.g. topbar,infobar

function Rice() {
  const monitors = useStore(hypr, (s) => s.monitors);
  const roles = useStore(workstationsFile, (s) => s.data.monitors);
  const want = (k: string) => ONLY.length === 0 || ONLY.includes(k);
  const laptop = monitorNameForRole(roles, 'laptop');
  const osdOutput = monitors.some((m) => m.name === laptop) ? laptop : monitors.find((m) => !isInfoScreen(m.width, m.height))?.name;
  return (
    <>
      {monitors.map((m) => {
        const info = isInfoScreen(m.width, m.height);
        const role = Object.keys(roles).find((r) => monitorNameForRole(roles, r) === m.name) ?? '';
        const bg = want('background') ? <Background output={m.name} width={m.width} height={m.height} /> : null;
        if (info)
          return (
            <Fragment key={`info-${m.name}`}>
              {bg}
              {want('infobar') ? <InfoBar output={m.name} width={m.width} screenHeight={m.height} /> : null}
              {want('toasts') ? <ToastLayer output={m.name} screenWidth={m.width} /> : null}
              {want('noticenter') ? <NotiCenter output={m.name} width={m.width} height={m.height} /> : null}
              {want('settings') ? <SettingsPanel output={m.name} width={m.width} height={m.height} /> : null}
              {want('keyboard') ? <KeyboardPanel output={m.name} width={m.width} /> : null}
              {want('chatcover') ? <InfoChatCover output={m.name} width={m.width} height={m.height} /> : null}
            </Fragment>
          );
        return (
          <Fragment key={`top-${m.name}`}>
            {bg}
            {want('topbar') ? <TopBar output={m.name} role={role} /> : null}
            {want('limbo') && (role === 'laptop' || role === 'main') ? <LimboDashboard output={m.name} role={role} width={m.width} height={m.height} /> : null}
            {/* AlarmOverlay.qml: every screen but the InfoBar strip */}
            {want('alarm') ? <AlarmOverlay output={m.name} width={m.width} height={m.height} /> : null}
            {/* WorkstationLauncher.qml: keep-warm, never on the info strip */}
            {want('wslauncher') ? <WorkstationLauncher output={m.name} width={m.width} height={m.height} /> : null}
          </Fragment>
        );
      })}
      {/* VolumeOsd.qml: on the laptop screen, else the first non-info screen. */}
      {want('osd') && osdOutput ? <VolumeOsd output={osdOutput} /> : null}
      {want('launcher') ? <Launcher /> : null}
      {want('clipboard') ? <Clipboard /> : null}
      {/* PieMenu.qml: one always-mapped, input-less overlay per screen */}
      {want('pie') ? monitors.map((m) => <PieOverlay key={`pie-${m.name}`} output={m.name} />) : null}
      {/* FingerBiteOverlay.qml: every screen but the InfoBar strip */}
      {/* LateLock.qml -> modules/lock/Lock.qml: the session lock, every screen */}
      {/* Overlays.qml: the snip overlay on every screen, InfoBar included */}
      {want('snip') ? monitors.map((m) => <SnipOverlay key={`snip-${m.name}`} output={m.name} width={m.width} height={m.height} />) : null}
      {want('lock') ? <Lock monitors={monitors} isInfoScreen={isInfoScreen} /> : null}
      {want('fingerbite') ? <FingerBite screens={monitors.filter((m) => !isInfoScreen(m.width, m.height))} /> : null}
    </>
  );
}

const handle = renderShell(<Rice />);
// Timeline.qml / Workstations.qml / WasteMusic.qml side effects (policy sync, focus, auto actions, sounds)
startTimelineEffects();
const stop = () => {
  handle.destroy();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
