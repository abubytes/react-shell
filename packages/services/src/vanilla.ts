/**
 * The services without React, as `@react-shell/services/vanilla`. Each has a `store` to read and
 * subscribe to, which runs what it needs only while something is subscribed.
 */
export * from './types.ts';
export { createStore, type Store } from './store.ts';
export { detectServiceMode, every, onWallClock, delay, type SystemIO } from './runtime.ts';
export * from './hyprland.ts';
export * from './audio.ts';
export * from './mpris.ts';
export * from './system.ts';
export * from './icons.ts';
export {
  createNotificationService,
  getDefaultNotificationService,
  setDefaultNotificationService,
  type NotificationItem,
  type NotificationService,
  type NotificationUrgency,
} from './notifications.ts';
