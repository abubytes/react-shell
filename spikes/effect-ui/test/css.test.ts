import { expect, test } from 'bun:test';
import { ShellNode } from '@react-shell/core/scene';
import { classOf, parseInlineStyle } from '../src/css.ts';
import { rulesFor } from '../src/web-styles.ts';
import { makeShellHost } from '../src/shell-host.ts';

test("an element's own classes come after its tag's, and variants become rules on the web", () => {
  expect(classOf('p', 'gap-1')).toBe('flex flex-row flex-wrap gap-1');
  expect(rulesFor('div', 'p-1 hover:p-2 data-[side=top]:p-3 sm:p-9').map((rule) => /\](\S*)\{/.exec(rule)![1])).toEqual(['', ':hover', '[data-side="top"]']);
});

test('a native element follows its own state and attributes', () => {
  const { host, root } = makeShellHost({ scene: new ShellNode('view') });
  const button = host.createElement('button', {});
  host.insertBefore(root, button, undefined);
  host.setAttr(button, 'class', 'p-1 hover:p-2 data-[side=top]:p-3 disabled:p-4');
  host.commit!();
  expect(button.scene.style.padding).toBe(4);
  button.scene.setInteraction('hovered', true);
  expect(button.scene.style.padding).toBe(8);
  host.setAttr(button, 'data-side', 'top');
  host.commit!();
  expect(button.scene.style.padding).toBe(12);
  host.setAttr(button, 'disabled', '');
  host.commit!();
  expect(button.scene.style.padding).toBe(16);
});

test('inline styles keep what Yoga understands', () => {
  expect(parseInlineStyle('inset-inline-start:0;height:inherit;width:72.5%;clip:rect(0,0,0,0)')).toEqual({ left: 0, width: '72.5%' } as any);
});

test('an element the painter lacks is an error, and a closed popover is hidden', () => {
  const { host, root } = makeShellHost({ scene: new ShellNode('view') });
  expect(() => host.createElement('table', {})).toThrow('<table> has no react-shell equivalent');
  const popup = host.createElement('div', {});
  host.setAttr(popup, 'popover', 'manual');
  host.setProp(popup, 'popoverOpen', false);
  host.insertBefore(root, popup, undefined);
  host.commit!();
  expect(popup.scene.style.display).toBe('none');
  host.setProp(popup, 'popoverOpen', true);
  host.commit!();
  expect(popup.scene.style.display).not.toBe('none');
});
