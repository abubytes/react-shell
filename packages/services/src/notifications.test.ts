import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createDbusNotifyParser,
  createNotificationService,
  getDefaultNotificationService,
  setDefaultNotificationService,
  type NotificationService,
} from './notifications.ts';

function sample(
  overrides: Partial<Parameters<NotificationService['push']>[0]> = {},
) {
  return {
    appName: 'test-app',
    summary: 'Hello',
    body: 'World',
    ...overrides,
  };
}

describe('createNotificationService', () => {
  let service: NotificationService;

  afterEach(() => {
    service?.stop();
  });

  test('push assigns monotonic ids and fields', () => {
    service = createNotificationService();
    const item = service.push(sample({ urgency: 'low' }));
    expect(item.id).toBe(1);
    expect(item.appName).toBe('test-app');
    expect(item.summary).toBe('Hello');
    expect(item.body).toBe('World');
    expect(item.urgency).toBe('low');
    expect(item.timeoutMs).toBe(5000);
    expect(service.getSnapshot()).toEqual([item]);
  });

  test('critical notifications default to sticky unless timeoutMs set', () => {
    service = createNotificationService();
    const sticky = service.push(sample({ urgency: 'critical' }));
    const timed = service.push(
      sample({ urgency: 'critical', summary: 'Timed', timeoutMs: 100 }),
    );
    expect(sticky.timeoutMs).toBe(0);
    expect(timed.timeoutMs).toBe(100);
  });

  test('replacesId updates notification in place', () => {
    service = createNotificationService();
    const first = service.push(sample({ summary: 'Downloading' }));
    const updated = service.push(
      sample({
        summary: 'Downloading 50%',
        replacesId: first.id,
        progress: 50,
      }),
    );
    expect(updated.id).toBe(first.id);
    expect(updated.summary).toBe('Downloading 50%');
    expect(updated.progress).toBe(50);
    expect(updated.timestamp).toBe(first.timestamp);
    expect(service.getSnapshot()).toHaveLength(1);
  });

  test('dismiss removes a single notification', () => {
    service = createNotificationService();
    const a = service.push(sample({ summary: 'A' }));
    service.push(sample({ summary: 'B' }));
    service.dismiss(a.id);
    expect(service.getSnapshot().map((n) => n.summary)).toEqual(['B']);
  });

  test('dismissAll clears notifications', () => {
    service = createNotificationService();
    service.push(sample());
    service.push(sample({ summary: 'Two' }));
    service.dismissAll();
    expect(service.getSnapshot()).toEqual([]);
  });

  test('maxVisible evicts oldest notifications', () => {
    service = createNotificationService({ maxVisible: 2 });
    service.push(sample({ summary: 'one' }));
    service.push(sample({ summary: 'two' }));
    service.push(sample({ summary: 'three' }));
    expect(service.getSnapshot().map((n) => n.summary)).toEqual([
      'two',
      'three',
    ]);
  });

  test('auto-dismiss fires after timeoutMs', async () => {
    service = createNotificationService();
    service.push(sample({ timeoutMs: 40 }));
    expect(service.getSnapshot()).toHaveLength(1);
    await Bun.sleep(80);
    expect(service.getSnapshot()).toHaveLength(0);
  });

  test('manual dismiss cancels auto-dismiss timer', async () => {
    service = createNotificationService();
    const item = service.push(sample({ timeoutMs: 200 }));
    service.dismiss(item.id);
    await Bun.sleep(250);
    expect(service.getSnapshot()).toHaveLength(0);
  });

  test('invokeAction dispatches to registered handlers', () => {
    service = createNotificationService();
    const item = service.push(
      sample({
        actions: [{ key: 'open', label: 'Open' }],
      }),
    );
    const calls: Array<[number, string]> = [];
    const unsubscribe = service.onAction((id, key) => {
      calls.push([id, key]);
    });
    service.invokeAction(item.id, 'open');
    service.invokeAction(item.id, 'missing');
    service.invokeAction(999, 'open');
    unsubscribe();
    expect(calls).toEqual([[item.id, 'open']]);
  });

  test('subscribe notifies listeners on changes', () => {
    service = createNotificationService();
    let count = 0;
    const unsubscribe = service.subscribe(() => {
      count += 1;
    });
    service.push(sample());
    service.dismissAll();
    unsubscribe();
    expect(count).toBe(2);
  });

  test('stop tears down timers and socket without dangling state', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'notify-stop-'));
    const socketPath = join(dir, 'notify.sock');
    service = createNotificationService();
    service.push(sample({ timeoutMs: 500 }));
    const path = await service.startControlSocket(socketPath);
    expect(path).toBe(socketPath);
    service.stop();
    await Bun.sleep(600);
    expect(service.getSnapshot()).toEqual([]);
    rmSync(dir, { recursive: true, force: true });
  });

  test('control socket round-trip notify list dismiss', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'notify-sock-'));
    const socketPath = join(dir, 'notify.sock');
    service = createNotificationService();
    await service.startControlSocket(socketPath);

    const send = (payload: Record<string, unknown>) =>
      new Promise<Record<string, unknown>>((resolve, reject) => {
        const client = connect(socketPath);
        let buffer = '';
        client.setEncoding('utf8');
        client.on('data', (chunk) => {
          buffer += chunk;
          if (buffer.includes('\n')) {
            client.end();
            resolve(JSON.parse(buffer.trim()) as Record<string, unknown>);
          }
        });
        client.on('error', reject);
        client.write(`${JSON.stringify(payload)}\n`);
      });

    const notifyRes = await send({
      cmd: 'notify',
      appName: 'cli',
      summary: 'From socket',
      body: 'Body',
      urgency: 'normal',
      timeoutMs: 0,
    });
    expect(notifyRes.ok).toBe(true);
    expect(notifyRes.id).toBe(1);

    const listRes = await send({ cmd: 'list' });
    expect(listRes.ok).toBe(true);
    const items = listRes.items as Array<{ summary: string }>;
    expect(items).toHaveLength(1);
    expect(items[0]!.summary).toBe('From socket');

    const dismissRes = await send({ cmd: 'dismiss', id: 1 });
    expect(dismissRes.ok).toBe(true);
    expect(service.getSnapshot()).toHaveLength(0);

    const clearRes = await send({ cmd: 'clear' });
    expect(clearRes.ok).toBe(true);

    rmSync(dir, { recursive: true, force: true });
  });

  test('getDefaultNotificationService singleton can be replaced', () => {
    const custom = createNotificationService();
    setDefaultNotificationService(custom);
    expect(getDefaultNotificationService()).toBe(custom);
    custom.stop();
    setDefaultNotificationService(createNotificationService());
    getDefaultNotificationService().stop();
  });
});

describe('dbus-monitor output', () => {
  // Captured from dbus-monitor 1.14.
  const OUTPUT = `signal time=1796938840.000134 sender=org.freedesktop.DBus -> destination=:1.0 serial=2 path=/org/freedesktop/DBus; interface=org.freedesktop.DBus; member=NameAcquired
   string ":1.0"
method call time=1796938841.009032 sender=:1.1 -> destination=org.freedesktop.Notifications serial=2 path=/org/freedesktop/Notifications; interface=org.freedesktop.Notifications; member=Notify
   string "my "app" \\x"
   uint32 7
   string "mail"
   string "Sum: mary"
   string "line one
line "two"
   int32 3
   string "fake"\ttab é"
   array [
      string "ok"
      string "OK"
   ]
   array [
      dict entry(
         string "urgency"
         variant             byte 2
      )
      dict entry(
         string "image-data"
         variant             struct {
               int32 1
               array of bytes [
                  ff 00 12 34 56 78 9a bc de f0 11 22 33 44 55 66
                  ff 00
               ]
            }
      )
      dict entry(
         string "value"
         variant             int32 40
      )
   ]
   int32 5000
method return time=1796938841.01 sender=:1.2 -> destination=:1.1 serial=3 reply_serial=2
   uint32 1
method call time=1796938841.085671 sender=:1.4 -> destination=org.freedesktop.Notifications serial=3 path=/org/freedesktop/Notifications; interface=org.freedesktop.Notifications; member=Notify
   string "notify-send"
   uint32 0
   string ""
   string "Hi"
   string ""
   array [
   ]
   array [
      dict entry(
         string "urgency"
         variant             byte 1
      )
   ]
   int32 -1
`;

  test('yields the notifications in it', () => {
    const parse = createDbusNotifyParser();
    expect(OUTPUT.split('\n').map(parse).filter((n) => n !== null)).toEqual([
      {
        appName: 'my "app" \\x',
        summary: 'Sum: mary',
        body: 'line one\nline "two"\n   int32 3\n   string "fake"\ttab é',
        urgency: 'critical',
        timeoutMs: 5000,
        progress: 40,
      },
      { appName: 'notify-send', summary: 'Hi', body: '', urgency: 'normal', timeoutMs: undefined, progress: undefined },
    ]);
  });

  test('recovers from a message that is cut off', () => {
    const parse = createDbusNotifyParser();
    const lines = OUTPUT.split('\n');
    expect([...lines.slice(0, 10), ...lines].map(parse).filter((n) => n !== null)).toHaveLength(2);
  });
});
