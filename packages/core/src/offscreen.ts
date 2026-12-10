// Renders components to images without a compositor.
import * as native from '@react-shell/native';
import type { RGBA } from '@react-shell/style';
import { createElement, type ReactNode } from 'react';
import { collectDamage } from './damage.ts';
import { collectSurfaces, computeSurfaceLayout, setImageMeasurer, setTextMeasurer, type ShellNode } from './nodes.ts';
import { paintSurface } from './painter.ts';
import { createShellContainer } from './reconciler.ts';
import { surfaceExtents } from './runtime.ts';
import { measureNativeText, NativePaintContext } from './wayland.ts';

export interface OffscreenOptions {
  /** Omitted: as given by the Surface, or fit to the content. */
  width?: number;
  height?: number;
  /** Which `<Surface id>` to render if there are several. Default: the first visible one. */
  surface?: string;
  /** Painted behind everything. Default: transparent. */
  background?: string;
  /** Draw what is in motion as it would be on screen: through layers, faster but less crisp. */
  layers?: boolean;
}

export interface OffscreenRender {
  readonly width: number;
  readonly height: number;
  /** The surface's scene node, for inspecting the layout. */
  readonly surface: ShellNode;
  /** Straight-alpha color of a pixel, channels 0..255. */
  pixel(x: number, y: number): RGBA;
  /** Redraws after state or animation changes. */
  repaint(): void;
  savePng(path: string): void;
  update(element: ReactNode): void;
  dispose(): void;
}

/** Renders `element` (a whole shell, a Surface or any component) to memory. Call `dispose` when done. */
export function renderOffscreen(element: ReactNode, options: OffscreenOptions = {}): OffscreenRender {
  setTextMeasurer(measureNativeText);
  setImageMeasurer(native.imageSize);
  const onError = (error: unknown) => {
    failure = { error };
  };
  const container = createShellContainer({ sync: true, onError, onCaughtError: onError });
  let failure: { error: unknown } | null = null;
  let bare: boolean | null = null;
  let target: native.OffscreenSurface | null = null;
  let node!: ShellNode;
  let width = 0;
  let height = 0;

  const repaint = () => {
    container.flush();
    if (failure) throw failure.error;
    const surfaces = collectSurfaces(container.root).filter((s) => s.props.visible !== false);
    const found = options.surface ? surfaces.find((s) => s.props.id === options.surface) : surfaces[0];
    if (!found) throw new Error(options.surface ? `no visible surface "${options.surface}"` : 'nothing to render');
    node = found;

    const extents = surfaceExtents(node, { width: options.width ?? 1920, height: options.height ?? 1080 });
    const given = (own: number | undefined, extent: number | string, full: number) =>
      own ?? (typeof extent === 'number' ? extent : extent === 'stretch' ? full : undefined);
    const size = computeSurfaceLayout(
      node,
      given(options.width, extents.width, 1920),
      given(options.height, extents.height, 1080),
    );
    width = Math.max(1, Math.ceil(size.width));
    height = Math.max(1, Math.ceil(size.height));
    if (target && (target.width !== width || target.height !== height)) {
      target.destroy();
      target = null;
    }
    target ??= new native.OffscreenSurface(width, height);
    collectDamage(node, options.layers);
    target.beginFrame();
    try {
      paintSurface(new NativePaintContext(target.draw), node);
    } finally {
      target.endFrame();
    }
  };

  const update = (next: ReactNode) => {
    const base = options.background ? { style: { backgroundColor: options.background } } : null;
    bare ??= (container.render(next), collectSurfaces(container.root).length === 0);
    // Bare components get a surface to live on.
    container.render(bare ? createElement('shell-surface', base, next) : next);
    repaint();
  };
  const dispose = () => {
    container.unmount();
    target?.destroy();
    target = null;
  };

  try {
    update(element);
  } catch (error) {
    dispose();
    throw error;
  }
  return {
    get width() {
      return width;
    },
    get height() {
      return height;
    },
    get surface() {
      return node;
    },
    pixel: (x, y) => target!.getPixel(x, y),
    savePng: (path) => target!.savePng(path),
    repaint,
    update,
    dispose,
  };
}

/** Renders `element` to a PNG file. */
export async function renderToPng(
  element: ReactNode,
  options: OffscreenOptions & { path: string; /** Wait for effects, timers and animations. */ settleMs?: number },
): Promise<{ path: string; width: number; height: number }> {
  const render = renderOffscreen(element, options);
  try {
    if (options.settleMs) {
      await Bun.sleep(options.settleMs);
      render.repaint();
    }
    render.savePng(options.path);
    return { path: options.path, width: render.width, height: render.height };
  } finally {
    render.dispose();
  }
}
