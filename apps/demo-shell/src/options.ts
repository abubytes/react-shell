/**
 * Whether to also show the notifications other programs send. Off unless asked for: they are
 * private, and the shell's screen ends up in screenshots and recordings.
 */
export function capturesNotifications(flags: ReadonlySet<string>, env: Record<string, string | undefined>): boolean {
  return flags.has('dbus-notifications') || env.REACT_SHELL_DBUS_NOTIFICATIONS === '1';
}
