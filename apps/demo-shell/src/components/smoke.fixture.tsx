// Run by smoke.test.ts in its own process. Prints {name: html} for every component.
import type { ReactElement } from 'react';
import { renderToString } from 'react-dom/server';
import { createAppsService, createStore, ShellServicesProvider, type AppEntry } from '@react-shell/services';
import { DemoBar } from './Bar.tsx';
import { ControlCenter } from './ControlCenter.tsx';
import { DesktopBackdrop } from './DesktopBackdrop.tsx';
import { Launcher } from './Launcher.tsx';
import { NotificationStack } from './NotificationStack.tsx';
import { OsdPopup } from './OsdPopup.tsx';
import { PowerMenu } from './PowerMenu.tsx';

const noop = () => {};
const launcher = (props: { open?: boolean; initialQuery?: string } = {}) => (
  <Launcher open onClose={noop} onLaunchApp={noop} {...props} />
);

const service = <T extends object>(state: T, actions: object = {}) =>
  ({ store: createStore(state), dispose: noop, ...actions }) as any;

/** What a desktop with nothing installed, playing or connected reports. */
const EMPTY = {
  apps: service({ apps: [], isMock: true }, { launch: noop }),
  audio: service({ volume: 0, muted: true, sinkName: '', isMock: true }, { setVolume: noop, stepVolume: noop, toggleMute: noop }),
  mpris: service(
    { title: '', artist: '', album: '', artUrl: '', status: 'Stopped', positionSec: 0, lengthSec: 0, playerName: '', isMock: true },
    { playPause: noop, next: noop, previous: noop, seek: noop },
  ),
  battery: service({ percentage: 0, status: 'Unknown', isPresent: false, isMock: true }),
  network: service({ connected: false, type: 'disconnected', interfaceName: '', ssid: '', strength: 0, isMock: true }),
  systemStats: service({ cpuPercent: 0, ramPercent: 0, ramUsedBytes: 0, ramTotalBytes: 0, isMock: true }),
};

const manyApps: AppEntry[] = Array.from({ length: 40 }, (_, i) => ({
  ...createAppsService({ mode: 'mock' }).store.get().apps[0]!,
  id: `app-${i}.desktop`,
  name: `App ${i}`,
}));
const MANY = { apps: service({ apps: manyApps, isMock: true }, { launch: noop }) };

const CASES: Record<string, [ReactElement, object?]> = {
  bar: [<DemoBar onToggleLauncher={noop} />],
  backdrop: [<DesktopBackdrop />],
  notifications: [<NotificationStack maxVisible={4} />],
  osd: [<OsdPopup forceVisible />],
  launcher: [launcher()],
  launcherClosed: [launcher({ open: false })],
  launcherQuery: [launcher({ initialQuery: 'sysmon' })],
  launcherNoMatch: [launcher({ initialQuery: 'zzzz' })],
  launcherNoApps: [launcher(), EMPTY],
  launcherManyApps: [launcher(), MANY],
  controlCenter: [<ControlCenter open onClose={noop} />],
  controlCenterClosed: [<ControlCenter open={false} onClose={noop} />],
  controlCenterEmpty: [<ControlCenter open onClose={noop} />, EMPTY],
  barEmpty: [<DemoBar onToggleLauncher={noop} />, EMPTY],
  powerMenu: [<PowerMenu open onClose={noop} />],
  powerMenuClosed: [<PowerMenu open={false} onClose={noop} />],
};

const out: Record<string, string> = {};
for (const [name, [element, services]] of Object.entries(CASES)) {
  out[name] = renderToString(
    <ShellServicesProvider mode="mock" services={services}>
      {element}
    </ShellServicesProvider>,
  );
}
console.log(JSON.stringify(out));
process.exit(0);
