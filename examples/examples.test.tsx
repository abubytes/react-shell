// Renders every example through the DOM primitives, with no compositor involved.
import { afterEach, beforeAll, describe, expect, test } from 'bun:test';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PlatformProvider } from '@react-shell/core';
import { createNotificationService, setDefaultNotificationService, ShellServicesProvider } from '@react-shell/services';
import { Icon, Input, Pressable, ScrollView, Shell, Surface, Text, View } from '@react-shell/web';
import { MinimalBar } from './minimal-bar/src/bar.tsx';
import { MinimalLauncher } from './minimal-launcher/src/launcher.tsx';
import { NotificationToasts } from './notification-toast/src/toasts.tsx';

const dom = { Shell, Surface, View, Text, Pressable, Input, ScrollView, Icon };
const notifications = createNotificationService({ defaultTimeoutMs: 0 });

const render = (element: ReactNode) =>
  renderToStaticMarkup(
    <ShellServicesProvider mode="mock">
      <PlatformProvider primitives={dom as any}>{element}</PlatformProvider>
    </ShellServicesProvider>,
  );
const count = (html: string, text: string) => html.split(text).length - 1;

beforeAll(() => setDefaultNotificationService(notifications));
afterEach(() => notifications.dismissAll());

describe('examples render through @react-shell/web', () => {
  test('minimal-bar shows workspaces, clock and volume', () => {
    const html = render(<MinimalBar />);
    expect(html).toContain('data-exclusive-zone="40"');
    expect(count(html, 'data-shell-pressable')).toBe(6); // five workspaces and the volume
    expect(html).toMatch(/>\d\d:\d\d</);
    expect(html).toContain('data-shell-icon="volume"');
    expect(html).toContain('72%');
  });

  test('minimal-launcher lists apps and takes the keyboard', () => {
    const html = render(<MinimalLauncher onClose={() => {}} />);
    expect(html).toContain('data-keyboard-interactivity="exclusive"');
    expect(html).toContain('placeholder="Search apps"');
    expect(html).toContain('Terminal');
    expect(count(html, 'data-shell-pressable')).toBe(7);
  });

  test('notification-toast is hidden when empty', () => {
    expect(render(<NotificationToasts />)).toMatch(/data-shell-surface[^>]*display:none/);
  });

  test('notification-toast shows each notification', () => {
    notifications.push({ appName: 'Mail', summary: 'New message', body: 'See you at six' });
    notifications.push({ appName: 'Power', summary: 'Battery low', urgency: 'critical' });
    const html = render(<NotificationToasts />);
    expect(html).not.toMatch(/data-shell-surface[^>]*display:none/);
    expect(count(html, 'data-shell-pressable')).toBe(2);
    expect(html).toContain('See you at six');
    expect(html).toContain('border-rose-500');
  });
});
