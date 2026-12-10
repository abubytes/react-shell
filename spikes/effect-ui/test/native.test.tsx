import { afterEach, describe, expect, test } from 'bun:test';
import { Layer } from 'effect';
import { createElement } from 'react';
import { InputDispatcher } from '../../../packages/core/src/input.ts';
import { computeSurfaceLayout, ShellNode, walkNodes } from '../../../packages/core/src/nodes.ts';
import { createShellContainer, type ShellContainer } from '../../../packages/core/src/reconciler.ts';
import { createAudioService } from '../../../packages/services/src/audio.ts';
import { EffectView } from '../src/EffectView.native.tsx';
import { Audio } from '../src/services.ts';
import { VolumeCard, VolumeCardLive } from '../src/VolumeCard.ts';

const settle = () => Bun.sleep(30);
let container: ShellContainer | undefined;
afterEach(() => container?.unmount());

async function open(title = 'Speakers') {
  const audio = createAudioService({ mode: 'mock' });
  let listeners = 0;
  const store = {
    get: audio.store.get,
    subscribe: (f: () => void) => {
      listeners++;
      const stop = audio.store.subscribe(f);
      return () => { listeners--; stop(); };
    },
  };
  const layer = VolumeCardLive.pipe(Layer.provideMerge(Layer.succeed(Audio, { ...audio, store })));
  const input = new InputDispatcher();
  const shell = (container = createShellContainer());
  const element = (title: string) =>
    createElement('shell-surface', null, createElement(EffectView, { component: VolumeCard as any, props: { title }, layer: layer as any }));
  shell.render(element(title));
  await settle();
  const surface = shell.root.children[0]!;
  const layout = () => computeSurfaceLayout(surface, 400, 260);
  layout();
  const all = () => {
    const found: ShellNode[] = [];
    walkNodes(surface, (n) => found.push(n));
    return found;
  };
  const texts = () => all().filter((n) => n.type === 'text' && !n.hidden && n.textContent).map((n) => n.textContent);
  const textNode = (text: string) => all().find((n) => n.type === 'text' && n.textContent === text)!;
  const clickOn = async (n: ShellNode) => {
    layout();
    const { x, y, width, height } = n.rect;
    const at = { x: x + width / 2, y: y + height / 2, button: 0, surfaceId: 0 };
    input.pointerButton(surface, { type: 'pointerbutton', ...at, pressed: true } as any);
    input.pointerButton(surface, { type: 'pointerbutton', ...at, pressed: false } as any);
    await settle();
    layout();
  };
  const key = async (key: string, text = '') => {
    input.key(surface, { type: 'key', surfaceId: 0, pressed: true, key, text, keysym: 0, keycode: 0, repeat: false, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false } as any);
    await settle();
  };
  return { listeners: () => listeners, shell, surface, input, audio, all, texts, textNode, clickOn, key, layout, setTitle: (t: string) => shell.render(element(t)) };
}

describe('Effect UI on the react-shell scene graph', () => {
  test('draws a component, its Effect UI Kit children and service state', async () => {
    const ui = await open();
    expect(ui.texts()).toEqual(expect.arrayContaining(['Speakers', 'Demo Speakers', 'Volume', '72%', '−', '+']));
    // Kit Progress' inline `width:72%` reaches Yoga.
    const track = ui.all().find((n) => n.style.overflow === 'hidden' && n.style.height === 8)!;
    expect(track.children[0]!.rect.width).toBeCloseTo(track.rect.width * 0.72, 0);
  });

  test('a press on a kit Button runs a Command and redraws from the service', async () => {
    const ui = await open();
    await ui.clickOn(ui.textNode('+'));
    expect(ui.audio.store.get().volume).toBe(77);
    expect(ui.texts()).toContain('77%');
  });

  test('a kit Switch toggles and its data-[checked] classes apply', async () => {
    const ui = await open();
    const control = () => ui.all().find((n) => n.style.width === 44 && n.style.height === 24)!;
    expect(control().style.justifyContent).toBe('flex-end');
    await ui.clickOn(control());
    expect(ui.audio.store.get().muted).toBe(true);
    expect(control().style.justifyContent).toBe('flex-start');
    expect(ui.texts()).toContain('Muted');
  });

  test('a disabled kit Button ignores presses', async () => {
    const ui = await open();
    ui.audio.setVolume(100);
    await settle();
    await ui.clickOn(ui.textNode('+'));
    expect(ui.audio.store.get().volume).toBe(100);
    expect(ui.textNode('+').parent!.style.opacity).toBe(0.4);
  });

  test('Tab and Enter press a button from the keyboard', async () => {
    const ui = await open();
    await ui.key('Tab');
    await ui.key('Tab');
    await ui.key('Enter');
    expect(ui.audio.store.get().volume).toBe(67);
  });

  test('a controlled input edits, and gives way to the Model', async () => {
    const ui = await open();
    await ui.clickOn(ui.textNode('Type a note'));
    for (const c of 'hello wörld and more') await ui.key(c, c);
    // `update` keeps 12 characters.
    expect(ui.texts()).toContain('hello wörld ');
    await ui.key('Backspace');
    expect(ui.texts()).toContain('hello wörld');
  });

  test('React re-renders reach the component as props', async () => {
    const ui = await open();
    ui.setTitle('Headphones');
    await settle();
    expect(ui.texts()).toContain('Headphones');
    expect(ui.texts()).not.toContain('Speakers');
  });

  test('unmounting from React unsubscribes from the service', async () => {
    const ui = await open();
    expect(ui.listeners()).toBe(1);
    ui.shell.render(null);
    await settle();
    expect(ui.shell.root.children).toHaveLength(0);
    expect(ui.listeners()).toBe(0);
  });
});
