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

/** Surface around the panel for its shadow, which would be cut off at the edge. */
const GUTTER = 76;

/**
 * A panel centered on a dimmed output, with exclusive keyboard focus.
 *
 * Two surfaces: one as big as the output that dims it and closes the panel when clicked, and
 * one just big enough for the panel. Fading them is then cheap: the first is a single color,
 * which takes one pixel to draw, and the second is small.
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
    <>
      <Surface
        id={`${id}-scrim`}
        layer="overlay"
        anchor={['top', 'bottom', 'left', 'right']}
        exclusiveZone={-1}
        visible={present}
      >
        {present ? (
          <View className="w-full h-full" onClick={open ? onClose : undefined}>
            <View animatedStyle={scrimStyle} className="w-full h-full bg-[#05060d]/55" />
          </View>
        ) : null}
      </Surface>
      <Surface
        id={id}
        layer="overlay"
        exclusiveZone={-1}
        keyboardInteractivity={open ? 'exclusive' : 'none'}
        visible={present}
        onKeyDown={open ? onKeyDown : undefined}
        onPressOutside={open ? onClose : undefined}
      >
        {present ? (
          <View key={session} className="flex flex-col shrink-0" style={{ padding: GUTTER }} onClick={open ? onClose : undefined}>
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
    </>
  );
}
