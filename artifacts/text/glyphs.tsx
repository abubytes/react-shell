// Same strings and positions as the Qt probe panel: left column subpixel, right gray.
import { renderToPng, Surface, View, Text } from '../../packages/core/src/index.ts';
const rows: [string, number, number][] = [["JetBrainsMono Nerd Font",10,400],["JetBrainsMono Nerd Font",12,400],["JetBrainsMono Nerd Font",12,700],["JetBrainsMono Nerd Font",13,500],["Inter",12,400],["Inter",14,600]];
const s = 'Prep (Asr, eat) 14:30 CPU';
const el = (
  <Surface id="t" layer="overlay" anchor={['top', 'left']} width={600} height={150}>
    <View style={{ width: 600, height: 150, backgroundColor: '#1e1e2e' }}>
      {rows.map(([f, z, w], i) => [
        <Text key={'a' + i} antialias="subpixel" style={{ position: 'absolute', left: 4, top: 4 + i * 24, color: '#cdd6f4', fontFamily: f, fontSize: z, fontWeight: w as any }}>{s}</Text>,
        <Text key={'b' + i} antialias="gray" style={{ position: 'absolute', left: 304, top: 4 + i * 24, color: '#cdd6f4', fontFamily: f, fontSize: z, fontWeight: w as any }}>{s}</Text>,
      ])}
    </View>
  </Surface>
);
await renderToPng(el, { path: process.argv[2]!, width: 600, height: 150 });
process.exit(0);
