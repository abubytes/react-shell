import type * as Component from '@effect/ui/Component';
import * as Html from '@effect/ui/html/Html';
import * as Renderer from '@effect/ui/Renderer';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Layer from 'effect/Layer';
import { makeShellHost, type ShellHostOptions } from './shell-host.ts';

export interface MountOptions extends ShellHostOptions {
  /** Every service the component needs. */
  readonly layer?: Layer.Layer<any, never, never> | undefined;
  readonly onEmit?: ((event: any) => void) | undefined;
}

export interface Mounted {
  setProps(props: any): void;
  /** Interrupts everything the component runs and removes its nodes. */
  unmount(): Promise<void>;
}

/** Mounts an Effect UI component on a scene node. */
export function mountOnScene(component: Component.Any, props: any, options: MountOptions): Mounted {
  const shell = makeShellHost(options);
  let root: Renderer.Root<any, any, any> | undefined;
  let pending: { props: any } | undefined;
  const program = Effect.scoped(
    Effect.gen(function* () {
      root = yield* Renderer.mount(component as any, props, shell.root, { head: false, onEmit: options.onEmit }) as Effect.Effect<any>;
      if (pending) root!.setProps(pending.props);
      return yield* Effect.never;
    }),
  ).pipe(
    Effect.provide(Layer.mergeAll(Renderer.layer(shell.host), Layer.succeed(Html.Host, shell.htmlHost), options.layer ?? Layer.empty)),
  );
  const fiber = Effect.runFork(program as Effect.Effect<never>);
  return {
    setProps(next) {
      if (root) root.setProps(next);
      else pending = { props: next };
    },
    unmount: () => Effect.runPromise(Fiber.interrupt(fiber)).then(() => undefined),
  };
}
