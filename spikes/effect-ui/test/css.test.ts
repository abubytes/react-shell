import { expect, test } from 'bun:test';
import { ShellNode } from '../../../packages/core/src/nodes.ts';
import { classRules, parseInlineStyle, parseToken, resolveClass } from '../src/css.ts';
import { makeShellHost } from '../src/shell-host.ts';

const idle = { attrs: {}, hovered: false, pressed: false, focused: false };

test('variants split outside brackets and apply by state and attributes', () => {
  expect(parseToken('hover:data-[a:b]:bg-[#fff]')).toEqual({ variants: ['hover', 'data-[a:b]'], utility: 'bg-[#fff]' });
  const cls = 'p-1 hover:p-2 data-[side=top]:p-3 aria-selected:p-4 sm:p-9';
  expect(resolveClass('div', cls, idle)).toBe('p-1');
  expect(resolveClass('div', cls, { ...idle, hovered: true })).toBe('p-1 p-2');
  expect(resolveClass('div', cls, { ...idle, attrs: { 'data-side': 'top', 'aria-selected': 'true' } })).toBe('p-1 p-3 p-4');
  expect(classRules('div', cls).map((r) => r.selector)).toEqual(['', ':hover', '[data-side="top"]', '[aria-selected="true"]']);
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
