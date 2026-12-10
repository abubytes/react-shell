import type { FrameLoop } from './clock.ts';
import { trackReads, type AnimatedValue, type Dependent } from './value.ts';

/** A style that renderers read and follow without rendering React. */
export interface AnimatedStyleHandle<T = Record<string, unknown>> {
  readonly __isAnimatedStyle: true;
  /** Computes the current style. */
  evaluate(): T;
  /** Calls `listener` at most once per frame in which a value the style reads changed. */
  subscribe(listener: (style: T) => void): () => void;
}

class AnimatedStyle<T> implements AnimatedStyleHandle<T>, Dependent {
  readonly __isAnimatedStyle = true as const;
  private listeners = new Set<(style: T) => void>();
  private dependencies = new Set<AnimatedValue>();
  private dirtyIn = new Set<FrameLoop>();

  constructor(private readonly compute: () => T) {}

  evaluate(): T {
    const [style, reads] = trackReads(this.compute);
    // Unused handles must not stay reachable from the values they read.
    if (this.listeners.size > 0) this.dependOn(reads);
    return style;
  }

  subscribe(listener: (style: T) => void): () => void {
    const entry = (style: T) => listener(style);
    this.listeners.add(entry);
    if (this.listeners.size === 1) {
      try {
        this.evaluate();
      } catch (error) {
        this.listeners.delete(entry);
        throw error;
      }
    }
    return () => {
      if (!this.listeners.delete(entry) || this.listeners.size > 0) return;
      this.dependOn(new Set());
      for (const loop of this.dirtyIn) loop.removeDirty(this);
      this.dirtyIn.clear();
    };
  }

  private dependOn(values: Set<AnimatedValue>): void {
    for (const value of this.dependencies) if (!values.has(value)) value._dependents.delete(this);
    for (const value of values) value._dependents.add(this);
    this.dependencies = values;
  }

  _invalidate(loop: FrameLoop): void {
    this.dirtyIn.add(loop);
    loop.addDirty(this);
  }

  _frame(): void {
    this.dirtyIn.clear();
    if (this.listeners.size === 0) return;
    const style = this.evaluate();
    for (const listener of [...this.listeners]) if (this.listeners.has(listener)) listener(style);
  }
}

export function createAnimatedStyle<T extends object>(compute: () => T): AnimatedStyleHandle<T> {
  return new AnimatedStyle(compute);
}

export function isAnimatedStyle(value: unknown): value is AnimatedStyleHandle {
  return (
    typeof value === 'object' && value !== null && (value as AnimatedStyleHandle).__isAnimatedStyle === true
  );
}
