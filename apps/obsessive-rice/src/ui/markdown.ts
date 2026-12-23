// The subset of CommonMark that Qt's Text.MarkdownText draws in task bodies,
// turned into Pango markup for <Text markup>: headings, bullet and numbered
// lists, bold, italic, inline code, links (accent colour), hard line breaks.
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function inline(src: string, linkColor: string, mono: string): string {
  const parts: string[] = [];
  // code spans first, so nothing inside them is touched
  const re = /`([^`]+)`/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    parts.push(rich(src.slice(last, m.index), linkColor));
    parts.push(`<span font_family="${mono}">${esc(m[1]!)}</span>`);
    last = m.index + m[0].length;
  }
  parts.push(rich(src.slice(last), linkColor));
  return parts.join('');
}

function rich(s: string, linkColor: string): string {
  let out = esc(s);
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, t) => `<span foreground="${linkColor}">${t}</span>`);
  out = out.replace(/(^|[^\w])(https?:\/\/[^\s<]+)/g, (_m, pre, url) => `${pre}<span foreground="${linkColor}">${url}</span>`);
  out = out.replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, (_m, a, b) => `<b>${a ?? b}</b>`);
  out = out.replace(/(^|[^*\w])\*([^*\s][^*]*)\*(?!\w)|(^|[^_\w])_([^_\s][^_]*)_(?!\w)/g, (_m, p1, a, p2, b) => `${p1 ?? p2 ?? ''}<i>${a ?? b}</i>`);
  out = out.replace(/~~([^~]+)~~/g, '<s>$1</s>');
  return out;
}

/** One markdown block (no blank lines inside) as Pango markup. */
export function markdownBlock(block: string, o: { linkColor: string; mono: string; size: number }): string {
  const lines = block.split('\n');
  const out: string[] = [];
  for (const raw of lines) {
    const line = raw.replace(/ {2,}$/, '');
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      const scale = [1.5, 1.3, 1.15, 1, 1, 1][h[1]!.length - 1]!;
      out.push(`<span size="${Math.round(o.size * scale * 1024)}" weight="bold">${inline(h[2]!, o.linkColor, o.mono)}</span>`);
      continue;
    }
    const li = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (li) {
      const depth = Math.floor(li[1]!.replace(/\t/g, '    ').length / 2);
      const bullet = /\d/.test(li[2]!) ? li[2]! : depth % 2 ? '◦' : '•';
      const box = /^\[( |x|X)\]\s+(.*)$/.exec(li[3]!);
      const body = box ? (box[1] === ' ' ? '☐ ' : '☒ ') + box[2] : li[3]!;
      out.push(`${'    '.repeat(depth)}${esc(bullet)} ${inline(body, o.linkColor, o.mono)}`);
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      out.push(`<i>${inline(line.replace(/^\s*>\s?/, ''), o.linkColor, o.mono)}</i>`);
      continue;
    }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      out.push('───');
      continue;
    }
    out.push(inline(line, o.linkColor, o.mono));
  }
  return out.join('\n');
}
