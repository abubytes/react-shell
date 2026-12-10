/** fzf-style matching: the query's letters in order, rewarding word starts and unbroken runs. */

export interface FuzzyMatch {
  score: number;
  /** Indices into the text of the matched characters, ascending. */
  positions: number[];
}

export interface Searchable {
  name: string;
  genericName?: string;
  comment?: string;
  exec?: string;
  keywords?: readonly string[];
  categories?: readonly string[];
}

export interface RankedItem<T> {
  item: T;
  score: number;
  /** Matched character indices in `item.name`, ascending; empty if other fields matched. */
  positions: number[];
}

const MATCH = 16;
const CONSECUTIVE = 8;
const BOUNDARY = 10;
const CAMEL = 7;
const GAP_START = 3;
const GAP_EXTEND = 1;
const EXACT = 40;
const PREFIX = 15;
/** A match averaging less than this per letter is scattered noise. */
const MIN_PER_CHAR = 13;
const MAX_TEXT = 128;

/** Lowercases and strips accents one code unit at a time, so indices still line up. */
function foldChars(text: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < text.length; i++) out.push(text[i]!.normalize('NFD')[0]!.toLowerCase());
  return out;
}

const isWordChar = (char: string) => /[\p{L}\p{N}]/u.test(char);

function boundaryBonus(text: string, index: number): number {
  if (index === 0) return BOUNDARY;
  const before = text[index - 1]!;
  const char = text[index]!;
  if (!isWordChar(char)) return 0;
  if (!isWordChar(before)) return BOUNDARY;
  if (/\p{Ll}/u.test(before) && /\p{Lu}/u.test(char)) return CAMEL;
  return 0;
}

/** Best alignment of `query` in `text`, or null. Ignores case and accents. */
export function fuzzyMatch(query: string, text: string): FuzzyMatch | null {
  const target = text.slice(0, MAX_TEXT);
  const q = foldChars(query.normalize('NFC').trim());
  const t = foldChars(target);
  if (q.length === 0) return { score: 0, positions: [] };
  if (q.length > t.length) return null;

  // scores[i][j]: best score with q[i] matched at t[j]. from[i][j]: where q[i-1] matched.
  const scores: number[][] = [];
  const from: number[][] = [];
  for (let i = 0; i < q.length; i++) {
    const row = new Array<number>(t.length).fill(-Infinity);
    const back = new Array<number>(t.length).fill(-1);
    for (let j = i; j < t.length; j++) {
      if (q[i] !== t[j]) continue;
      const bonus = boundaryBonus(target, j);
      if (i === 0) {
        row[j] = MATCH + bonus * 2 - Math.min(j, 8);
        continue;
      }
      for (let k = i - 1; k < j; k++) {
        const previous = scores[i - 1]![k]!;
        if (previous === -Infinity) continue;
        const gap = j - k - 1;
        const link = gap === 0 ? CONSECUTIVE : -(GAP_START + (gap - 1) * GAP_EXTEND);
        const score = previous + MATCH + bonus + link;
        if (score > row[j]!) {
          row[j] = score;
          back[j] = k;
        }
      }
    }
    scores.push(row);
    from.push(back);
  }

  const last = scores[q.length - 1]!;
  let end = -1;
  for (let j = 0; j < last.length; j++) {
    if (last[j]! > (end === -1 ? -Infinity : last[end]!)) end = j;
  }
  if (end === -1 || last[end]! < q.length * MIN_PER_CHAR) return null;

  const positions: number[] = [];
  for (let i = q.length - 1, j = end; i >= 0; i--) {
    positions.unshift(j);
    j = from[i]![j]!;
  }

  let score = last[end]!;
  if (t.slice(0, q.length).join('') === q.join('')) score += q.length === t.length ? EXACT : PREFIX;
  // Nudges "Files" above "Files Extension Manager".
  score -= Math.min(10, (t.length - q.length) * 0.2);
  return { score, positions };
}

/** Like `fuzzyMatch`, but only at the start of a word: for prose, where fuzziness is noise. */
function wordMatch(query: string, text: string): number {
  const q = foldChars(query).join('');
  const t = foldChars(text).join('');
  for (let at = t.indexOf(q); at !== -1; at = t.indexOf(q, at + 1)) {
    if (at === 0 || !isWordChar(t[at - 1]!)) return q.length * (MATCH + CONSECUTIVE);
  }
  return 0;
}

const commandName = (exec: string) => (exec.trim().split(/\s+/)[0] ?? '').split('/').pop() ?? '';

/**
 * Items matching every word of `query`, best first. A name match outranks the same match
 * in any other field. An empty query keeps all items in their original order.
 */
export function rankItems<T extends Searchable>(items: readonly T[], query: string): RankedItem<T>[] {
  const terms = query.normalize('NFC').split(/\s+/).filter(Boolean);
  if (terms.length === 0) return items.map((item) => ({ item, score: 0, positions: [] }));

  const ranked: RankedItem<T>[] = [];
  for (const item of items) {
    let total = 0;
    const positions = new Set<number>();
    const matchesAll = terms.every((term) => {
      const byName = fuzzyMatch(term, item.name);
      const nameScore = byName?.score ?? 0;
      const otherScore = Math.max(
        (fuzzyMatch(term, item.genericName ?? '')?.score ?? 0) * 0.7,
        (fuzzyMatch(term, commandName(item.exec ?? ''))?.score ?? 0) * 0.65,
        ...(item.keywords ?? []).map((keyword) => wordMatch(term, keyword) * 0.6),
        ...(item.categories ?? []).map((category) => wordMatch(term, category) * 0.4),
        wordMatch(term, item.comment ?? '') * 0.35,
      );
      if (nameScore > 0) for (const at of byName!.positions) positions.add(at);
      const best = Math.max(nameScore, otherScore);
      total += best;
      return best > 0;
    });
    if (matchesAll) ranked.push({ item, score: total, positions: [...positions].sort((a, b) => a - b) });
  }
  // Array sort is stable, so ties keep the caller's order.
  return ranked.sort((a, b) => b.score - a.score);
}

/** Splits `text` into alternating runs, for drawing matched characters differently. */
export function highlightRuns(text: string, positions: readonly number[]): Array<{ text: string; matched: boolean }> {
  const marked = new Set(positions);
  const runs: Array<{ text: string; matched: boolean }> = [];
  for (let i = 0; i < text.length; i++) {
    const matched = marked.has(i);
    const run = runs[runs.length - 1];
    if (run && run.matched === matched) run.text += text[i];
    else runs.push({ text: text[i]!, matched });
  }
  return runs;
}
