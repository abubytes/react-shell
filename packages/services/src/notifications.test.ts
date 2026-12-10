import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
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