import { Text, View } from '@react-shell/core';
import type { ShellStyle } from '@react-shell/style';
import type { ReactNode } from 'react';
import { C, F, S } from '../theme.ts';

export const VSep = ({ h = S.barHeight }: { h?: number }) => <View style={{ width: 1, height: h, backgroundColor: C.overlay }} />;

type TProps = {
  children?: ReactNode;
  color?: string;
  size?: number;
  family?: string;
  weight?: ShellStyle['fontWeight'];
  style?: ShellStyle | (ShellStyle | false | undefined)[];
  lines?: number;
  /** Lay out at the fractional advance width, as Qt's Text implicitWidth (one line). */
  exact?: boolean;
  /** Antialiasing override (core Text `antialias`). */
  aa?: 'gray' | 'subpixel';
  /** Draw at Qt's fractional position (a child of a QML Row/Column positioner). */
  qtPos?: boolean;
};
/** Text with the rice's defaults (Qt font.pixelSize -> fontSize). */
export function T({ children, color = C.text, size = F.base, family = F.sans, weight, style, lines, exact, aa, qtPos }: TProps) {
  return (
    <Text numberOfLines={lines} exactWidth={exact} antialias={aa} qtPosition={qtPos} style={[{ color, fontSize: size, fontFamily: family, fontWeight: weight }, ...(Array.isArray(style) ? style : [style])] as any}>
      {children}
    </Text>
  );
}

/** A full-height bar cell, content centred, with horizontal padding. */
export function Cell({ children, px = 0, style, ...rest }: { children?: ReactNode; px?: number; style?: ShellStyle } & Record<string, any>) {
  return (
    <View style={[{ height: S.barHeight, paddingHorizontal: px, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }, style] as any} {...rest}>
      {children}
    </View>
  );
}
