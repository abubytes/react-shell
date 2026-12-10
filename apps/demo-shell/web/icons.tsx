import { mergeStyles, styleToCss } from '@react-shell/style';
import { drawIcon } from '../../../packages/core/src/icons.ts';
import type { IconProps, PathCommand, SurfacePaintContext } from '../../../packages/core/src/types.ts';

// Draws the native renderer's icon set as SVG, so both platforms show the same glyphs.

type SvgShape = { d: string; strokeWidth?: number };

const cache = new Map<string, SvgShape[]>();
const n = (value: number) => Math.round(value * 1000) / 1000;

function toPath(commands: readonly PathCommand[]): string {
  let d = '';
  for (const c of commands) {
    if (c.op === 'M' || c.op === 'L') d += `${c.op}${n(c.x)} ${n(c.y)}`;
    else if (c.op === 'C') d += `C${n(c.x1)} ${n(c.y1)} ${n(c.x2)} ${n(c.y2)} ${n(c.x)} ${n(c.y)}`;
    else if (c.op === 'Z') d += 'Z';
    else {
      // Halves, because a single SVG arc cannot draw a full circle.
      const point = (angle: number) => `${n(c.cx + c.r * Math.cos(angle))} ${n(c.cy + c.r * Math.sin(angle))}`;
      const large = Math.abs(c.end - c.start) / 2 > Math.PI ? 1 : 0;
      const arc = (angle: number) => `A${n(c.r)} ${n(c.r)} 0 ${large} 1 ${point(angle)}`;
      d += `L${point(c.start)}${arc((c.start + c.end) / 2)}${arc(c.end)}`;
    }
  }
  return d;
}

function shapesFor(name: string): SvgShape[] {
  const cached = cache.get(name);
  if (cached) return cached;
  const shapes: SvgShape[] = [];
  const recorder: Partial<SurfacePaintContext> = {
    save() {},
    restore() {},
    translate() {},
    scale() {},
    fillPath: (path) => void shapes.push({ d: toPath(path) }),
    strokePath: (path, strokeWidth) => void shapes.push({ d: toPath(path), strokeWidth }),
  };
  drawIcon(recorder as SurfacePaintContext, name, { x: 0, y: 0, width: 24, height: 24 }, { r: 0, g: 0, b: 0, a: 1 });
  cache.set(name, shapes);
  return shapes;
}

export function Icon({ name, size = 20, color, className, style }: IconProps) {
  return (
    <svg
      data-shell-icon={name}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden
      style={{ ...styleToCss(mergeStyles(className, style)), display: 'block', color }}
    >
      {shapesFor(name).map(({ d, strokeWidth }, index) =>
        strokeWidth === undefined ? (
          <path key={index} d={d} fill="currentColor" />
        ) : (
          <path
            key={index}
            d={d}
            fill="none"
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ),
      )}
    </svg>
  );
}
