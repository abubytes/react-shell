import { expect, test } from 'bun:test';
import { capturesNotifications } from './options.ts';

test("other programs' notifications are captured only on request", () => {
  expect(capturesNotifications(new Set(), {})).toBe(false);
  for (const value of ['', '0', 'false']) {
    expect(capturesNotifications(new Set(), { REACT_SHELL_DBUS_NOTIFICATIONS: value })).toBe(false);
  }
  expect(capturesNotifications(new Set(), { REACT_SHELL_DBUS_NOTIFICATIONS: '1' })).toBe(true);
  expect(capturesNotifications(new Set(['dbus-notifications']), {})).toBe(true);
});
