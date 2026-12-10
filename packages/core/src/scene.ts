/**
 * The scene graph underneath React, as `@react-shell/core/scene`: for other UI libraries that want
 * to draw on a surface, for tools, and for tests.
 *
 * A container has a root `ShellNode`, with surfaces below it, with views and texts in them. React
 * edits these nodes as a browser's renderer edits the DOM, and others can too: `new ShellNode(...)`,
 * `appendChild`, `setProps`. Nodes lay themselves out and repaint when they change.
 *
 * To host foreign nodes in a React tree, render a `<SceneView>` and append to the node its `ref`
 * gets. React doesn't touch what is inside. See docs/api-guide.md.
 */
import { createElement, type ReactElement, type Ref } from 'react';
import type { ShellNode } from './nodes.ts';
import type { ViewProps } from './types.ts';

export { InputDispatcher, nodesAt, type CursorShape } from './input.ts';
export {
  collectSurfaces,
  computeSurfaceLayout,
  setTextMeasurer,
  ShellNode,
  walkNodes,
  type ShellNodeType,
} from './nodes.ts';
export { createShellContainer, type ShellContainer, type ShellContainerOptions } from './reconciler.ts';
export type { BackendEvent, KeyEvent, PointerEvent, Rect, ScrollEvent, ShellEvent, ViewProps } from './types.ts';

export interface SceneViewProps extends Omit<ViewProps, 'children'> {
  ref?: Ref<ShellNode>;
}

/** A view that gives out its scene node, for something other than React to fill. Native only. */
export function SceneView(props: SceneViewProps): ReactElement {
  return createElement('shell-view', props as object);
}
