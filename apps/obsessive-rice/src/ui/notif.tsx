// modules/notiCenter/NotifTile.qml, NotifButton.qml, notifText.js: shared by toasts and the centre.
import { useState } from 'react';
import { Image, Pressable, Text, View } from '@react-shell/core';
import { C, F, withAlpha } from '../theme.ts';
import { shellPath } from '../rice/env.ts';
import { loadQmlJs } from '../rice/qmljs.ts';
import { iconPath } from '../rice/notifications.ts';
import { T } from './common.tsx';

export const NotifText = loadQmlJs<any>(`${shellPath}/modules/notiCenter/notifText.js`);
export const famOf = (s: string) => (NotifText.hasArabic(s) ? F.arabic : F.mono);

/**
 * NotifText.bodyMarkup (Qt StyledText: b/i/u/a and <br/>) -> Pango markup. Links become
 * coloured underlined spans. Tags that do not pair up are dropped, because Pango refuses
 * the whole string on a stray tag where Qt shows the rest.
 */
export function bodyPango(body: string, linkColor: string): string {
  const styled: string = NotifText.bodyMarkup(body);
  const tags = styled.match(/<\/?(b|i|u|a)\b[^>]*>/gi) ?? [];
  const stack: string[] = [];
  let ok = true;
  for (const t of tags) {
    const name = t.replace(/^<\/?\s*([a-z]+).*$/is, '$1').toLowerCase();
    if (t.startsWith('</')) { if (stack.pop() !== name) { ok = false; break; } } else stack.push(name);
  }
  let s = styled.replace(/<br\/>/g, '\n');
  if (!ok || stack.length) s = s.replace(/<\/?(b|i|u|a)\b[^>]*>/gi, '');
  return s
    .replace(/<a\b[^>]*>/gi, `<span foreground="${linkColor}" underline="single">`)
    .replace(/<\/a>/gi, '</span>');
}

/** The square at the left of a card: its picture, else the app icon, else the first letter. */
export function NotifTile({ image, icon, name, glyph = '', tone = C.accent, size }: { image?: string; icon?: string; name: string; glyph?: string; tone?: string; size: number }) {
  const pic = !glyph && image ? image : '';
  const ico = !glyph && !pic && icon ? iconPath(icon) : '';
  if (pic) return <Image src={pic} width={size} height={size} fit="cover" />;
  if (ico) {
    const m = Math.round(size * 0.06);
    return (
      <View style={{ width: size, height: size, padding: m }}>
        <Image src={ico} width={size - 2 * m} height={size - 2 * m} fit="contain" />
      </View>
    );
  }
  return (
    <View style={{ width: size, height: size, backgroundColor: glyph ? withAlpha(tone, 0.18) : C.overlay, alignItems: 'center', justifyContent: 'center' }}>
      <T color={glyph ? tone : C.text} family={F.mono} size={Math.round(size * 0.46)} weight="bold">{glyph || (name.trim().charAt(0) || '?').toUpperCase()}</T>
    </View>
  );
}

/** Action button of a toast / centre card. */
export function NotifButton({ label, tone = C.text, usable = true, height = 28, width, fontSize = F.base, onPress }: {
  label: string; tone?: string; usable?: boolean; height?: number; width?: number; fontSize?: number; onPress: () => void;
}) {
  const [hov, setHov] = useState(false);
  const lit = hov && usable;
  return (
    <Pressable
      onPress={() => usable && onPress()}
      onHoverChange={setHov}
      style={{ height, width, maxWidth: 220, paddingHorizontal: width ? 0 : 12, borderWidth: 1, borderColor: lit ? tone : C.border,
        backgroundColor: lit ? C.overlay : C.base, opacity: usable ? 1 : 0.45, alignItems: 'center', justifyContent: 'center' }}
    >
      <Text numberOfLines={1} style={{ color: tone, fontSize, fontFamily: F.mono }}>{label}</Text>
    </Pressable>
  );
}

/** IconButton.qml: a glyph with an overlay background on hover. */
export function IconButton({ glyph, color = C.text, size = F.base, width = 20, height = 20, opacity = 1, onPress }: {
  glyph: string; color?: string; size?: number; width?: number; height?: number; opacity?: number; onPress: () => void;
}) {
  const [hov, setHov] = useState(false);
  return (
    <Pressable onPress={onPress} onHoverChange={setHov} style={{ width, height, opacity, backgroundColor: hov ? C.overlay : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
      <T color={color} family={F.mono} size={size}>{glyph}</T>
    </Pressable>
  );
}
