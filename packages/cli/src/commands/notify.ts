import { existsSync } from 'node:fs';
import { createConnection } from 'node:net';
import { integer, oneOf, UsageError, type ParsedCommand } from '../args.ts';

export interface ControlReply {
  ok: boolean;
  id?: number;
  error?: string;
  items?: unknown[];
}

/** Where a running shell's NotificationService listens, or null. */
export function findNotifySocket(env: Record<string, string | undefined> = process.env): string | null {
  // The service falls back to /tmp when XDG_RUNTIME_DIR is unset.
  const dirs = [env.XDG_RUNTIME_DIR, `/run/user/${process.getuid?.() ?? 1000}`, '/tmp'];
  return dirs.filter((dir) => dir).map((dir) => `${dir}/react-shell-notify.sock`).find(existsSync) ?? null;
}

/** Sends one line of JSON to the control socket and resolves with the one-line reply. */
export function sendControlMessage(socketPath: string, message: object, timeoutMs = 3000): Promise<ControlReply> {
  return new Promise((resolve, reject) => {
    const socket = createConnection(socketPath);
    let reply = '';
    const settle = (action: () => void) => {
      clearTimeout(timer);
      socket.destroy();
      action();
    };
    const timer = setTimeout(() => settle(() => reject(new Error(`no reply from ${socketPath}`))), timeoutMs);
    socket.setEncoding('utf8');
    socket.on('connect', () => socket.write(`${JSON.stringify(message)}\n`));
    socket.on('error', (error) => settle(() => reject(new Error(`cannot reach ${socketPath}: ${error.message}`))));
    socket.on('close', () => settle(() => reject(new Error(`${socketPath} closed without replying`))));
    socket.on('data', (chunk) => {
      reply += chunk;
      const end = reply.indexOf('\n');
      if (end < 0) return;
      settle(() => {
        try {
          resolve(JSON.parse(reply.slice(0, end)) as ControlReply);
        } catch {
          reject(new Error(`bad reply from ${socketPath}: ${reply.slice(0, end)}`));
        }
      });
    });
  });
}

/** @throws UsageError */
export function buildNotifyMessage(positionals: string[], values: ParsedCommand['values']): Record<string, unknown> {
  const actions = (values.action as string[] | undefined)?.map((spec) => {
    const eq = spec.indexOf('=');
    if (eq < 1 || eq === spec.length - 1) throw new UsageError(`--action must look like key=label, got "${spec}"`);
    return { key: spec.slice(0, eq), label: spec.slice(eq + 1) };
  });
  const message = {
    cmd: 'notify',
    appName: values.app,
    summary: positionals[0],
    body: positionals[1],
    urgency: oneOf('urgency', values.urgency, ['low', 'normal', 'critical']),
    icon: values.icon,
    timeoutMs: values.timeout === undefined ? undefined : integer('timeout', values.timeout),
    progress: values.progress === undefined ? undefined : integer('progress', values.progress, 0, 100),
    actions,
  };
  return Object.fromEntries(Object.entries(message).filter(([, value]) => value !== undefined));
}

export async function notify({ positionals, values }: ParsedCommand): Promise<number> {
  const message = buildNotifyMessage(positionals, values);
  const socket = (values.socket as string | undefined) ?? findNotifySocket();
  if (!socket) throw new Error('no shell is listening for notifications (react-shell-notify.sock not found)');
  const reply = await sendControlMessage(socket, message);
  if (!reply.ok) throw new Error(`the shell refused the notification: ${reply.error ?? 'unknown error'}`);
  console.log(`sent notification ${reply.id} via ${socket}`);
  return 0;
}
