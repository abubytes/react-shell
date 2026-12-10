// The same element on the web: Effect UI's own BrowserHost inside a react-dom div.
import type * as Component from '@effect/ui/Component';
import { BrowserHost } from '@effect/ui/html';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import type * as Layer from 'effect/Layer';
import { useLayoutEffect, useRef } from 'react';
import { mergeStyles, styleToCss } from '@react-shell/style';
import { installStyles } from './web-styles.ts';

export interface EffectViewProps<Props = any> {
  component: Component.Any;
  props: Props;
  layer?: Layer.Layer<any, never, never>;
  onEmit?: (event: any) => void;
  className?: string;
}

export function EffectView({ component, props, layer, onEmit, className }: EffectViewProps) {
  const ref = useRef<HTMLDivElement>(null);
  const emit = useRef(onEmit);
  emit.current = onEmit;
  const root = useRef<{ setProps(props: unknown): void } | null>(null);
  useLayoutEffect(() => {
    const container = ref.current!;
    const uninstall = installStyles(container);
    const mount = BrowserHost.mountEffect(component as any, props, container, { head: false, onEmit: (event: any) => emit.current?.(event) });
    const program = Effect.scoped(Effect.flatMap(mount as Effect.Effect<any>, (r) => { root.current = r; return Effect.never; }));
    const fiber = Effect.runFork((layer ? Effect.provide(program, layer) : program) as Effect.Effect<never>);
    return () => {
      root.current = null;
      uninstall();
      Effect.runFork(Fiber.interrupt(fiber));
    };
  }, [component]);
  useLayoutEffect(() => root.current?.setProps(props), [props]);
  return <div ref={ref} data-effect-ui style={styleToCss(mergeStyles(className))} />;
}
