// services/Popups.qml + popups/queue.mjs: one pop-up at a time. A card asks for a
// turn and shows while it is `current`; an alarm (urgent) goes before everything.
import { createStore } from '@react-shell/services';
import { ipcHandler } from './ipc.ts';

const URGENT = 'alarm';
const state = createStore({ queue: [] as string[], urgent: false, current: '' });
const recompute = (queue: string[], urgent: boolean) => ({ queue, urgent, current: urgent ? URGENT : queue[0] ?? '' });

export const popups = Object.assign(state, {
  request(key: string) {
    const { queue, urgent } = state.get();
    if (!key || queue.includes(key)) return;
    state.set(recompute([...queue, key], urgent));
  },
  release(key: string) {
    const { queue, urgent } = state.get();
    if (!queue.includes(key)) return;
    state.set(recompute(queue.filter((k) => k !== key), urgent));
  },
  setUrgent(urgent: boolean) {
    const { queue } = state.get();
    if (urgent !== state.get().urgent) state.set(recompute(queue, urgent));
  },
});

ipcHandler('popups', { status: () => { const s = state.get(); return JSON.stringify({ current: s.current, urgent: s.urgent, queue: s.queue }); } });
