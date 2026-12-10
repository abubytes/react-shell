import { describe, expect, test } from 'bun:test';
import { parseClassToken, mergeStyles, parseColor, rgbaToCss, styleToCss, tw, type RGBA, usesFlag, variantRules } from './index.ts';

const css = (input: string) => {
  const c = parseColor(input);
  return c && rgbaToCss(c);
};
const color = (input: string): RGBA => parseColor(input)!;

describe('parseColor', () => {
  test('hex in all four lengths', () => {
    expect(parseColor('#fff')).toEqual({ r: 1, g: 1, b: 1, a: 1 });
    expect(css('#f008')).toBe('rgba(255, 0, 0, 0.5333)');
    expect(css('#1e1e2e')).toBe('rgba(30, 30, 46, 1)');
    expect(css('#1E1E2E80')).toBe('rgba(30, 30, 46, 0.502)');
  });

  test('rgb() and rgba()', () => {
    expect(css('rgb(10, 20, 30)')).toBe('rgba(10, 20, 30, 1)');
    expect(css('rgba(10,20,30,0.5)')).toBe('rgba(10, 20, 30, 0.5)');
    expect(css('rgb(10 20 30 / 50%)')).toBe('rgba(10, 20, 30, 0.5)');
  });

  test('keywords and tokens', () => {
    expect(parseColor('transparent')).toEqual({ r: 0, g: 0, b: 0, a: 0 });
    expect(css('black')).toBe('rgba(0, 0, 0, 1)');
    expect(css('zinc-900')).toBe('rgba(24, 24, 27, 1)');
    expect(css('zinc-900/80')).toBe('rgba(24, 24, 27, 0.8)');
    expect(css('white/10')).toBe('rgba(255, 255, 255, 0.1)');
    expect(css('indigo-500/90')).toBe('rgba(99, 102, 241, 0.9)');
    expect(css('rose-400')).toBe('rgba(251, 113, 133, 1)');
    expect(css('emerald-400')).toBe('rgba(52, 211, 153, 1)');
    expect(css('amber-400')).toBe('rgba(251, 191, 36, 1)');
    expect(css('sky-400')).toBe('rgba(56, 189, 248, 1)');
    expect(css('slate-950')).toBe('rgba(2, 6, 23, 1)');
    expect(css('catppuccin-base')).toBe('rgba(30, 30, 46, 1)');
    expect(css('[#1e1e2e]/90')).toBe('rgba(30, 30, 46, 0.9)');
    expect(css('white/[0.06]')).toBe('rgba(255, 255, 255, 0.06)');
  });

  test('every family has all eleven shades', () => {
    const families =
      'zinc slate neutral gray stone red rose orange amber yellow lime green emerald teal cyan sky blue indigo violet purple fuchsia pink';
    for (const family of families.split(' ')) {
      for (const shade of [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]) {
        expect(parseColor(`${family}-${shade}`)).not.toBeNull();
      }
    }
  });

  test('rejects junk', () => {
    for (const bad of ['', 'nope', '#12', '#12345', '#ggg', 'rgb(1,2)', 'rgb(a,b,c)', 'zinc-901', 'zinc-900/x', 'constructor', '__proto__']) {
      expect(parseColor(bad)).toBeNull();
    }
  });
});

describe('tw: layout', () => {
  test('flex container', () => {
    expect(tw('flex items-center justify-between gap-2')).toEqual({
      display: 'flex',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    });
    expect(tw('flex-col flex').flexDirection).toBe('column');
    expect(tw('flex flex-col').flexDirection).toBe('column');
  });

  test('flex item utilities', () => {
    expect(tw('flex-1').flex).toBe(1);
    expect(tw('flex-none')).toEqual({ flexGrow: 0, flexShrink: 0, flexBasis: 'auto' });
    expect(tw('flex-none flex-1')).toEqual({ flex: 1 });
    expect(tw('flex-1 flex-none').flex).toBeUndefined();
    expect(tw('shrink flex-none').flexShrink).toBe(1);
    expect(tw('grow shrink-0 flex-wrap self-end')).toEqual({
      flexGrow: 1,
      flexShrink: 0,
      flexWrap: 'wrap',
      alignSelf: 'flex-end',
    });
  });

  test('position and stacking', () => {
    expect(tw('absolute inset-0 z-50 overflow-hidden')).toEqual({
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      zIndex: 50,
      overflow: 'hidden',
    });
    expect(tw('relative top-2 -right-1 bottom-1/2 left-[7px]')).toEqual({
      position: 'relative',
      top: 8,
      right: -4,
      bottom: '50%',
      left: 7,
    });
    expect(tw('hidden').display).toBe('none');
    expect(tw('gap-x-2 gap-y-1.5')).toEqual({ columnGap: 8, rowGap: 6 });
  });
});

describe('tw: sizing and spacing', () => {
  test('spacing scale', () => {
    expect(tw('p-0.5').padding).toBe(2);
    expect(tw('p-1').padding).toBe(4);
    expect(tw('p-1.5').padding).toBe(6);
    expect(tw('p-2').padding).toBe(8);
    expect(tw('px-1 py-2 pt-3 pr-4 pb-5 pl-6')).toEqual({
      paddingHorizontal: 4,
      paddingVertical: 8,
      paddingTop: 12,
      paddingRight: 16,
      paddingBottom: 20,
      paddingLeft: 24,
    });
    expect(tw('m-1 mx-auto my-2 -mt-1 mr-3 mb-4 ml-px')).toEqual({
      margin: 4,
      marginHorizontal: 'auto',
      marginVertical: 8,
      marginTop: -4,
      marginRight: 12,
      marginBottom: 16,
      marginLeft: 1,
    });
  });

  test('keywords, fractions and arbitrary values', () => {
    expect(tw('w-full h-auto')).toEqual({ width: '100%', height: 'auto' });
    expect(tw('w-1/2').width).toBe('50%');
    expect(tw('w-1/3').width).toBe('33.333333%');
    expect(tw('w-[420px] h-[44px] px-[14px] rounded-[14px]')).toEqual({
      width: 420,
      height: 44,
      paddingHorizontal: 14,
      borderRadius: 14,
    });
    expect(tw('w-[75%]').width).toBe('75%');
    expect(tw('size-8')).toEqual({ width: 32, height: 32 });
    expect(tw('min-w-0 max-w-md min-h-[10px] max-h-full')).toEqual({
      minWidth: 0,
      maxWidth: 448,
      minHeight: 10,
      maxHeight: '100%',
    });
  });
});

describe('tw: visuals', () => {
  test('backgrounds', () => {
    expect(tw('bg-zinc-900/80').backgroundColor).toEqual(color('zinc-900/80'));
    expect(tw('bg-[#1e1e2e]/90').backgroundColor).toEqual(color('#1e1e2e/90'));
    expect(tw('bg-[rgb(1,2,3)]').backgroundColor).toEqual(color('rgb(1,2,3)'));
  });

  test('gradients in any class order', () => {
    const expected = {
      angleDeg: 135,
      stops: [
        { offset: 0, color: color('indigo-500') },
        { offset: 0.5, color: color('purple-500') },
        { offset: 1, color: color('pink-500') },
      ],
    };
    expect(tw('bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500').backgroundGradient).toEqual(expected);
    expect(tw('to-pink-500 from-indigo-500 via-purple-500 bg-gradient-to-br').backgroundGradient).toEqual(expected);
    for (const [dir, angle] of [['r', 90], ['l', 270], ['t', 0], ['b', 180], ['tr', 45]] as const) {
      expect(tw(`bg-gradient-to-${dir} from-black to-white`).backgroundGradient?.angleDeg).toBe(angle);
    }
  });

  test('gradient with one stop fades out', () => {
    expect(tw('bg-gradient-to-r from-sky-400').backgroundGradient?.stops[1]?.color).toEqual({
      ...color('sky-400'),
      a: 0,
    });
  });

  test('borders and radius', () => {
    expect(tw('border border-white/10')).toEqual({ borderWidth: 1, borderColor: color('white/10') });
    expect(tw('border-0').borderWidth).toBe(0);
    expect(tw('border-2').borderWidth).toBe(2);
    expect(tw('border-4').borderWidth).toBe(4);
    expect(tw('border-t border-r-2 border-b border-l-4')).toEqual({
      borderTopWidth: 1,
      borderRightWidth: 2,
      borderBottomWidth: 1,
      borderLeftWidth: 4,
    });
    const radii = { '': 4, '-sm': 2, '-md': 6, '-lg': 8, '-xl': 12, '-2xl': 16, '-3xl': 24, '-full': 9999, '-none': 0 };
    for (const [suffix, px] of Object.entries(radii)) {
      expect(tw(`rounded${suffix}`).borderRadius).toBe(px);
    }
    expect(tw('rounded-t-lg')).toEqual({ borderTopLeftRadius: 8, borderTopRightRadius: 8 });
  });

  test('shadows, opacity, blur', () => {
    expect(tw('shadow-lg').shadow).toEqual({
      offsetX: 0,
      offsetY: 10,
      blur: 15,
      spread: -3,
      color: { r: 0, g: 0, b: 0, a: 0.1 },
    });
    for (const name of ['shadow', 'shadow-sm', 'shadow-md', 'shadow-xl', 'shadow-2xl']) {
      expect(tw(name).shadow!.color.a).toBeGreaterThan(0);
    }
    expect(tw('shadow-none').shadow!.color.a).toBe(0);
    expect(tw('shadow-black/50 shadow-lg').shadow!.color.a).toBe(0.5);
    expect(tw('opacity-50').opacity).toBe(0.5);
    expect(tw('backdrop-blur-sm').backdropBlur).toBe(4);
    expect(tw('backdrop-blur-xl').backdropBlur).toBe(24);
  });

  test('transforms accumulate', () => {
    expect(tw('scale-95 translate-x-2 -translate-y-1 rotate-45').transform).toEqual({
      scale: 0.95,
      translateX: 8,
      translateY: -4,
      rotateDeg: 45,
    });
    expect(tw('-rotate-12').transform).toEqual({ rotateDeg: -12 });
  });
});

describe('tw: typography and cursor', () => {
  test('sizes and colors share the text- prefix', () => {
    expect(tw('text-sm')).toEqual({ fontSize: 14, lineHeight: 20 });
    expect(tw('text-3xl').fontSize).toBe(30);
    expect(tw('text-[13px]')).toEqual({ fontSize: 13 });
    expect(tw('text-rose-400').color).toEqual(color('rose-400'));
    expect(tw('text-white/70').color).toEqual(color('white/70'));
    expect(tw('text-[#cdd6f4]').color).toEqual(color('#cdd6f4'));
  });

  test('weight, family, alignment', () => {
    expect(tw('font-semibold text-center').fontWeight).toBe('semibold');
    expect(tw('text-right').textAlign).toBe('right');
    expect(tw('font-mono').fontFamily).toContain('monospace');
    expect(tw('font-sans').fontFamily).toContain('sans-serif');
  });

  test('leading and tracking resolve against the font size in any order', () => {
    expect(tw('leading-tight text-xl').lineHeight).toBe(25);
    expect(tw('leading-6 text-xs').lineHeight).toBe(24);
    expect(tw('tracking-wide text-xl').letterSpacing).toBe(0.5);
    expect(tw('tracking-[2px]').letterSpacing).toBe(2);
  });

  test('truncation and cursor', () => {
    expect(tw('truncate')).toEqual({ numberOfLines: 1, ellipsize: true, overflow: 'hidden' });
    expect(tw('line-clamp-3').numberOfLines).toBe(3);
    expect(tw('cursor-pointer').cursor).toBe('pointer');
    expect(tw('cursor-default').cursor).toBe('default');
  });
});

describe('tw: robustness', () => {
  test('empty input', () => {
    expect(tw()).toEqual({});
    expect(tw('   ')).toEqual({});
  });

  test('ignores unknown, variant and malformed classes', () => {
    const junk = 'nope hover:bg-red-500 w-[abc] p-auto p-1/2 w-1/0 -p-2 bg- text- constructor __proto__ toString [ ]';
    expect(tw(junk)).toEqual({});
  });

  test('later classes win', () => {
    expect(tw('p-2 p-4').padding).toBe(16);
  });

  test('results are cached and frozen', () => {
    const a = tw('p-4 bg-black scale-95');
    expect(tw('p-4 bg-black scale-95')).toBe(a);
    expect(Object.isFrozen(a)).toBe(true);
    expect(Object.isFrozen(a.backgroundColor)).toBe(true);
    expect(Object.isFrozen(a.transform)).toBe(true);
  });
});

describe('mergeStyles', () => {
  test('style overrides className and skips falsy entries', () => {
    expect(mergeStyles('p-4 opacity-50', [false, { opacity: 1 }, null, undefined, { width: 10 }])).toEqual({
      padding: 16,
      opacity: 1,
      width: 10,
    });
    expect(mergeStyles(undefined, { width: 1 })).toEqual({ width: 1 });
    expect(mergeStyles()).toEqual({});
  });

  test('a later shorthand replaces earlier sides', () => {
    expect(mergeStyles('px-4 pt-2', { padding: 0 })).toEqual({ padding: 0 });
    expect(mergeStyles('p-4', { paddingLeft: 1 })).toEqual({ padding: 16, paddingLeft: 1 });
    expect(mergeStyles('shrink-0', { flex: 1 })).toEqual({ flex: 1 });
  });

  test('merges transforms without touching the cache', () => {
    expect(mergeStyles('scale-95', { transform: { translateX: 4 } }).transform).toEqual({
      scale: 0.95,
      translateX: 4,
    });
    expect(tw('scale-95').transform).toEqual({ scale: 0.95 });
    const copy = mergeStyles('p-4');
    copy.padding = 1;
    expect(tw('p-4').padding).toBe(16);
  });
});

describe('styleToCss', () => {
  test('sets Yoga-compatible defaults', () => {
    expect(styleToCss({})).toMatchObject({
      display: 'flex',
      boxSizing: 'border-box',
      flexDirection: 'column',
      flexShrink: 0,
      position: 'relative',
      minWidth: 0,
      borderTopWidth: 0,
    });
  });

  test('expands box shorthands by specificity', () => {
    expect(styleToCss(tw('pl-1 px-2 p-4 gap-2 gap-x-1 border border-b-2 rounded-lg rounded-tl-none'))).toMatchObject({
      paddingTop: 16,
      paddingRight: 8,
      paddingBottom: 16,
      paddingLeft: 4,
      rowGap: 8,
      columnGap: 4,
      borderTopWidth: 1,
      borderBottomWidth: 2,
      borderTopLeftRadius: 0,
      borderTopRightRadius: 8,
    });
  });

  test('flex shorthand', () => {
    expect(styleToCss(tw('flex-1'))).toMatchObject({ flexGrow: 1, flexShrink: 1, flexBasis: '0%' });
    expect(styleToCss(tw('flex-1 shrink-0')).flexShrink).toBe(0);
  });

  test('colors, gradient, shadow, transform, blur', () => {
    const out = styleToCss(
      tw('bg-zinc-900/80 text-white bg-gradient-to-r from-black to-white shadow-lg scale-95 translate-x-1 rotate-45 backdrop-blur-md'),
    );
    expect(out.backgroundColor).toBe('rgba(24, 24, 27, 0.8)');
    expect(out.color).toBe('rgba(255, 255, 255, 1)');
    expect(out.backgroundImage).toBe('linear-gradient(90deg, rgba(0, 0, 0, 1) 0%, rgba(255, 255, 255, 1) 100%)');
    expect(out.boxShadow).toBe('0px 10px 15px -3px rgba(0, 0, 0, 0.1)');
    expect(out.transform).toBe('translate(4px, 0px) rotate(45deg) scale(0.95, 0.95)');
    expect(out.backdropFilter).toBe('blur(12px)');
    expect(styleToCss(tw('shadow-none')).boxShadow).toBe('none');
  });

  test('string colors are normalized or passed through', () => {
    expect(styleToCss({ color: 'sky-400' }).color).toBe('rgba(56, 189, 248, 1)');
    expect(styleToCss({ color: 'currentColor' }).color).toBe('currentColor');
  });

  test('typography units', () => {
    expect(styleToCss(tw('text-sm font-semibold'))).toMatchObject({
      fontSize: 14,
      lineHeight: '20px',
      fontWeight: 600,
    });
  });

  test('ellipsis and line clamp', () => {
    expect(styleToCss(tw('truncate'))).toMatchObject({
      display: 'block',
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
    });
    expect(styleToCss(tw('line-clamp-2'))).toMatchObject({ display: '-webkit-box', WebkitLineClamp: 2 });
  });

  test('hidden wins over truncation', () => {
    expect(styleToCss(tw('hidden truncate')).display).toBe('none');
  });

  test('never emits undefined', () => {
    expect(Object.values(styleToCss({}))).not.toContain(undefined);
  });
});

describe('variants', () => {
  const size = (className: string, state = {}) => tw(className, state).padding;

  test('apply last, and only when they hold', () => {
    const cls = 'hover:p-2 p-1 data-[side=top]:p-3 aria-selected:p-4 disabled:p-5 active:p-6 focus:p-7 sm:p-9 not-hover:p-9';
    expect(size(cls)).toBe(4);
    expect(size(cls, { hovered: true })).toBe(8);
    expect(size(cls, { hovered: true, attributes: { 'data-side': 'top' } })).toBe(12);
    expect(size(cls, { attributes: { 'data-side': 'left' } })).toBe(4);
    expect(size(cls, { attributes: { 'aria-selected': 'true' } })).toBe(16);
    expect(size(cls, { attributes: { 'aria-selected': 'false' } })).toBe(4);
    expect(size(cls, { disabled: true })).toBe(20);
    expect(size(cls, { pressed: true })).toBe(24);
    expect(size(cls, { focused: true })).toBe(28);
  });

  test('can be combined, and test for attributes of any value', () => {
    expect(size('hover:data-[open]:p-2', { hovered: true })).toBeUndefined();
    expect(size('hover:data-[open]:p-2', { hovered: true, attributes: { 'data-open': '' } })).toBe(8);
    expect(size('data-open:p-2', { attributes: { 'data-open': 'false' } })).toBe(8);
    expect(size('data-[x=a:b]:p-2', { attributes: { 'data-x': 'a:b' } })).toBe(8);
  });

  test('split outside brackets', () => {
    expect(parseClassToken('hover:data-[a:b]:bg-[#fff]')).toEqual({ variants: ['hover', 'data-[a:b]'], utility: 'bg-[#fff]' });
    expect(usesFlag('p-1 data-[x]:hover:p-2', 'hovered')).toBe(true);
    expect(usesFlag('p-1 hover', 'hovered')).toBe(false);
  });

  test('as CSS rules', () => {
    expect(variantRules('p-1 hover:p-2 data-[side=top]:p-3 aria-selected:disabled:p-4 sm:p-9 m-1')).toEqual([
      { selector: '', classes: 'p-1 m-1' },
      { selector: ':hover', classes: 'p-2' },
      { selector: '[data-side="top"]', classes: 'p-3' },
      { selector: '[aria-selected="true"]:disabled', classes: 'p-4' },
    ]);
  });
});
