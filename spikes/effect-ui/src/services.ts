// packages/services as Effect services. Type-only imports, so this stays
// independent of how a service instance is made.
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Queue from 'effect/Queue';
import * as Stream from 'effect/Stream';
import type { AudioService, ReadableStore } from '../../../packages/services/src/types.ts';

/**
 * A store as a Stream: the current state, then every change. Subscribing is what
 * starts a store's sockets, and the Stream's scope unsubscribes.
 */
export const changes = <T>(store: ReadableStore<T>): Stream.Stream<T> =>
  Stream.callback<T>(
    (queue) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          const unsubscribe = store.subscribe(() => Queue.offerUnsafe(queue, store.get()));
          Queue.offerUnsafe(queue, store.get());
          return unsubscribe;
        }),
        (unsubscribe) => Effect.sync(unsubscribe),
      ),
    // Only the newest state matters.
    { bufferSize: 1, strategy: 'sliding' },
  );

export class Audio extends Context.Service<Audio, AudioService>()('@react-shell/Audio') {}
