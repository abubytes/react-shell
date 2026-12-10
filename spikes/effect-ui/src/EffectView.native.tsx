// An Effect UI component inside a react-shell React tree, on Wayland.
// React owns one view; Effect UI owns everything inside it.
import type * as Component from '@effect/ui/Component';
import type * as Layer from 'effect/Layer';
import { SceneView, type ShellNode } from '@react-shell/core/scene';
import { useLayoutEffect, useRef } from 'react';
import { mountOnScene, type Mounted } from './mount.ts';

export interface EffectViewProps<Props = any> {
  component: Component.Any;
  props: Props;
  /** Services for the component. Read on mount only. */
  layer?: Layer.Layer<any, never, never>;
  onEmit?: (event: any) => void;
  className?: string;
}

/**
 * Hosts an Effect UI component among react-shell's own, anywhere inside a `<Surface>`:
 *
 *     <Surface anchor={['top']}><EffectView component={Card} props={{ title: 'Hi' }} layer={CardLive} /></Surface>
 *
 * `props` go to the component as they change. Unmounting it stops everything it runs.
 */
export function EffectView({ component, props, layer, onEmit, className }: EffectViewProps) {
  const ref = useRef<ShellNode>(null);
  const mounted = useRef<Mounted>(null);
  const emit = useRef(onEmit);
  emit.current = onEmit;
  useLayoutEffect(() => {
    const handle = mountOnScene(component, props, { scene: ref.current!, layer, onEmit: (event) => emit.current?.(event) });
    mounted.current = handle;
    return () => {
      mounted.current = null;
      void handle.unmount();
    };
  }, [component]);
  useLayoutEffect(() => mounted.current?.setProps(props), [props]);
  return <SceneView ref={ref} {...(className === undefined ? {} : { className })} />;
}
