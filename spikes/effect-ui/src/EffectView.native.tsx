// An Effect UI component inside a react-shell React tree, on Wayland.
// React owns one `shell-view`; Effect UI owns everything inside it.
import type * as Component from '@effect/ui/Component';
import type * as Layer from 'effect/Layer';
import { createElement, useLayoutEffect, useRef } from 'react';
import type { ShellNode } from '../../../packages/core/src/nodes.ts';
import { mountOnScene, type Mounted } from './mount.ts';

export interface EffectViewProps<Props = any> {
  component: Component.Any;
  props: Props;
  /** Services for the component. Read on mount only. */
  layer?: Layer.Layer<any, never, never>;
  onEmit?: (event: any) => void;
  focus?: (scene: ShellNode | null) => void;
  className?: string;
}

export function EffectView({ component, props, layer, onEmit, focus, className }: EffectViewProps) {
  const ref = useRef<ShellNode>(null);
  const mounted = useRef<Mounted>(null);
  const emit = useRef(onEmit);
  emit.current = onEmit;
  useLayoutEffect(() => {
    const handle = mountOnScene(component, props, { scene: ref.current!, layer, focus, onEmit: (event) => emit.current?.(event) });
    mounted.current = handle;
    return () => {
      mounted.current = null;
      void handle.unmount();
    };
  }, [component]);
  useLayoutEffect(() => mounted.current?.setProps(props), [props]);
  return createElement('shell-view', { ref, className } as object);
}
