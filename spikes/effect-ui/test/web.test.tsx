import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

// happy-dom goes in before anything that looks for a DOM is loaded, and comes
// out after, as Bun runs the repo's other tests in this process.
const window = new Window();
const GLOBALS = ['window', 'document', 'Node', 'Element', 'HTMLElement', 'MutationObserver', 'requestAnimationFrame', 'cancelAnimationFrame'] as const;
const saved = new Map<string, unknown>();
beforeAll(() => {
  for (const name of GLOBALS) {
    saved.set(name, (globalThis as any)[name]);
    (globalThis as any)[name] = name === 'window' ? window : (window as any)[name]?.bind?.(window) ?? (window as any)[name];
    if (/^[A-Z]/.test(name)) (globalThis as any)[name] = (window as any)[name];
  }
});
afterAll(() => {
  for (const [name, value] of saved) value === undefined ? delete (globalThis as any)[name] : ((globalThis as any)[name] = value);
});

test('the same component runs under react-dom next to our web primitives', async () => {
  const { createElement } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { flushSync } = await import('react-dom');
  const { Layer } = await import('effect');
  const { View, Text } = await import('@react-shell/web');
  const { createAudioService } = await import('../../../packages/services/src/audio.ts');
  const { EffectView } = await import('../src/EffectView.web.tsx');
  const { Audio } = await import('../src/services.ts');
  const { VolumeCard, VolumeCardLive } = await import('../src/VolumeCard.ts');

  const audio = createAudioService({ mode: 'mock' });
  const layer = VolumeCardLive.pipe(Layer.provideMerge(Layer.succeed(Audio, audio)));
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  flushSync(() =>
    root.render(
      createElement(View, null, createElement(Text, null, 'from React'), createElement(EffectView, { component: VolumeCard, props: { title: 'Speakers' }, layer })),
    ),
  );
  await Bun.sleep(60);
  expect(host.textContent).toContain('from React');
  expect(host.textContent).toContain('Speakers');
  expect(host.textContent).toContain('72%');
  const bar = host.querySelector('[role=progressbar]')!;
  expect(bar.getAttribute('aria-valuenow')).toBe('72');

  (host.querySelector('[aria-label=Louder]') as HTMLElement).click();
  (host.querySelector('[role=switch]') as HTMLElement).click();
  await Bun.sleep(60);
  expect(audio.store.get()).toMatchObject({ volume: 77, muted: true });
  expect(bar.getAttribute('aria-valuenow')).toBe('77');
  expect(host.querySelector('[role=switch]')!.getAttribute('aria-checked')).toBe('false');

  // The tw() sheet covers the classes in use, variants included.
  const css = [...document.head.querySelectorAll('style')].map((s) => s.textContent).join('');
  expect(css).toContain('[data-checked]{justify-content:flex-end');

  flushSync(() => root.unmount());
  await Bun.sleep(30);
  expect(host.textContent).toBe('');
});
