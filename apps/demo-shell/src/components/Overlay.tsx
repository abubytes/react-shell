import type { ReactNode } from 'react';
import { Surface, View, type KeyEvent } from '@react-shell/core';
import { interpolate, useAnimatedStyle, useSpringValue } from '@react-shell/animation';
import { PANEL_CLASS, PANEL_SHADOW, SPRING_PANEL } from './theme.ts';
import { useOverlaySession } from './useOverlaySession.ts';

export interface OverlayProps {
  id: string;
  open: boolean;
  onClose: () => void;
  onKeyDown?: (event: KeyEvent) => void;
  /** Size, radius and padding of the panel. */
  className: string;
  /** Called only while present; `session` is the number of times it has opened. */
  children: (session: number) => ReactNode;
}

/**
 * A panel centered on a dimmed, full-output surface with exclusive keyboard focus.
 *
 * The surface covers the output rather than hugging the panel so that clicking outside
 * closes it, and so neither the shadow nor the scale animation is cut off at its edge.
 *
 * Animated views here are bare wrappers: the web backend resets position, direction and
 * borders on any view it animates.
 */
export function Overlay({ id, open, onClose, onKeyDown, className, children }: OverlayProps) {
  const { present, session } = useOverlaySession(open);
  const enter = useSpringValue(open ? 1 : 0, { ...SPRING_PANEL, from: 0 });

  const scrimStyle = useAnimatedStyle(
    () => ({ opacity: interpolate(enter.value, [0, 1], [0, 1], 'clamp') }),
    [enter],
  );
  const panelStyle = useAnimatedStyle(
    () => ({
      opacity: interpolate(enter.value, [0, 0.7], [0, 1], 'clamp'),
      transform: {
        translateY: interpolate(enter.value, [0, 1], [14, 0]),
        scale: interpolate(enter.value, [0, 1], [0.94, 1]),
      },
    }),
    [enter],
  );

  return (
    <Surface
      id={id}
      layer="overlay"
      anchor={['top', 'bottom', 'left', 'right']}
      exclusiveZone={-1}
      keyboardInteractivity={open ? 'exclusive' : 'none'}
      visible={present}
      onKeyDown={open ? onKeyDown : undefined}
    >
      {present ? (
        <View
          key={session}
          className="relative flex flex-col items-center justify-center w-full h-full"
          onClick={open ? onClose : undefined}
        >
          <View className="absolute inset-0">
            <View animatedStyle={scrimStyle} className="w-full h-full bg-[#05060d]/55" />
          </View>
          <View animatedStyle={panelStyle} className="shrink-0">
            <View
              className={`flex flex-col ${PANEL_CLASS} ${className}`}
              style={{ shadow: PANEL_SHADOW }}
              onClick={(event) => event.stopPropagation()}
            >
              {children(session)}
            </View>
          </View>
        </View>
      ) : null}
    </Surface>
  );
}
