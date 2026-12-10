// Blocks in poll() on the Wayland fd so the main thread does not have to. It
// only ever waits; all reading and dispatching happens on the main thread.
import { dlopen } from 'bun:ffi';

declare const self: {
  onmessage: ((event: MessageEvent) => void) | null;
  postMessage(message: number): void;
};

self.onmessage = ({ data }: MessageEvent) => {
  const { library, fd, wakeFd, shared } = data as {
    library: string; fd: number; wakeFd: number; shared: SharedArrayBuffer;
  };
  const { symbols } = dlopen(library, {
    rs_fd_wait: { args: ['i32', 'i32'], returns: 'i32' },
  });
  /** [0]: 1 while the main thread has yet to handle our last message. [1]: stop. */
  const state = new Int32Array(shared);
  for (;;) {
    const result = symbols.rs_fd_wait(fd, wakeFd);
    if (result !== 1 || Atomics.load(state, 1)) break;
    Atomics.store(state, 0, 1);
    self.postMessage(1);
    Atomics.wait(state, 0, 1);
  }
  self.postMessage(0); // the fds are no longer in use
};
