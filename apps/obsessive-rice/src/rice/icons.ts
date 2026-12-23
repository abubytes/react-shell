// Quickshell.iconPath(name, true): Qt's QIconLoader order.
// Qt looks a name up in the theme chain and, before giving up, strips the last
// "-part" and tries again ("discord-canary" -> "discord"); only then the pixmaps
// directory. react-shell's icon service goes to pixmaps before any dash fallback,
// which picked a different picture for some apps (Discord Canary: orange pixmap
// instead of the hicolor "discord" Qt shows). Strategy: themes only, with the dash
// fallback, then the full lookup (pixmaps) as the last resort.
import { createIconService } from '@react-shell/services';

const themed = createIconService({ pixmaps: [] });
const full = createIconService();
const memo = new Map<string, string>();

export function qtIconPath(name: string, size = 48): string {
  if (!name) return '';
  if (name.startsWith('file://')) return name.slice(7);
  if (name.startsWith('/')) return name;
  const key = `${size} ${name}`;
  const hit = memo.get(key);
  if (hit !== undefined) return hit;
  let n = name;
  let out = '';
  for (;;) {
    const f = themed.lookup(n, size);
    if (f) { out = f; break; }
    const i = n.lastIndexOf('-');
    if (i <= 0) break;
    n = n.slice(0, i);
  }
  if (!out) out = full.lookup(name, size) ?? '';
  memo.set(key, out);
  return out;
}
