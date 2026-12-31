// rs_event_t (72 bytes, little endian) -> typed events.

export const EVENT_SIZE = 72;

export interface Modifiers {
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
  super: boolean;
  capsLock: boolean;
}

/** x, y, width, height and deltas are logical pixels; times are compositor milliseconds. */
export type NativeEvent =
  /** The surface has a (new) size or scale and must be redrawn. */
  | { type: 'configure'; surfaceId: number; width: number; height: number }
  /** A requested frame callback fired: draw the next animation frame now. */
  | { type: 'frame'; surfaceId: number; time: number }
  /** The compositor removed the surface (e.g. its output was unplugged): destroy it. */
  | { type: 'closed'; surfaceId: number }
  | { type: 'pointer-enter'; surfaceId: number; x: number; y: number }
  | { type: 'pointer-leave'; surfaceId: number }
  | { type: 'pointer-motion'; surfaceId: number; x: number; y: number; time: number }
  | {
      type: 'pointer-button';
      surfaceId: number;
      x: number;
      y: number;
      /** DOM numbering: 0 left, 1 middle, 2 right, 3 back, 4 forward. */
      button: number;
      /** Linux evdev code, e.g. 0x110. */
      code: number;
      pressed: boolean;
      time: number;
    }
  /** Positive deltas scroll right / down. */
  | { type: 'pointer-axis'; surfaceId: number; deltaX: number; deltaY: number; time: number }
  | {
      type: 'key';
      surfaceId: number;
      pressed: boolean;
      repeat: boolean;
      /** X keysym. */
      keysym: number;
      /** Linux evdev keycode. */
      keycode: number;
      /** DOM-style name: 'a', 'A', 'Enter', 'ArrowLeft', ... */
      key: string;
      /** UTF-8 text to insert, '' for non-printing keys and releases. */
      text: string;
      modifiers: Modifiers;
      time: number;
    }
  | { type: 'keyboard-enter'; surfaceId: number }
  | { type: 'keyboard-leave'; surfaceId: number }
  /** Outputs were added, removed or reconfigured; not tied to a surface. */
  | { type: 'outputs-changed'; surfaceId: 0 }
  /** The session lock changed: locked, or refused / ended by the compositor ('finished'). */
  | { type: 'lock-state'; surfaceId: 0; state: LockState }
  /** A global shortcut (hyprland-global-shortcuts-v1) went down or up; index from registerGlobalShortcut. */
  | { type: 'shortcut'; surfaceId: 0; index: number; pressed: boolean };

export type LockState = 'none' | 'pending' | 'locked' | 'finished';
export const LOCK_STATES: readonly LockState[] = ['none', 'pending', 'locked', 'finished'];

const NAMED_KEYS: Record<number, string> = {
  0xff08: 'Backspace',
  0xff09: 'Tab',
  0xfe20: 'Tab', // ISO_Left_Tab, i.e. Shift+Tab
  0xff0d: 'Enter',
  0xff8d: 'Enter',
  0xff13: 'Pause',
  0xff14: 'ScrollLock',
  0xff1b: 'Escape',
  0xff50: 'Home',
  0xff51: 'ArrowLeft',
  0xff52: 'ArrowUp',
  0xff53: 'ArrowRight',
  0xff54: 'ArrowDown',
  0xff55: 'PageUp',
  0xff56: 'PageDown',
  0xff57: 'End',
  0xff61: 'PrintScreen',
  0xff63: 'Insert',
  0xff67: 'ContextMenu',
  0xff7f: 'NumLock',
  0xff95: 'Home',
  0xff96: 'ArrowLeft',
  0xff97: 'ArrowUp',
  0xff98: 'ArrowRight',
  0xff99: 'ArrowDown',
  0xff9a: 'PageUp',
  0xff9b: 'PageDown',
  0xff9c: 'End',
  0xff9e: 'Insert',
  0xff9f: 'Delete',
  0xffe1: 'Shift',
  0xffe2: 'Shift',
  0xffe3: 'Control',
  0xffe4: 'Control',
  0xffe5: 'CapsLock',
  0xffe7: 'Meta',
  0xffe8: 'Meta',
  0xffe9: 'Alt',
  0xffea: 'Alt',
  0xffeb: 'Meta',
  0xffec: 'Meta',
  0xfe03: 'AltGraph',
  0xffff: 'Delete',
  0x1008ff02: 'BrightnessUp',
  0x1008ff03: 'BrightnessDown',
  0x1008ff11: 'AudioVolumeDown',
  0x1008ff12: 'AudioVolumeMute',
  0x1008ff13: 'AudioVolumeUp',
  0x1008ff14: 'MediaPlayPause',
  0x1008ff16: 'MediaTrackPrevious',
  0x1008ff17: 'MediaTrackNext',
};

/** DOM-style key name for an X keysym ('Unidentified' when there is none). */
export function keyName(keysym: number): string {
  const named = NAMED_KEYS[keysym];
  if (named) return named;
  if (keysym >= 0xffbe && keysym <= 0xffd5) return `F${keysym - 0xffbd}`;
  if (keysym >= 0xffaa && keysym <= 0xffb9) return String.fromCharCode(keysym - 0xff80); // keypad
  if (keysym === 0xff80) return ' ';
  if (keysym === 0xffbd) return '=';
  if ((keysym >= 0x20 && keysym <= 0x7e) || (keysym >= 0xa0 && keysym <= 0xff)) {
    return String.fromCharCode(keysym);
  }
  if (keysym >= 0x01000100 && keysym <= 0x0110ffff) return String.fromCodePoint(keysym - 0x01000000);
  return 'Unidentified';
}

const BUTTONS: Record<number, number> = { 0x110: 0, 0x111: 2, 0x112: 1, 0x113: 3, 0x114: 4 };
const utf8 = new TextDecoder();

/** Returns null for an event type this version does not know. */
export function decodeEvent(bytes: Uint8Array): NativeEvent | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, EVENT_SIZE);
  const surfaceId = view.getInt32(4, true);
  const a = view.getInt32(8, true);
  const b = view.getInt32(12, true);
  const x = view.getFloat64(16, true);
  const y = view.getFloat64(24, true);
  const time = view.getUint32(32, true);
  switch (view.getInt32(0, true)) {
    case 1:
      return { type: 'configure', surfaceId, width: a, height: b };
    case 2:
      return { type: 'frame', surfaceId, time };
    case 3:
      return { type: 'closed', surfaceId };
    case 4:
      return { type: 'pointer-enter', surfaceId, x, y };
    case 5:
      return { type: 'pointer-leave', surfaceId };
    case 6:
      return { type: 'pointer-motion', surfaceId, x, y, time };
    case 7:
      return {
        type: 'pointer-button', surfaceId, x, y, button: BUTTONS[a] ?? a - 0x110, code: a, pressed: b !== 0, time,
      };
    case 8:
      return { type: 'pointer-axis', surfaceId, deltaX: x, deltaY: y, time };
    case 9: {
      const keysym = a >>> 0;
      const text = bytes.subarray(36, 68);
      const end = text.indexOf(0);
      return {
        type: 'key',
        surfaceId,
        pressed: b !== 0,
        repeat: y !== 0,
        keysym,
        keycode: view.getInt32(68, true),
        key: keyName(keysym),
        text: end === 0 ? '' : utf8.decode(end < 0 ? text : text.subarray(0, end)),
        modifiers: {
          shift: (x & 1) !== 0,
          ctrl: (x & 2) !== 0,
          alt: (x & 4) !== 0,
          super: (x & 8) !== 0,
          capsLock: (x & 16) !== 0,
        },
        time,
      };
    }
    case 10:
      return { type: 'keyboard-enter', surfaceId };
    case 11:
      return { type: 'keyboard-leave', surfaceId };
    case 12:
      return { type: 'outputs-changed', surfaceId: 0 };
    case 13:
      return { type: 'lock-state', surfaceId: 0, state: LOCK_STATES[a] ?? 'none' };
    case 14:
      return { type: 'shortcut', surfaceId: 0, index: a, pressed: b !== 0 };
    default:
      return null;
  }
}
