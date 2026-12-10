#!/usr/bin/env bun
import { renderShell } from '@react-shell/core';
import { getDefaultNotificationService } from '../../../packages/services/src/notifications.ts';
import { DemoShell } from './DemoShell.tsx';
import { capturesNotifications } from './options.ts';

function parseCli(argv: string[]) {
  const flags = new Set<string>();
  const options = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    if (eq > 0) {
      options.set(arg.slice(2, eq), arg.slice(eq + 1));
      continue;
    }
    const name = arg.slice(2);
    const next = argv[i + 1];
    if (next != null && !next.startsWith('--')) {
      options.set(name, next);
      i += 1;
    } else {
      flags.add(name);
    }
  }
  return { flags, options };
}

const { flags, options } = parseCli(process.argv.slice(2));

const openLauncher = flags.has('open-launcher');
const initialQuery = options.get('query');
const demoNotifications = flags.has('demo-notifications');
const hotReload = flags.has('hot-reload');
const durationMs = options.has('duration') ? Number(options.get('duration')) : undefined;

const notifications = getDefaultNotificationService();

await notifications.startControlSocket();
if (capturesNotifications(flags, process.env)) void notifications.startDbusMonitor().catch(() => {});

let stopped = false;

const handle = renderShell(
  <DemoShell
    initialLauncherOpen={openLauncher}
    initialLauncherQuery={initialQuery}
    initialNotifications={demoNotifications}
  />,
  { hotReload },
);

function shutdown(): void {
  if (stopped) return;
  stopped = true;
  notifications.stop();
  handle.destroy();
}

process.on('SIGINT', () => {
  shutdown();
  process.exit(0);
});

process.on('SIGTERM', () => {
  shutdown();
  process.exit(0);
});

if (durationMs != null && Number.isFinite(durationMs) && durationMs > 0) {
  setTimeout(() => {
    shutdown();
    process.exit(0);
  }, durationMs).unref?.();
}