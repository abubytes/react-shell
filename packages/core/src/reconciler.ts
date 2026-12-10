/// <reference path="./react-reconciler.d.ts" />
import { createContext, version as reactVersion, type ReactNode } from 'react';
import createReconciler from 'react-reconciler';
import {
  ConcurrentRoot,
  DefaultEventPriority,
  DiscreteEventPriority,
  NoEventPriority,
} from 'react-reconciler/constants.js';
import { ShellNode, type ShellNodeType } from './nodes.ts';

type Props = Record<string, any>;

interface Container {
  root: ShellNode;
  onCommit: () => void;
}

const HOST_TYPES: Record<string, ShellNodeType> = {
  'shell-root': 'root',
  'shell-surface': 'surface',
  'shell-view': 'view',
  'shell-text': 'text',
  'shell-icon': 'icon',
  'shell-image': 'image',
};

let updatePriority = NoEventPriority;
/** Containers whose updates must all be flushable synchronously. */
let syncContainers = 0;
const noop = () => {};

const isTextContent = (type: string, props: Props) =>
  type === 'shell-text' && (typeof props.children === 'string' || typeof props.children === 'number');

const hostConfig: Record<string, unknown> = {
  rendererPackageName: '@react-shell/core',
  rendererVersion: reactVersion,
  isPrimaryRenderer: true,
  supportsMutation: true,
  supportsPersistence: false,
  supportsHydration: false,
  supportsMicrotasks: true,
  scheduleMicrotask: queueMicrotask,
  scheduleTimeout: setTimeout,
  cancelTimeout: clearTimeout,
  noTimeout: -1,

  getRootHostContext: () => ({}),
  getChildHostContext: (context: object) => context,
  getPublicInstance: (instance: ShellNode) => instance,
  prepareForCommit: () => null,
  resetAfterCommit: (container: Container) => container.onCommit(),

  createInstance(type: string, props: Props): ShellNode {
    const nodeType = HOST_TYPES[type];
    if (!nodeType) {
      throw new Error(`@react-shell/core cannot render <${type}>. Use <View>, <Text> and the other shell primitives.`);
    }
    return new ShellNode(nodeType, props);
  },
  createTextInstance(text: string): ShellNode {
    const node = new ShellNode('text', {}, true);
    node.setText(text);
    return node;
  },
  shouldSetTextContent: isTextContent,
  resetTextContent: (node: ShellNode) => node.clearText(),

  appendInitialChild: (parent: ShellNode, child: ShellNode) => parent.appendChild(child),
  finalizeInitialChildren: (_node: ShellNode, _type: string, props: Props) =>
    Boolean(props.animatedStyle || props.autoFocus),
  commitMount(node: ShellNode) {
    node.subscribeAnimation();
  },
  commitUpdate(node: ShellNode, _type: string, _oldProps: Props, newProps: Props) {
    node.setProps(newProps);
    node.subscribeAnimation();
  },
  commitTextUpdate(node: ShellNode, _oldText: string, newText: string) {
    node.setText(newText);
  },

  appendChild: (parent: ShellNode, child: ShellNode) => parent.appendChild(child),
  appendChildToContainer: (container: Container, child: ShellNode) => container.root.appendChild(child),
  insertBefore: (parent: ShellNode, child: ShellNode, before: ShellNode) => parent.insertBefore(child, before),
  insertInContainerBefore: (container: Container, child: ShellNode, before: ShellNode) =>
    container.root.insertBefore(child, before),
  removeChild: (parent: ShellNode, child: ShellNode) => parent.removeChild(child),
  removeChildFromContainer: (container: Container, child: ShellNode) => container.root.removeChild(child),
  clearContainer(container: Container) {
    for (const child of [...container.root.children]) container.root.removeChild(child);
  },

  hideInstance: (node: ShellNode) => node.setHidden(true),
  unhideInstance: (node: ShellNode) => node.setHidden(false),
  hideTextInstance: (node: ShellNode) => node.setHidden(true),
  unhideTextInstance: (node: ShellNode) => node.setHidden(false),
  detachDeletedInstance: noop,
  preparePortalMount: noop,

  getCurrentUpdatePriority: () => updatePriority,
  setCurrentUpdatePriority(priority: number) {
    updatePriority = priority;
  },
  resolveUpdatePriority: () =>
    syncContainers > 0 ? DiscreteEventPriority : (updatePriority !== NoEventPriority ? updatePriority : DefaultEventPriority),
  shouldAttemptEagerTransition: () => false,
  trackSchedulerEvent: noop,
  resolveEventType: () => null,
  resolveEventTimeStamp: () => -1.1,
  requestPostPaintCallback: noop,

  maySuspendCommit: () => false,
  maySuspendCommitOnUpdate: () => false,
  maySuspendCommitInSyncRender: () => false,
  preloadInstance: () => true,
  startSuspendingCommit: () => null,
  suspendInstance: noop,
  suspendOnActiveViewTransition: noop,
  waitForCommitToBeReady: () => null,
  getSuspendedCommitReason: () => null,

  NotPendingTransition: null,
  HostTransitionContext: createContext(null),
  resetFormInstance: noop,
  bindToConsole: (method: 'log', args: unknown[]) => console[method].bind(console, ...args),

  getInstanceFromNode: () => null,
  beforeActiveInstanceBlur: noop,
  afterActiveInstanceBlur: noop,
  prepareScopeUpdate: noop,
  getInstanceFromScope: () => null,
};

export const ShellReconciler = createReconciler(hostConfig);

let discreteDepth = 0;

/** Runs an input handler at user-input priority; its updates are committed when the outermost call returns. */
export function runDiscrete<T>(fn: () => T): T {
  const previous = updatePriority;
  updatePriority = DiscreteEventPriority;
  discreteDepth++;
  try {
    return fn();
  } finally {
    discreteDepth--;
    updatePriority = previous;
    if (discreteDepth === 0) ShellReconciler.flushSyncWork();
  }
}

export interface ShellContainerOptions {
  /** Runs after every React commit. */
  onCommit?: () => void;
  /** Runs when a node changes outside React, e.g. an animation tick, and after commits. */
  onInvalidate?: () => void;
  /** Makes `flush` complete every update, not just urgent ones. For rendering without an event loop. */
  sync?: boolean | undefined;
  /** Double-invokes renders and effects in development, as `<StrictMode>` does. */
  strictMode?: boolean | undefined;
  /** Errors that no error boundary caught. Default: log them. */
  onError?: (error: unknown) => void;
  /** Errors that one did. Default: log them. */
  onCaughtError?: (error: unknown) => void;
}

export interface ShellContainer {
  /** The scene graph. */
  readonly root: ShellNode;
  /** Renders and commits synchronously. */
  render(element: ReactNode): void;
  /** Flushes pending renders and effects. */
  flush(): void;
  unmount(): void;
}

export function createShellContainer(options: ShellContainerOptions = {}): ShellContainer {
  const root = new ShellNode('root');
  let mounted = true;
  if (options.sync) syncContainers++;
  root.onInvalidate = options.onInvalidate ?? null;
  const container: Container = { root, onCommit: () => options.onCommit?.() };
  const report =
    options.onError ?? ((error: unknown) => console.error('[react-shell] uncaught render error:', error));

  const fiberRoot = ShellReconciler.createContainer(
    container,
    ConcurrentRoot,
    null, // hydration callbacks
    options.strictMode ?? false,
    null,
    '', // useId prefix
    report,
    options.onCaughtError ??
      ((error: unknown, info?: { componentStack?: string }) =>
        console.error('[react-shell] render error:', error, info?.componentStack ?? '')),
    (error: unknown) => console.warn('[react-shell] recovered from error:', error),
    noop, // default transition indicator
  );

  const flush = () => {
    ShellReconciler.flushSyncWork();
    // Effects may set state, which may schedule more effects.
    for (let i = 0; i < 10 && (ShellReconciler.flushPassiveEffects() || i === 0); i++) ShellReconciler.flushSyncWork();
    ShellReconciler.flushSyncWork();
  };

  const update = (element: ReactNode) => {
    ShellReconciler.updateContainerSync(element, fiberRoot, null, null);
    flush();
  };

  return {
    root,
    render: update,
    flush,
    unmount() {
      if (!mounted) return;
      mounted = false;
      update(null);
      root.onInvalidate = null;
      if (options.sync) syncContainers--;
    },
  };
}
