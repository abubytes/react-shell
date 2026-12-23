// Background.qml: the rice.env RICE_WALLPAPER image on the bottom layer of every
// screen, cropped to fill (PreserveAspectCrop), ignoring exclusive zones.
import { Image, Surface } from '@react-shell/core';
import { machineGet } from '../rice/env.ts';

const wallpaper = machineGet('RICE_WALLPAPER', '');

export function Background({ output, width, height }: { output: string; width: number; height: number }) {
  if (!wallpaper) return null;
  return (
    <Surface namespace="quickshell:background" output={output} layer="bottom" anchor={['top', 'bottom', 'left', 'right']} exclusiveZone={-1}>
      <Image src={wallpaper} width={width} height={height} fit="cover" />
    </Surface>
  );
}
