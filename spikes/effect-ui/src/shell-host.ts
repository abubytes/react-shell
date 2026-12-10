// An Effect UI `Renderer.Host` over react-shell's scene graph, so components
// written with `Html.component` draw through Yoga and Cairo. There is no React
// and no DOM in this path: Effect UI diffs, and these calls edit `ShellNode`s.
import * as Html from '@effect/ui/html/Html';
import type * as Renderer from '@effect/ui/Renderer';
import * as Context from 'effect/Context';
import { ShellNode, type KeyEvent, type PointerEvent } from '@react-shell/core/scene';
import { classOf, parseInlineStyle, UNSUPPORTED_TAGS } from './css.ts';

/** What the host calls a node: an element or text, and the scene node it draws as. */
export class HostNode {
  readonly attrs: Record<string, string> = {};
  readonly props: Record<string, unknown> = {};
  events: Renderer.Events | undefined;
  parent: HostNode | undefined;
  readonly children: HostNode[] = [];
  focused = false;
  /** Inputs only: the text shown, which the Model may reject, and the caret as a UTF-16 offset. */
  draft = '';
  caret = 0;
  /** Inputs only: the scene node drawing the text. */
  field: ShellNode | undefined;

  constructor(
    readonly tag: string,
    readonly scene: ShellNode,
  ) {}

  get disabled(): boolean {
    return 'disabled' in this.attrs;
  }
}

const TEXT = '#text';
const INTERACTIVE = new Set(['button', 'input', 'a']);
const isEditable = (n: HostNode) => n.tag === 'input' && !['hidden', 'checkbox', 'radio', 'button', 'submit'].includes(n.attrs.type ?? 'text');

export interface ShellHostOptions {
  /** The scene node to mount into. Whoever made it keeps ownership of it. */
  readonly scene: ShellNode;
  readonly onCommit?: (() => void) | undefined;
}

export interface ShellHost {
  readonly host: Renderer.Host<HostNode>;
  readonly root: HostNode;
  /** Implements the Commands in `HtmlCommand` (focus, blur, measure). */
  readonly htmlHost: Context.Service.Shape<typeof Html.Host>;
}

export function makeShellHost({ scene, onCommit }: ShellHostOptions): ShellHost {
  const dirty = new Set<HostNode>();

  /** Runs the innermost handler for `name` at or above `n`, as `Renderer.Host` requires. */
  const fire = (n: HostNode | undefined, name: string, payload: object, event?: { preventDefault(): void }): boolean => {
    for (let at = n; at; at = at.parent) {
      const handler = at.events?.handlers[name];
      if (handler === undefined) continue;
      if (at.events!.options[name]?.preventDefault === 'always') event?.preventDefault();
      at.events!.dispatch(name, handler, payload, (options) => {
        if (options.preventDefault === true) event?.preventDefault();
      });
      return true;
    }
    return false;
  };
  /** For events that don't bubble: focus, blur, pointerenter, pointerleave. */
  const fireAt = (n: HostNode, name: string, payload: object) => {
    if (n.events?.handlers[name] !== undefined) fire(n, name, payload);
  };

  const pointerPayload = (e?: Partial<PointerEvent>): Html.PointerPayload => ({
    button: e?.button ?? 0, x: e?.x ?? 0, y: e?.y ?? 0,
    shift: false, ctrl: false, alt: false, meta: false, pointerId: 1, pointerType: 'mouse',
  });

  const click = (n: HostNode, e?: PointerEvent) => {
    fire(n, 'click', pointerPayload(e), e);
    if (n.tag === 'button' && (n.attrs.type ?? 'submit') === 'submit' && !e?.defaultPrevented) submit(n);
  };

  const formOf = (n: HostNode | undefined): HostNode | undefined => (!n || n.tag === 'form' ? n : formOf(n.parent));
  const submit = (n: HostNode) => {
    const form = formOf(n);
    if (!form) return;
    const entries: Array<readonly [string, string]> = [];
    const collect = (at: HostNode) => {
      const name = at.attrs.name;
      if (at.tag === 'input' && name && !at.disabled) entries.push([name, isEditable(at) ? at.draft : (at.attrs.value ?? '')]);
      at.children.forEach(collect);
    };
    collect(form);
    fire(form, 'submit', { fields: Object.fromEntries(entries), entries });
  };

  const edit = (n: HostNode, event: KeyEvent) => {
    const before = n.draft.slice(0, n.caret);
    const after = n.draft.slice(n.caret);
    const lastOf = (text: string) => Array.from(text).at(-1)?.length ?? 0;
    const firstOf = (text: string) => Array.from(text)[0]?.length ?? 0;
    let draft = n.draft;
    let caret = n.caret;
    let inputType = '';
    if (event.key === 'Enter') return submit(n);
    if (event.key === 'Backspace') {
      const kept = event.ctrlKey ? before.replace(/\S*\s*$/, '') : before.slice(0, before.length - lastOf(before));
      draft = kept + after;
      caret = kept.length;
      inputType = 'deleteContentBackward';
    } else if (event.key === 'Delete') {
      draft = before + after.slice(firstOf(after));
      inputType = 'deleteContentForward';
    } else if (event.key === 'ArrowLeft') caret -= lastOf(before);
    else if (event.key === 'ArrowRight') caret += firstOf(after);
    else if (event.key === 'Home') caret = 0;
    else if (event.key === 'End') caret = n.draft.length;
    else if (event.text && !event.ctrlKey && !event.altKey && !event.metaKey && !/[\u0000-\u001f\u007f]/.test(event.text)) {
      draft = before + event.text + after;
      caret += event.text.length;
      inputType = 'insertText';
    } else return;
    event.preventDefault();
    const changed = draft !== n.draft;
    n.draft = draft;
    n.caret = caret;
    refresh(n);
    if (!changed) return;
    fire(n, 'input', { value: draft, checked: false, files: [], composing: false, inputType, selectionStart: caret, selectionEnd: caret });
    // A controlled input goes back to the Model's value if `update` refused the edit.
    if (n.props.value !== undefined) {
      setTimeout(() => {
        if (n.scene.disposed || n.props.value === undefined || n.draft === n.props.value) return;
        n.draft = String(n.props.value);
        n.caret = Math.min(n.caret, n.draft.length);
        refresh(n);
      }, 0);
    }
  };

  const keyPayload = (n: HostNode, event: KeyEvent) => ({
    key: event.key, code: '', shift: event.shiftKey, ctrl: event.ctrlKey, alt: event.altKey, meta: event.metaKey,
    composing: false, repeat: event.repeat, editable: isEditable(n),
    selectionStart: isEditable(n) ? n.caret : null, selectionEnd: isEditable(n) ? n.caret : null,
  });

  const keydown = (n: HostNode, event: KeyEvent) => {
    const handled = fire(n, 'keydown', keyPayload(n, event), event);
    if (handled) event.stopPropagation();
    if (event.defaultPrevented) return;
    if (isEditable(n)) edit(n, event);
    else if ((n.tag === 'button' || n.tag === 'a') && (event.key === 'Enter' || (event.key === ' ' && n.tag === 'button'))) {
      event.preventDefault();
      click(n);
    }
  };

  /** Recomputes the scene props of an element from its tag, attributes and handlers. */
  const apply = (n: HostNode) => {
    if (n === root || n.tag === TEXT || n.scene.disposed) return;
    const has = (name: string) => n.events?.handlers[name] !== undefined;
    // A popover is out of the page until its `popoverOpen` prop opens it.
    const closed = 'popover' in n.attrs && (n.props.popoverOpen === undefined || n.props.popoverOpen === false);
    const hidden = closed || 'hidden' in n.attrs || (n.tag === 'input' && n.attrs.type === 'hidden');
    const clickable = !n.disabled && (n.tag === 'button' || n.tag === 'a' || has('click'));
    const focusable = !n.disabled && !hidden &&
      (n.attrs.tabindex === undefined ? INTERACTIVE.has(n.tag) : Number(n.attrs.tabindex) >= 0);
    const className = classOf(n.tag, n.attrs.class);
    const style = { ...parseInlineStyle(n.attrs.style), ...(hidden ? { display: 'none' as const } : {}) };

    if (n.tag === 'shell-icon') {
      n.scene.setProps({ className, style, name: n.attrs.name, size: n.attrs.size ? Number(n.attrs.size) : undefined, color: n.attrs.color });
      return;
    }
    /** A handler that, as in `fire`, is the only one to see the event. */
    const on = (name: string) =>
      has(name) && !n.disabled
        ? (e: PointerEvent) => { e.stopPropagation(); fire(n, name, pointerPayload(e), e); }
        : undefined;
    // What `data-[x]:` and `aria-x:` classes look at. `hover:` and the like come from the node itself.
    const attributes = Object.fromEntries(Object.entries(n.attrs).filter(([name]) => /^(data|aria)-/.test(name)));
    n.scene.setProps({
      ...attributes,
      className, style, focusable,
      disabled: n.disabled,
      pressable: clickable,
      autoFocus: focusable && 'autofocus' in n.attrs,
      onHoverChange: has('pointerenter') || has('pointerleave')
        ? (hovered: boolean) => fireAt(n, hovered ? 'pointerenter' : 'pointerleave', pointerPayload())
        : undefined,
      onPointerDown: on('pointerdown'),
      onPointerUp: on('pointerup'),
      onPointerMove: on('pointermove'),
      onContextMenu: on('contextmenu'),
      onFocusChange: (focused: boolean) => {
        n.focused = focused;
        refresh(n);
        fireAt(n, focused ? 'focus' : 'blur', focused ? { focusVisible: true } : { disabled: n.disabled });
      },
      onClick: clickable ? (e: PointerEvent) => { e.stopPropagation(); click(n, e); } : n.disabled ? (e: PointerEvent) => e.stopPropagation() : undefined,
      onKeyDown: focusable || has('keydown') ? (e: KeyEvent) => keydown(n, e) : undefined,
      onKeyUp: has('keyup') ? (e: KeyEvent) => { e.stopPropagation(); fire(n, 'keyup', keyPayload(n, e), e); } : undefined,
    });

    // `truncate` and `line-clamp` sit on the element, but text is measured where it is drawn.
    const { numberOfLines, ellipsize } = n.scene.style;
    for (const child of n.children) if (child.tag === TEXT) child.scene.setProps({ style: { flexShrink: 1 }, numberOfLines, ellipsize });

    if (n.field) {
      const placeholder = n.draft === '' ? (n.attrs.placeholder ?? '') : '';
      n.field.setProps({
        className: 'flex-1', numberOfLines: 1, ellipsize: false,
        caretIndex: n.focused ? n.caret : -1,
        style: n.draft === '' ? { color: '#64748b' } : undefined,
        children: n.draft || placeholder,
      });
    }
  };
  /** Outside a flush: redraws right away. */
  const refresh = (n: HostNode) => apply(n);

  const root = new HostNode('#root', scene);

  const unlink = (n: HostNode) => {
    const siblings = n.parent?.children;
    if (siblings) siblings.splice(siblings.indexOf(n), 1);
    n.parent = undefined;
  };

  const host: Renderer.Host<HostNode> = {
    elements: [Html.name],
    controlled: new Set(['value']),
    // ui-kit mounts are typed for DOM elements, and a scene node isn't one.
    runsMounts: false,
    createElement(tag) {
      if (UNSUPPORTED_TAGS.has(tag)) throw new Error(`<${tag}> has no react-shell equivalent`);
      const n = new HostNode(tag, new ShellNode(tag === 'shell-icon' ? 'icon' : 'view'));
      if (tag === 'input') {
        n.field = new ShellNode('text');
        n.scene.appendChild(n.field);
      }
      dirty.add(n);
      return n;
    },
    createText(text) {
      const n = new HostNode(TEXT, new ShellNode('text', { style: { flexShrink: 1 } }, true));
      host.setText(n, text);
      return n;
    },
    createContainer: () => new HostNode('#container', new ShellNode('view')),
    setText(n, text) {
      n.scene.setText(text);
      // A blank view leaves an empty text node, which would still take part in `gap`.
      n.scene.setHidden(text === '');
    },
    setAttr(n, name, value) {
      if (value === undefined) delete n.attrs[name];
      else n.attrs[name] = value;
      dirty.add(n);
    },
    setProp(n, name, value) {
      n.props[name] = value;
      if (name === 'value' && isEditable(n) && value !== n.draft) {
        n.draft = value === undefined ? '' : String(value);
        n.caret = n.draft.length;
      }
      dirty.add(n);
    },
    insertBefore(parent, n, ref) {
      unlink(n);
      const at = ref ? parent.children.indexOf(ref) : parent.children.length;
      parent.children.splice(at, 0, n);
      n.parent = parent;
      dirty.add(parent);
      // React may have removed the container before Effect UI finished unmounting.
      if (parent.scene.disposed || n.scene.disposed) return;
      if (ref) parent.scene.insertBefore(n.scene, ref.scene);
      else parent.scene.appendChild(n.scene);
    },
    remove(n) {
      const parent = n.parent;
      unlink(n);
      dirty.delete(n);
      if (parent && !parent.scene.disposed) parent.scene.removeChild(n.scene);
      else n.scene.dispose();
    },
    parentOf: (n) => n.parent,
    nextOf: (n) => n.parent?.children[n.parent.children.indexOf(n) + 1],
    setEvents(n, handlers, dispatch, options) {
      n.events = { handlers, dispatch, options };
      dirty.add(n);
    },
    commit() {
      for (const n of dirty) apply(n);
      dirty.clear();
      onCommit?.();
    },
  };

  const nodeOf = (element: unknown) => element as HostNode;
  return {
    host,
    root,
    htmlHost: {
      focus: (element) => nodeOf(element).scene.focus(),
      blur: (element) => nodeOf(element).scene.blur(),
      scrollIntoView: () => {},
      measure: (element) => {
        const { x, y, width, height } = nodeOf(element).scene.rect;
        return { x, y, width, height, top: y, left: x, right: x + width, bottom: y + height };
      },
      select: () => {},
      requestSubmit: (element) => {
        submit(nodeOf(element));
        return formOf(nodeOf(element)) !== undefined;
      },
      showPicker: () => false,
    },
  };
}
