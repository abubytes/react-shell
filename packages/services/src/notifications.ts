import { useCallback, useSyncExternalStore } from 'react';

export type NotificationUrgency = 'low' | 'normal' | 'critical';

export interface NotificationAction {
  key: string;
  label: string;
}

export interface NotificationItem {
  id: number;
  appName: string;
  summary: string;
  body: string;
  icon?: string;
  urgency: NotificationUrgency;
  timeoutMs: number;
  timestamp: number;
  actions?: NotificationAction[];
  progress?: number;
}

export interface PushNotificationInput {
  appName: string;
  summary: string;
  body?: string;
  icon?: string;
  urgency?: NotificationUrgency;
  timeoutMs?: number;
  replacesId?: number;
  actions?: NotificationAction[];
  progress?: number;
}

export interface NotificationService {
  getSnapshot(): NotificationItem[];
  subscribe(listener: () => void): () => void;
  push(input: PushNotificationInput): NotificationItem;
  dismiss(id: number): void;
  dismissAll(): void;
  invokeAction(id: number, actionKey: string): void;
  onAction(handler: (id: number, actionKey: string) => void): () => void;
  startControlSocket(socketPath?: string): Promise<string>;
  startDbusMonitor(): Promise<boolean>;
  stop(): void;
}

export interface CreateNotificationServiceOptions {
  maxVisible?: number;
  defaultTimeoutMs?: number;
  initialItems?: PushNotificationInput[];
}

declare const Bun:
  | {
      listen: (options: Record<string, unknown>) => { stop: () => void; port?: number };
      connect: (options: Record<string, unknown>) => Promise<{
        write: (data: string | Uint8Array) => number;
        end: () => void;
        readable: ReadableStream<Uint8Array>;
      }>;
      spawn: (
        cmd: string[],
        options?: Record<string, unknown>,
      ) => {
        pid: number;
        stdout: ReadableStream<Uint8Array>;
        stderr: ReadableStream<Uint8Array>;
        kill: (signal?: number) => void;
        exited: Promise<number>;
      };
      file: (path: string) => { exists: () => boolean };
    }
  | undefined;

function resolveTimeoutMs(
  input: PushNotificationInput,
  defaultTimeoutMs: number,
): number {
  if (input.timeoutMs !== undefined) {
    return input.timeoutMs;
  }
  if ((input.urgency ?? 'normal') === 'critical') {
    return 0;
  }
  return defaultTimeoutMs;
}

function inputToItem(
  id: number,
  input: PushNotificationInput,
  defaultTimeoutMs: number,
  timestamp = Date.now(),
): NotificationItem {
  return {
    id,
    appName: input.appName,
    summary: input.summary,
    body: input.body ?? '',
    icon: input.icon,
    urgency: input.urgency ?? 'normal',
    timeoutMs: resolveTimeoutMs(input, defaultTimeoutMs),
    timestamp,
    actions: input.actions,
    progress: input.progress,
  };
}

const NOTIFY_CALL = new RegExp(
  [
    '^string "([^]*?)"', // app name
    'uint32 (\\d+)', // replaces id
    'string "([^]*?)"', // icon
    'string "([^]*?)"', // summary
    // dbus-monitor doesn't escape quotes, so the text ends where the actions begin.
    'string "([^]*?)"',
    'array \\[\\n([^]*?)   \\]', // actions
    'array \\[\\n([^]*?)   \\]', // hints
    'int32 (-?\\d+)$', // timeout
  ].join('\\n   '),
);
const MAX_MESSAGE = 1 << 18;

/**
 * Reads `dbus-monitor` output line by line; returns a notification on the line
 * that completes one. Each argument of the call is on a line of its own, or on
 * several: strings contain raw newlines, and containers span lines.
 *
 * Left out, because only the notification daemon could honor them: actions and
 * which notification this one replaces.
 */
export function createDbusNotifyParser(): (line: string) => PushNotificationInput | null {
  let body: string | null = null;
  return (line) => {
    if (/^(method call|method return|signal|error) time=/.test(line)) {
      body = line.startsWith('method call') && /; member=Notify$/.test(line) ? '' : null;
      return null;
    }
    if (body === null) return null;
    // Image data, as hex.
    if (/^\s+([0-9a-f]{2} )+[0-9a-f]{2}\s*$/.test(line)) return null;
    body += (body ? '\n' : '') + line;
    if (body.length > MAX_MESSAGE) body = null;
    // The timeout is the last argument.
    if (body === null || !/^   int32 -?\d+$/.test(line)) return null;

    const match = NOTIFY_CALL.exec(body.trimStart());
    if (!match) return null;
    body = null;
    const [, appName = '', , , summary = '', text = '', , hints = '', timeout] = match;
    const hint = (name: string, type: string) =>
      new RegExp(`string "${name}"\\n\\s+variant\\s+${type} (-?\\d+)`).exec(hints)?.[1];
    const urgency = hint('urgency', 'byte');
    const progress = hint('value', 'u?int32');
    return {
      appName: appName || 'unknown',
      summary,
      body: text,
      urgency: urgency === '0' ? 'low' : urgency === '2' ? 'critical' : 'normal',
      // -1 leaves it to us.
      timeoutMs: Number(timeout) >= 0 ? Number(timeout) : undefined,
      progress: progress === undefined ? undefined : Number(progress),
    };
  };
}

export function createNotificationService(
  options: CreateNotificationServiceOptions = {},
): NotificationService {
  const maxVisible = options.maxVisible ?? Number.POSITIVE_INFINITY;
  const defaultTimeoutMs = options.defaultTimeoutMs ?? 5000;

  let items: NotificationItem[] = [];
  let nextId = 1;
  const listeners = new Set<() => void>();
  const actionHandlers = new Set<(id: number, actionKey: string) => void>();
  const dismissTimers = new Map<number, ReturnType<typeof setTimeout>>();

  let socketServer: { stop: () => void } | null = null;
  let activeSocketPath: string | null = null;
  let dbusProcess: { kill: (signal?: number) => void } | null = null;
  let stopped = false;

  const emit = () => {
    for (const listener of listeners) {
      listener();
    }
  };

  const clearTimer = (id: number) => {
    const timer = dismissTimers.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      dismissTimers.delete(id);
    }
  };

  const clearAllTimers = () => {
    for (const id of dismissTimers.keys()) {
      clearTimer(id);
    }
  };

  const scheduleAutoDismiss = (item: NotificationItem) => {
    clearTimer(item.id);
    if (item.timeoutMs > 0 && !stopped) {
      const timer = setTimeout(() => {
        dismissTimers.delete(item.id);
        dismiss(item.id);
      }, item.timeoutMs);
      dismissTimers.set(item.id, timer);
    }
  };

  const enforceMaxVisible = () => {
    if (items.length > maxVisible) {
      const overflow = items.length - maxVisible;
      const removed = items.slice(0, overflow);
      for (const item of removed) {
        clearTimer(item.id);
      }
      items = items.slice(overflow);
    }
  };

  const getSnapshot = (): NotificationItem[] => items;

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const dismiss = (id: number): void => {
    const index = items.findIndex((item) => item.id === id);
    if (index === -1) {
      return;
    }
    clearTimer(id);
    items = items.filter((item) => item.id !== id);
    emit();
  };

  const dismissAll = (): void => {
    clearAllTimers();
    if (items.length === 0) {
      return;
    }
    items = [];
    emit();
  };

  const push = (input: PushNotificationInput): NotificationItem => {
    if (stopped) {
      throw new Error('NotificationService is stopped');
    }

    if (input.replacesId !== undefined) {
      const existingIndex = items.findIndex(
        (item) => item.id === input.replacesId,
      );
      if (existingIndex !== -1) {
        const previous = items[existingIndex]!;
        clearTimer(previous.id);
        const updated = inputToItem(
          previous.id,
          input,
          defaultTimeoutMs,
          previous.timestamp,
        );
        items = [
          ...items.slice(0, existingIndex),
          updated,
          ...items.slice(existingIndex + 1),
        ];
        scheduleAutoDismiss(updated);
        emit();
        return updated;
      }
    }

    const item = inputToItem(nextId++, input, defaultTimeoutMs);
    items = [...items, item];
    enforceMaxVisible();
    scheduleAutoDismiss(item);
    emit();
    return item;
  };

  const invokeAction = (id: number, actionKey: string): void => {
    const item = items.find((n) => n.id === id);
    if (!item) {
      return;
    }
    const hasAction = item.actions?.some((a) => a.key === actionKey);
    if (!hasAction) {
      return;
    }
    for (const handler of actionHandlers) {
      handler(id, actionKey);
    }
  };

  const onAction = (
    handler: (id: number, actionKey: string) => void,
  ): (() => void) => {
    actionHandlers.add(handler);
    return () => {
      actionHandlers.delete(handler);
    };
  };

  const unlinkSyncSafe = async (path: string) => {
    if (typeof Bun === 'undefined') {
      return;
    }
    try {
      const fs = await import('node:fs');
      if (fs.existsSync(path)) {
        fs.unlinkSync(path);
      }
    } catch {
      // stale socket removal is best-effort
    }
  };

  const handleControlLine = (line: string): string => {
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(line) as Record<string, unknown>;
    } catch {
      return JSON.stringify({ ok: false, error: 'invalid_json' }) + '\n';
    }

    const cmd = message.cmd;
    if (cmd === 'notify') {
      const item = push({
        appName: String(message.appName ?? ''),
        summary: String(message.summary ?? ''),
        body: message.body !== undefined ? String(message.body) : undefined,
        icon: message.icon !== undefined ? String(message.icon) : undefined,
        urgency: message.urgency as NotificationUrgency | undefined,
        timeoutMs:
          message.timeoutMs !== undefined
            ? Number(message.timeoutMs)
            : undefined,
        replacesId:
          message.replacesId !== undefined
            ? Number(message.replacesId)
            : undefined,
        actions: message.actions as NotificationAction[] | undefined,
        progress:
          message.progress !== undefined ? Number(message.progress) : undefined,
      });
      return JSON.stringify({ ok: true, id: item.id }) + '\n';
    }
    if (cmd === 'dismiss') {
      dismiss(Number(message.id));
      return JSON.stringify({ ok: true }) + '\n';
    }
    if (cmd === 'clear') {
      dismissAll();
      return JSON.stringify({ ok: true }) + '\n';
    }
    if (cmd === 'list') {
      return JSON.stringify({ ok: true, items: getSnapshot() }) + '\n';
    }
    return JSON.stringify({ ok: false, error: 'unknown_cmd' }) + '\n';
  };

  const startControlSocket = async (socketPath?: string): Promise<string> => {
    if (typeof Bun === 'undefined') {
      return '';
    }
    if (socketServer) {
      return activeSocketPath ?? '';
    }

    const runtimeDir =
      typeof process !== 'undefined' && process.env?.XDG_RUNTIME_DIR
        ? process.env.XDG_RUNTIME_DIR
        : '/tmp';
    const path = socketPath ?? `${runtimeDir}/react-shell-notify.sock`;

    await unlinkSyncSafe(path);

    const lineBuffers = new WeakMap<object, string>();

    socketServer = Bun.listen({
      unix: path,
      socket: {
        open() {},
        data(socket: { write(chunk: string | Uint8Array): unknown }, data: string | Uint8Array | ArrayBufferView) {
          const key = socket as object;
          const prev = lineBuffers.get(key) ?? '';
          const chunk = typeof data === 'string' ? data : new TextDecoder().decode(data as Uint8Array);
          const combined = prev + chunk;
          const lines = combined.split('\n');
          const incomplete = lines.pop() ?? '';
          lineBuffers.set(key, incomplete);
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) {
              continue;
            }
            const response = handleControlLine(trimmed);
            socket.write(response);
          }
        },
      },
    });

    activeSocketPath = path;
    return path;
  };

  const startDbusMonitor = async (): Promise<boolean> => {
    if (typeof Bun === 'undefined') {
      return false;
    }
    if (dbusProcess) {
      return true;
    }
    try {
      const proc = Bun.spawn(
        [
          'dbus-monitor',
          '--session',
          "interface='org.freedesktop.Notifications',member='Notify'",
        ],
        {
          stdout: 'pipe',
          stderr: 'ignore',
        },
      );
      dbusProcess = proc;

      void (async () => {
        const reader = proc.stdout.getReader();
        const decoder = new TextDecoder();
        const parse = createDbusNotifyParser();
        let buffer = '';
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) {
              break;
            }
            buffer += decoder.decode(value, { stream: true });
            const parts = buffer.split('\n');
            buffer = parts.pop() ?? '';
            for (const part of parts) {
              const parsed = parse(part);
              if (parsed && !stopped) push(parsed);
            }
          }
        } catch {
          // monitor ended
        }
        if (dbusProcess === proc) dbusProcess = null;
      })();

      return true;
    } catch {
      dbusProcess = null;
      return false;
    }
  };

  const stop = (): void => {
    stopped = true;
    clearAllTimers();
    dismissAll();
    listeners.clear();
    actionHandlers.clear();

    if (socketServer) {
      try {
        socketServer.stop();
      } catch {
        // ignore
      }
      socketServer = null;
      if (activeSocketPath) {
        void unlinkSyncSafe(activeSocketPath);
        activeSocketPath = null;
      }
    }

    if (dbusProcess) {
      try {
        dbusProcess.kill();
      } catch {
        // ignore
      }
      dbusProcess = null;
    }
  };

  if (options.initialItems) {
    for (const initial of options.initialItems) {
      push(initial);
    }
  }

  return {
    getSnapshot,
    subscribe,
    push,
    dismiss,
    dismissAll,
    invokeAction,
    onAction,
    startControlSocket,
    startDbusMonitor,
    stop,
  };
}

let defaultNotificationService: NotificationService | null = null;

export function getDefaultNotificationService(): NotificationService {
  if (!defaultNotificationService) {
    defaultNotificationService = createNotificationService();
  }
  return defaultNotificationService;
}

export function setDefaultNotificationService(
  service: NotificationService,
): void {
  defaultNotificationService = service;
}

export function useNotifications(service?: NotificationService) {
  const active = service ?? getDefaultNotificationService();

  const notifications = useSyncExternalStore(
    active.subscribe,
    active.getSnapshot,
    active.getSnapshot,
  );

  const push = useCallback(
    (input: PushNotificationInput) => active.push(input),
    [active],
  );
  const dismiss = useCallback((id: number) => active.dismiss(id), [active]);
  const dismissAll = useCallback(() => active.dismissAll(), [active]);
  const invokeAction = useCallback(
    (id: number, key: string) => active.invokeAction(id, key),
    [active],
  );

  return {
    notifications,
    push,
    dismiss,
    dismissAll,
    invokeAction,
  };
}