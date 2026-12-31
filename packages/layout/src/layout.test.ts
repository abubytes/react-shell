import { describe, expect, test } from 'bun:test';
import {
  defaultTextMeasure,
  hitTest,
  LayoutNode,
  type LayoutStyleInput,
} from './index.ts';

describe('@react-shell/layout', () => {
  test('bar layout (1920x44 horizontal bar with space-between, left workspaces, center clock, right tray)', () => {
    const bar = new LayoutNode<unknown>('bar', { role: 'bar' });
    bar.applyStyle({
      width: 1920,
      height: 44,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: 12,
    });

    const workspaces = new LayoutNode('workspaces');
    workspaces.applyStyle({
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    });
    for (let i = 1; i <= 4; i++) {
      const ws = new LayoutNode(`ws-${i}`);
      ws.applyStyle({ width: 28, height: 28 });
      workspaces.appendChild(ws);
    }

    const clock = new LayoutNode('clock');
    clock.applyStyle({ width: 120, height: 24 });

    const tray = new LayoutNode('tray');
    tray.applyStyle({
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    });
    const wifi = new LayoutNode('wifi');
    wifi.applyStyle({ width: 24, height: 24 });
    const battery = new LayoutNode('battery');
    battery.applyStyle({ width: 48, height: 24 });
    tray.appendChild(wifi);
    tray.appendChild(battery);

    bar.appendChild(workspaces);
    bar.appendChild(clock);
    bar.appendChild(tray);

    bar.computeLayout(1920, 44);

    expect(bar.layout).toMatchObject({
      x: 0,
      y: 0,
      width: 1920,
      height: 44,
      localX: 0,
      localY: 0,
    });

    // Workspaces: 4*28 + 3*6 = 130px wide, at x = 12, y = (44 - 28)/2 = 8
    expect(workspaces.layout.x).toBe(12);
    expect(workspaces.layout.y).toBe(8);
    expect(workspaces.layout.width).toBe(130);
    expect(workspaces.layout.height).toBe(28);
    expect(workspaces.children[1]!.layout.x).toBe(12 + 28 + 6);

    // Tray: 24 + 8 + 48 = 80px wide, right-aligned inside 12px padding -> x = 1920 - 12 - 80 = 1828
    expect(tray.layout.width).toBe(80);
    expect(tray.layout.x).toBe(1828);
    expect(tray.layout.y).toBe(10);
    expect(battery.layout.x).toBe(1828 + 24 + 8);
    expect(battery.layout.localX).toBe(32);

    // Clock sits between workspaces (ends at 142) and tray (starts at 1828):
    // remaining = 1828 - 142 - 120 = 1566, space-between puts half = 783 on each side -> x = 142 + 783 = 925
    expect(clock.layout.x).toBe(925);
    expect(clock.layout.y).toBe(10);

    bar.disposeRecursive();
  });

  test('centered modal launcher (600x480 with vertical list & input row)', () => {
    const screen = new LayoutNode('screen');
    screen.applyStyle({
      width: 1920,
      height: 1080,
      justifyContent: 'center',
      alignItems: 'center',
    });

    const modal = new LayoutNode('modal');
    modal.applyStyle({
      width: 600,
      height: 480,
      padding: 16,
      gap: 12,
      flexDirection: 'column',
    });

    const inputRow = new LayoutNode('input-row');
    inputRow.applyStyle({
      height: 44,
      width: '100%',
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 12,
      gap: 8,
    });

    const promptIcon = new LayoutNode('prompt-icon');
    promptIcon.applyStyle({ width: 20, height: 20 });
    const inputText = new LayoutNode('input-text');
    inputText.applyStyle({ flex: 1, height: 24 });
    inputRow.appendChild(promptIcon);
    inputRow.appendChild(inputText);

    const list = new LayoutNode('results-list');
    list.applyStyle({
      flex: 1,
      width: '100%',
      flexDirection: 'column',
      gap: 6,
      overflow: 'hidden',
    });

    for (let i = 0; i < 5; i++) {
      const item = new LayoutNode(`item-${i}`);
      item.applyStyle({ height: 48, width: '100%' });
      list.appendChild(item);
    }

    modal.appendChild(inputRow);
    modal.appendChild(list);
    screen.appendChild(modal);

    screen.computeLayout(1920, 1080);

    expect(modal.layout.x).toBe((1920 - 600) / 2); // 660
    expect(modal.layout.y).toBe((1080 - 480) / 2); // 300
    expect(modal.layout.width).toBe(600);
    expect(modal.layout.height).toBe(480);

    // Input row: width = 600 - 32 = 568, at (676, 316)
    expect(inputRow.layout.x).toBe(676);
    expect(inputRow.layout.y).toBe(316);
    expect(inputRow.layout.width).toBe(568);
    expect(inputText.layout.width).toBe(568 - 24 - 20 - 8); // 516

    // List: flex: 1 takes 480 - 32 - 44 - 12 = 392 height
    expect(list.layout.y).toBe(316 + 44 + 12);
    expect(list.layout.height).toBe(392);
    expect(list.children[0]!.layout.width).toBe(568);
    expect(list.children[2]!.layout.y).toBe(list.layout.y + 2 * (48 + 6));

    screen.disposeRecursive();
  });

  test('notification stack anchored top-right column with gap', () => {
    const root = new LayoutNode('overlay');
    root.applyStyle({ width: 1920, height: 1080 });

    const stack = new LayoutNode('notif-stack');
    stack.applyStyle({
      position: 'absolute',
      top: 56,
      right: 16,
      width: 360,
      flexDirection: 'column',
      gap: 10,
    });

    const n1 = new LayoutNode('n1');
    n1.applyStyle({ width: '100%', height: 72 });
    const n2 = new LayoutNode('n2');
    n2.applyStyle({ width: '100%', height: 96 });
    const n3 = new LayoutNode('n3');
    n3.applyStyle({ width: '100%', height: 64 });

    stack.appendChild(n1);
    stack.appendChild(n2);
    stack.appendChild(n3);
    root.appendChild(stack);

    root.computeLayout(1920, 1080);

    expect(stack.layout.x).toBe(1920 - 16 - 360); // 1544
    expect(stack.layout.y).toBe(56);
    expect(stack.layout.height).toBe(72 + 10 + 96 + 10 + 64); // 252

    expect(n1.layout.x).toBe(1544);
    expect(n1.layout.y).toBe(56);
    expect(n2.layout.y).toBe(56 + 72 + 10);
    expect(n3.layout.y).toBe(56 + 72 + 10 + 96 + 10);

    root.disposeRecursive();
  });

  test('text measureFunc wrapping, newlines, and markDirty()', () => {
    const container = new LayoutNode('card');
    container.applyStyle({
      width: 220,
      padding: 10,
      flexDirection: 'column',
    });

    let currentText = 'Hello';
    const textNode = new LayoutNode('label');
    textNode.setMeasureFunc((width, widthMode) => {
      const maxWidth = widthMode === 'undefined' ? Infinity : width;
      return defaultTextMeasure(currentText, 16, maxWidth, 20);
    });

    container.appendChild(textNode);
    container.computeLayout(220, Infinity);

    expect(textNode.layout.height).toBe(20);
    const singleLineHeight = container.layout.height;
    expect(singleLineHeight).toBe(40); // 10 + 20 + 10

    // Change text to wrap across multiple lines inside 200px inner width
    currentText = 'This is a longer notification message that should wrap cleanly across multiple lines';
    textNode.markDirty();
    container.computeLayout(220, Infinity);

    expect(textNode.layout.height).toBeGreaterThan(20);
    expect(textNode.layout.height % 20).toBe(0);
    expect(textNode.layout.width).toBeLessThanOrEqual(200);
    expect(container.layout.height).toBe(textNode.layout.height + 20);

    // Test explicit newlines and bold weight in defaultTextMeasure
    const multi = defaultTextMeasure('Line 1\nLine 2\nLine 3', 14, Infinity, 18);
    expect(multi.height).toBe(54);
    const regular = defaultTextMeasure('ABCDEFGH', 16, Infinity);
    const bold = defaultTextMeasure('ABCDEFGH', 16, Infinity, undefined, 'bold');
    expect(bold.width).toBeGreaterThan(regular.width);

    // Unsetting measureFunc should succeed cleanly
    textNode.setMeasureFunc(null);
    container.disposeRecursive();
  });

  test('hitTest with nested children, zIndex, overflow clipping, and display: none', () => {
    const root = new LayoutNode('root');
    root.applyStyle({ width: 500, height: 500 });

    const panel = new LayoutNode('panel');
    panel.applyStyle({
      position: 'absolute',
      left: 50,
      top: 50,
      width: 200,
      height: 150,
      overflow: 'hidden',
    });

    const clippedChild = new LayoutNode('clipped-child');
    clippedChild.applyStyle({
      position: 'absolute',
      left: 100,
      top: 20,
      width: 180, // Extends past panel's right edge (50 + 100 + 180 = 330 > 250)
      height: 80,
    });
    panel.appendChild(clippedChild);

    const lowZ = new LayoutNode('low-z');
    lowZ.applyStyle({
      position: 'absolute',
      left: 300,
      top: 100,
      width: 100,
      height: 100,
      zIndex: 1,
    });

    const highZ = new LayoutNode('high-z');
    highZ.applyStyle({
      position: 'absolute',
      left: 320,
      top: 120,
      width: 100,
      height: 100,
      zIndex: 10,
    });

    // Later sibling in tree, but lower zIndex than highZ
    const laterLowZ = new LayoutNode('later-low-z');
    laterLowZ.applyStyle({
      position: 'absolute',
      left: 320,
      top: 120,
      width: 100,
      height: 100,
      zIndex: 2,
    });

    const hiddenNode = new LayoutNode('hidden-node');
    hiddenNode.applyStyle({
      position: 'absolute',
      left: 10,
      top: 10,
      width: 40,
      height: 40,
      display: 'none',
    });

    // Overflow visible container with child extending outside bounds
    const visibleContainer = new LayoutNode('visible-container');
    visibleContainer.applyStyle({
      position: 'absolute',
      left: 50,
      top: 300,
      width: 60,
      height: 60,
      overflow: 'visible',
    });
    const overflowingChild = new LayoutNode('overflowing-child');
    overflowingChild.applyStyle({
      position: 'absolute',
      left: 80, // Outside 60px parent width -> abs x = 130..180
      top: 0,
      width: 50,
      height: 40,
    });
    visibleContainer.appendChild(overflowingChild);

    root.appendChild(panel);
    root.appendChild(lowZ);
    root.appendChild(highZ);
    root.appendChild(laterLowZ);
    root.appendChild(hiddenNode);
    root.appendChild(visibleContainer);

    root.computeLayout(500, 500);

    // Hit inside panel & clippedChild (abs x=170, y=90) -> bubbling path [clippedChild, panel, root]
    const hitInside = hitTest(root, 170, 90);
    expect(hitInside?.target).toBe(clippedChild);
    expect(hitInside?.path).toEqual([clippedChild, panel, root]);

    // Hit clipped part of clippedChild (abs x=280, y=90): clipped by panel's overflow: 'hidden', so hits root!
    const hitClipped = hitTest(root, 280, 90);
    expect(hitClipped?.target).toBe(root);
    expect(hitClipped?.path).toEqual([root]);

    // Hit overlapping zIndex siblings (abs x=350, y=150): highZ (z=10) wins over laterLowZ (z=2) and lowZ (z=1)
    const hitZ = hitTest(root, 350, 150);
    expect(hitZ?.target).toBe(highZ);
    expect(hitZ?.path).toEqual([highZ, root]);

    // Hidden node (display: 'none') is ignored -> hits root
    const hitHidden = hitTest(root, 20, 20);
    expect(hitHidden?.target).toBe(root);

    // Overflowing child inside overflow: 'visible' container CAN be hit outside parent box
    const hitOverflowVisible = hitTest(root, 150, 310);
    expect(hitOverflowVisible?.target).toBe(overflowingChild);
    expect(hitOverflowVisible?.path).toEqual([overflowingChild, visibleContainer, root]);

    // Outside root bounds -> null
    expect(hitTest(root, -1, 10)).toBeNull();
    expect(hitTest(root, 500, 10)).toBeNull();

    root.disposeRecursive();
  });

  test('applyStyle reset on update, percentages, auto margin, insertBefore/removeChild', () => {
    const root = new LayoutNode('root');
    root.applyStyle({ width: 400, height: 200, flexDirection: 'row' });

    const a = new LayoutNode('a');
    a.applyStyle({ width: '50%', height: 100, paddingHorizontal: 10 });
    const b = new LayoutNode('b');
    b.applyStyle({ width: 80, height: 100, marginLeft: 'auto' });

    root.appendChild(b);
    root.insertBefore(a, b); // Order is now [a, b]
    root.computeLayout(400, 200);

    expect(a.layout.width).toBe(200);
    expect(b.layout.x).toBe(320); // Pushed right by marginLeft: 'auto'

    // Re-apply style on `b` without marginLeft -> reset should clear previous marginLeft: 'auto'
    const updatedB: LayoutStyleInput = { width: 80, height: 100 };
    b.applyStyle(updatedB);
    root.computeLayout(400, 200);
    expect(b.layout.x).toBe(200);

    // Remove a -> b moves to x = 0
    root.removeChild(a);
    root.computeLayout(400, 200);
    expect(b.layout.x).toBe(0);

    a.dispose();
    root.disposeRecursive();
  });

  test('double-dispose safety (no WASM crash)', () => {
    const root = new LayoutNode('root');
    const child = new LayoutNode('child');
    const grandchild = new LayoutNode('grandchild');

    child.appendChild(grandchild);
    root.appendChild(child);

    // Dispose grandchild twice
    grandchild.dispose();
    grandchild.dispose();
    expect(grandchild.isDisposed).toBe(true);
    expect(child.children.length).toBe(0);

    // Dispose child while attached, then disposeRecursive on root
    child.dispose();
    child.dispose();
    root.disposeRecursive();
    root.disposeRecursive();
    root.dispose();

    expect(root.isDisposed).toBe(true);
    expect(child.isDisposed).toBe(true);

    // Dispose parent directly with active children attached
    const parent2 = new LayoutNode('p2');
    const c2 = new LayoutNode('c2');
    parent2.appendChild(c2);
    parent2.dispose();
    expect(c2.parent).toBeNull();
    c2.dispose();
    c2.dispose();
  });

  test('performance: 1000 layout passes on a 30-node bar tree complete rapidly', () => {
    const bar = new LayoutNode('perf-bar');
    bar.applyStyle({
      width: 1920,
      height: 44,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: 12,
    });

    // Build a 30-node tree: 1 root + 3 sections + 26 leaf/nested nodes
    const left = new LayoutNode('left');
    left.applyStyle({ flexDirection: 'row', gap: 4 });
    for (let i = 0; i < 10; i++) {
      const ws = new LayoutNode(`ws-${i}`);
      ws.applyStyle({ width: 28, height: 28 });
      left.appendChild(ws);
    }

    const center = new LayoutNode('center');
    center.applyStyle({ flexDirection: 'row', gap: 8, alignItems: 'center' });
    const clockText = new LayoutNode('clock-text');
    let tick = 0;
    clockText.setMeasureFunc(() => ({ width: 80 + (tick % 5), height: 20 }));
    center.appendChild(clockText);
    for (let i = 0; i < 5; i++) {
      const badge = new LayoutNode(`badge-${i}`);
      badge.applyStyle({ width: 16, height: 16 });
      center.appendChild(badge);
    }

    const right = new LayoutNode('right');
    right.applyStyle({ flexDirection: 'row', gap: 6, alignItems: 'center' });
    for (let i = 0; i < 10; i++) {
      const trayItem = new LayoutNode(`tray-${i}`);
      trayItem.applyStyle({ width: 24, height: 24 });
      right.appendChild(trayItem);
    }

    bar.appendChild(left);
    bar.appendChild(center);
    bar.appendChild(right);

    const start = performance.now();
    for (let i = 0; i < 1000; i++) {
      tick = i;
      clockText.markDirty();
      bar.computeLayout(1920, 44);
    }
    const elapsedMs = performance.now() - start;

    expect(elapsedMs).toBeLessThan(250);
    expect(clockText.layout.width).toBe(80 + (999 % 5));

    bar.disposeRecursive();
  });
});
