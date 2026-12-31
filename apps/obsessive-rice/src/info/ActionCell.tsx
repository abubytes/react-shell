// modules/infoBar/ActionCell.qml: one action column of a task row, a small duotone
// icon (assets/icons/task) with no box. At rest the shape is tinted subtext; its own
// colours come in while the row or the cell is hovered (or `lit`).
import { useState } from 'react';
import { Image, Pressable, View } from '@react-shell/core';
import { C } from '../theme.ts';
import { iconsPath } from '../rice/env.ts';
import { TintIcon } from '../ui/TintIcon.tsx';
import { Tip } from '../ui/Tip.tsx';

export function ActionCell({ icon, tip, rowHovered, lit, divider, height, hidden, onPress }: {
  icon: string; tip?: string; rowHovered?: boolean; lit?: boolean; divider?: boolean; height: number; hidden?: boolean; onPress: () => void;
}) {
  const [hov, setHov] = useState(false);
  const src = `${iconsPath}task/${icon}.svg`;
  const coloured = hov || rowHovered || lit;
  const size = hov ? 21 : 18;
  const cell = (
    <Pressable onPress={onPress} onHoverChange={setHov} disabled={hidden} style={{ width: 26, height, alignSelf: 'flex-start', alignItems: 'center', justifyContent: 'center', opacity: hidden ? 0 : 1 }}>
      {divider ? <View style={{ position: 'absolute', left: 0, top: 0, width: 1, height, backgroundColor: C.overlay, opacity: 0.6 }} /> : null}
      {hov ? <View style={{ position: 'absolute', left: 1, right: 0, top: 0, bottom: 0, backgroundColor: C.overlay, opacity: 0.7 }} /> : null}
      {coloured ? <Image src={src} width={size} height={size} /> : <TintIcon src={src} color={C.subtext} size={18} />}
    </Pressable>
  );
  // The Tip's box sits at the row's top like the bare cell (a QML Row child at y 0); centred, it
  // would land half a pixel (rounded to one) below its siblings.
  return tip && !hidden ? <View style={{ alignSelf: 'flex-start' }}><Tip text={tip}>{cell}</Tip></View> : cell;
}
