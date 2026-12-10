// Vector icons on a 24x24 grid, drawn as paths so no icon font is needed.
import type { RGBA } from '@react-shell/style';
import type { PathCommand, Rect, SurfacePaintContext } from './types.ts';

const PI = Math.PI;
const DEG = PI / 180;
const STROKE = 2;

type Shape = { fill: PathCommand[] } | { stroke: PathCommand[]; width?: number };

/** Open polyline through `x y` pairs. */
function line(...points: number[]): PathCommand[] {
  const path: PathCommand[] = [];
  for (let i = 0; i < points.length; i += 2) {
    path.push({ op: i === 0 ? 'M' : 'L', x: points[i]!, y: points[i + 1]! });
  }
  return path;
}

const polygon = (...points: number[]): PathCommand[] => [...line(...points), { op: 'Z' }];

/** Arc from `start` to `end` degrees, clockwise from 3 o'clock, as its own subpath. */
function arc(cx: number, cy: number, r: number, start: number, end: number): PathCommand[] {
  return [
    { op: 'M', x: cx + r * Math.cos(start * DEG), y: cy + r * Math.sin(start * DEG) },
    { op: 'A', cx, cy, r, start: start * DEG, end: end * DEG },
  ];
}

const circle = (cx: number, cy: number, r: number): PathCommand[] => [...arc(cx, cy, r, 0, 360), { op: 'Z' }];

function roundRect(x: number, y: number, w: number, h: number, r: number): PathCommand[] {
  return [
    { op: 'M', x: x + r, y },
    { op: 'L', x: x + w - r, y },
    { op: 'A', cx: x + w - r, cy: y + r, r, start: -PI / 2, end: 0 },
    { op: 'L', x: x + w, y: y + h - r },
    { op: 'A', cx: x + w - r, cy: y + h - r, r, start: 0, end: PI / 2 },
    { op: 'L', x: x + r, y: y + h },
    { op: 'A', cx: x + r, cy: y + h - r, r, start: PI / 2, end: PI },
    { op: 'L', x, y: y + r },
    { op: 'A', cx: x + r, cy: y + r, r, start: PI, end: PI * 1.5 },
    { op: 'Z' },
  ];
}

const curve = (x1: number, y1: number, x2: number, y2: number, x: number, y: number): PathCommand => ({
  op: 'C', x1, y1, x2, y2, x, y,
});

/** Four-pointed star with concave sides. */
function sparkle(cx: number, cy: number, r: number): PathCommand[] {
  const k = r * 0.18;
  return [
    { op: 'M', x: cx, y: cy - r },
    curve(cx + k, cy - k, cx + k, cy - k, cx + r, cy),
    curve(cx + k, cy + k, cx + k, cy + k, cx, cy + r),
    curve(cx - k, cy + k, cx - k, cy + k, cx - r, cy),
    curve(cx - k, cy - k, cx - k, cy - k, cx, cy - r),
    { op: 'Z' },
  ];
}

const speaker: Shape = { fill: polygon(3, 9, 7, 9, 12, 4.5, 12, 19.5, 7, 15, 3, 15) };

function gear(): PathCommand[] {
  const points: number[] = [];
  const teeth = 8;
  for (let i = 0; i < teeth; i++) {
    const base = (i * 360) / teeth;
    for (const [offset, r] of [[-13, 7.2], [-7, 10], [7, 10], [13, 7.2]] as const) {
      points.push(12 + r * Math.cos((base + offset) * DEG), 12 + r * Math.sin((base + offset) * DEG));
    }
  }
  return polygon(...points);
}

const ICONS: Record<string, Shape[]> = {
  play: [{ fill: polygon(7, 4.5, 20, 12, 7, 19.5) }],
  pause: [{ fill: [...roundRect(6, 5, 4, 14, 1), ...roundRect(14, 5, 4, 14, 1)] }],
  'skip-next': [{ fill: [...polygon(5, 5, 15, 12, 5, 19), ...roundRect(16, 5, 3, 14, 1)] }],
  'skip-prev': [{ fill: [...polygon(19, 5, 9, 12, 19, 19), ...roundRect(5, 5, 3, 14, 1)] }],
  search: [{ stroke: [...circle(10.5, 10.5, 6.5), ...line(15.5, 15.5, 20.5, 20.5)], width: 2.4 }],
  bell: [
    {
      fill: [
        { op: 'M', x: 4, y: 17.5 },
        curve(6, 15.5, 6, 14, 6, 10.5),
        curve(6, 6.5, 8.5, 4.2, 12, 4.2),
        curve(15.5, 4.2, 18, 6.5, 18, 10.5),
        curve(18, 14, 18, 15.5, 20, 17.5),
        { op: 'Z' },
      ],
    },
    { fill: circle(12, 3.8, 1.5) },
    { fill: [...arc(12, 19, 2.4, 0, 180), { op: 'Z' }] },
  ],
  wifi: [
    { stroke: [...arc(12, 18.5, 13, 225, 315), ...arc(12, 18.5, 8.5, 225, 315), ...arc(12, 18.5, 4.2, 225, 315)], width: 2.3 },
    { fill: circle(12, 18.5, 1.7) },
  ],
  volume: [speaker, { stroke: [...arc(12, 12, 4, -45, 45), ...arc(12, 12, 8, -48, 48)] }],
  'volume-mute': [speaker, { stroke: [...line(15.5, 9, 21.5, 15), ...line(21.5, 9, 15.5, 15)] }],
  battery: [
    { stroke: roundRect(2, 7, 17, 10, 2.5), width: 1.8 },
    { fill: roundRect(20.3, 10, 2.2, 4, 0.8) },
    { fill: roundRect(4.5, 9.5, 12, 5, 1) },
  ],
  'battery-charging': [
    { stroke: roundRect(2, 7, 17, 10, 2.5), width: 1.8 },
    { fill: roundRect(20.3, 10, 2.2, 4, 0.8) },
    { fill: polygon(12, 4, 6.5, 13, 10, 13, 9, 20, 15, 10.8, 11.2, 10.8) },
  ],
  sparkles: [{ fill: [...sparkle(10, 13, 8.5), ...sparkle(18.5, 5.5, 4), ...sparkle(19, 18.5, 3)] }],
  close: [{ stroke: [...line(6, 6, 18, 18), ...line(18, 6, 6, 18)], width: 2.4 }],
  check: [{ stroke: line(4.5, 12.5, 10, 18, 20, 6.5), width: 2.5 }],
  alert: [
    { stroke: polygon(12, 3.5, 22, 20.5, 2, 20.5) },
    { stroke: line(12, 9.5, 12, 14), width: 2.4 },
    { fill: circle(12, 17.3, 1.3) },
  ],
  music: [
    { stroke: line(10, 17.5, 10, 6, 19, 4, 19, 15.5) },
    { fill: [...circle(7.3, 17.5, 3), ...circle(16.3, 15.5, 3)] },
  ],
  terminal: [
    { stroke: roundRect(2.5, 4, 19, 16, 3), width: 1.8 },
    { stroke: [...line(6.5, 9, 10, 12, 6.5, 15), ...line(12.5, 15.5, 17, 15.5)] },
  ],
  folder: [
    {
      fill: [
        ...polygon(2.5, 6, 3.5, 4.5, 9, 4.5, 11.5, 7, 20.5, 7, 21.5, 8, 21.5, 18.5, 20.5, 19.5, 3.5, 19.5, 2.5, 18.5),
      ],
    },
  ],
  code: [{ stroke: [...line(8, 7, 3, 12, 8, 17), ...line(16, 7, 21, 12, 16, 17), ...line(13.5, 5, 10.5, 19)] }],
  settings: [{ stroke: gear(), width: 1.8 }, { stroke: circle(12, 12, 3.2), width: 1.8 }],
  browser: [
    { stroke: circle(12, 12, 9), width: 1.8 },
    {
      stroke: [
        ...line(3, 12, 21, 12),
        { op: 'M', x: 12, y: 3 },
        curve(6.5, 8, 6.5, 16, 12, 21),
        curve(17.5, 16, 17.5, 8, 12, 3),
      ],
      width: 1.6,
    },
  ],
  cpu: [
    { stroke: roundRect(6, 6, 12, 12, 2), width: 1.8 },
    { fill: roundRect(9.5, 9.5, 5, 5, 1) },
    {
      stroke: [9, 15].flatMap((p) => [
        ...line(p, 2.5, p, 5),
        ...line(p, 19, p, 21.5),
        ...line(2.5, p, 5, p),
        ...line(19, p, 21.5, p),
      ]),
      width: 1.8,
    },
  ],
  memory: [
    { stroke: roundRect(2.5, 7, 19, 9, 1.5), width: 1.8 },
    { fill: [6, 10.75, 15.5].flatMap((x) => roundRect(x, 9.5, 2.5, 4, 0.5)) },
    { stroke: [6, 10, 14, 18].flatMap((x) => line(x, 16.5, x, 19.5)), width: 1.8 },
  ],
  clock: [{ stroke: circle(12, 12, 9) }, { stroke: line(12, 7, 12, 12, 15.5, 14) }],
  plus: [{ stroke: [...line(12, 5, 12, 19), ...line(5, 12, 19, 12)], width: 2.3 }],
  minus: [{ stroke: line(5, 12, 19, 12), width: 2.3 }],
  power: [{ stroke: [...arc(12, 13, 8, -55, 235), ...line(12, 2.5, 12, 11)], width: 2.2 }],
  'chevron-left': [{ stroke: line(14.5, 5.5, 8, 12, 14.5, 18.5), width: 2.3 }],
  'chevron-right': [{ stroke: line(9.5, 5.5, 16, 12, 9.5, 18.5), width: 2.3 }],
  'chevron-up': [{ stroke: line(5.5, 14.5, 12, 8, 18.5, 14.5), width: 2.3 }],
  stop: [{ fill: roundRect(6, 6, 12, 12, 2) }],
  info: [{ stroke: circle(12, 12, 9) }, { stroke: line(12, 11.5, 12, 16.5), width: 2.2 }, { fill: circle(12, 7.8, 1.3) }],
  'wifi-off': [
    { stroke: [...arc(12, 18.5, 13, 225, 315), ...arc(12, 18.5, 8.5, 225, 315), ...line(4, 3.5, 20, 20.5)], width: 2.2 },
    { fill: circle(12, 18.5, 1.7) },
  ],
  ethernet: [
    { stroke: roundRect(4, 4, 16, 16, 2), width: 1.8 },
    { fill: polygon(8, 19, 8, 13, 16, 13, 16, 19) },
    { stroke: [...line(9, 7.5, 9, 9.5), ...line(12, 7.5, 12, 9.5), ...line(15, 7.5, 15, 9.5)], width: 1.6 },
  ],
  bluetooth: [{ stroke: line(7, 7.5, 17, 16.5, 12, 21, 12, 3, 17, 7.5, 7, 16.5) }],
  mic: [
    { fill: roundRect(9, 2.5, 6, 11, 3) },
    { stroke: [...arc(12, 11, 6.5, 0, 180), ...line(12, 18, 12, 21.5)] },
  ],
  sun: [
    { fill: circle(12, 12, 4.4) },
    {
      stroke: [0, 45, 90, 135, 180, 225, 270, 315].flatMap((d) => [
        ...line(12 + 8 * Math.cos(d * DEG), 12 + 8 * Math.sin(d * DEG), 12 + 10 * Math.cos(d * DEG), 12 + 10 * Math.sin(d * DEG)),
      ]),
    },
  ],
  moon: [
    {
      fill: [
        { op: 'M', x: 14.5, y: 3.4 },
        curve(8, 2, 3.2, 6.5, 3.2, 12.2),
        curve(3.2, 17.5, 7.3, 20.8, 12, 20.8),
        curve(16, 20.8, 19, 18.6, 20.4, 15),
        curve(13.5, 16.8, 9.5, 9.5, 14.5, 3.4),
        { op: 'Z' },
      ],
    },
  ],
  lock: [{ fill: roundRect(5, 10.5, 14, 10, 2) }, { stroke: [{ op: 'M', x: 7.8, y: 11 }, { op: 'L', x: 7.8, y: 8 }, { op: 'A', cx: 12, cy: 8, r: 4.2, start: PI, end: 2 * PI }, { op: 'L', x: 16.2, y: 11 }], width: 2.2 }],
  user: [{ fill: circle(12, 8, 4.2) }, { fill: [{ op: 'M', x: 4, y: 20.5 }, curve(4, 11.5, 20, 11.5, 20, 20.5), { op: 'Z' }] }],
  grid: [{ fill: [4, 13.5].flatMap((x) => [4, 13.5].flatMap((y) => roundRect(x, y, 6.5, 6.5, 1.5))) }],
  menu: [{ stroke: [6.5, 12, 17.5].flatMap((y) => line(4, y, 20, y)), width: 2.2 }],
  file: [{ stroke: [...roundRect(5, 3, 14, 18, 2), ...line(9, 9, 15, 9), ...line(9, 13, 15, 13)], width: 1.8 }],
  'log-out': [{ stroke: [...line(10, 4, 4.5, 4, 4.5, 20, 10, 20), ...line(9.5, 12, 20, 12), ...line(16, 8, 20, 12, 16, 16)] }],
  refresh: [{ stroke: arc(12, 12, 7.5, -20, 270), width: 2.2 }, { fill: polygon(11, 0.8, 16, 4.5, 11, 8.2) }],
  'chevron-down': [{ stroke: line(5.5, 9.5, 12, 16, 18.5, 9.5), width: 2.3 }],
};

const ALIASES: Record<string, string> = {
  x: 'close',
  'alert-triangle': 'alert',
  warning: 'alert',
  notification: 'bell',
  mute: 'volume-mute',
  ram: 'memory',
  globe: 'browser',
  gear: 'settings',
  next: 'skip-next',
  previous: 'skip-prev',
  apps: 'grid',
  web: 'browser',
  'volume-off': 'volume-mute',
  brightness: 'sun',
  logout: 'log-out',
  reboot: 'refresh',
  suspend: 'moon',
  shutdown: 'power',
};

/** Shown for unknown names: visibly a placeholder, never a missing-glyph box. */
const FALLBACK: Shape[] = [{ stroke: circle(12, 12, 8) }, { fill: circle(12, 12, 2.5) }];

export const iconNames: readonly string[] = Object.keys(ICONS);

export function hasIcon(name: string): boolean {
  return Object.hasOwn(ICONS, ALIASES[name] ?? name);
}

/** Draws `name` centered in `rect`, scaled to its shorter side. */
export function drawIcon(ctx: SurfacePaintContext, name: string, rect: Rect, color: RGBA): void {
  const size = Math.min(rect.width, rect.height);
  if (size <= 0) return;
  ctx.save();
  ctx.translate(rect.x + (rect.width - size) / 2, rect.y + (rect.height - size) / 2);
  ctx.scale(size / 24, size / 24);
  for (const shape of ICONS[ALIASES[name] ?? name] ?? FALLBACK) {
    if ('fill' in shape) ctx.fillPath(shape.fill, color);
    else ctx.strokePath(shape.stroke, shape.width ?? STROKE, color);
  }
  ctx.restore();
}
