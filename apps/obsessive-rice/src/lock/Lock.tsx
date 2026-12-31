// modules/lock/Lock.qml: while SessionLock.locked, one ext-session-lock surface per screen
// (layer "lock"); the largest screen (ties: lowest name) is the interactive one. Unmounting
// them all unlocks the session.
import { Surface, View } from '@react-shell/core';
import { useStore } from '@react-shell/services';
import { C } from '../theme.ts';
import { SessionLock, lockVersion } from '../rice/lock.ts';
import { LockSurface } from './LockSurface.tsx';

export function isPrimaryLockScreen(name: string, monitors: readonly { name: string; width: number; height: number }[]): boolean {
  let best = monitors.find((m) => m.name === name);
  if (!best) return true;
  for (const c of monitors) {
    const a = c.width * c.height, b = best.width * best.height;
    if (a > b || (a === b && c.name < best.name)) best = c;
  }
  return best.name === name;
}

export function Lock({ monitors, isInfoScreen }: { monitors: readonly { name: string; width: number; height: number }[]; isInfoScreen: (w: number, h: number) => boolean }) {
  const locked = useStore(lockVersion, () => !!SessionLock.locked);
  if (!locked) return null;
  return (
    <>
      {monitors.map((m) => (
        <Surface key={`lock-${m.name}`} output={m.name} namespace="quickshell:lock" layer="lock" keyboardInteractivity="exclusive">
          <View style={{ flex: 1, backgroundColor: C.base }}>
            <LockSurface output={m.name} width={m.width} height={m.height} interactive={isPrimaryLockScreen(m.name, monitors)} infoScreen={isInfoScreen(m.width, m.height)} />
          </View>
        </Surface>
      ))}
    </>
  );
}
