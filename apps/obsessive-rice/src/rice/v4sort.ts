// Array.prototype.sort as Qt's V4 engine runs it: qv4arraydata.cpp sorts with
// sortHelper, Qt 4's qSortHelper quicksort (not stable), with
// less(a, b) = comparefn(a, b) < 0. The rice's JS relies on it without knowing:
// storyRows.js compares two unranked tasks as Infinity - Infinity = NaN, which
// Bun's stable sort reads as "keep order" and V4 as "neither is less". So the QML
// shows a different, but fixed, order; the port sorts the same way to match it.
type Less<T> = (a: T, b: T) => boolean;

function swap<T>(a: T[], i: number, j: number) {
  const t = a[i]!;
  a[i] = a[j]!;
  a[j] = t;
}

// qv4arraydata.cpp sortHelper: Qt 4's qSortHelper quicksort, kept in V4.
function qSortHelper<T>(a: T[], start: number, end: number, less: Less<T>) {
  for (;;) {
    const span = end - start;
    if (span < 2) return;
    end--;
    let low = start;
    let high = end - 1;
    const pivot = start + Math.floor(span / 2);
    if (less(a[end]!, a[start]!)) swap(a, end, start);
    if (span === 2) return;
    if (less(a[pivot]!, a[start]!)) swap(a, pivot, start);
    if (less(a[end]!, a[pivot]!)) swap(a, end, pivot);
    if (span === 3) return;
    swap(a, pivot, end);
    while (low < high) {
      while (low < high && less(a[low]!, a[end]!)) low++;
      while (high > low && less(a[end]!, a[high]!)) high--;
      if (low < high) {
        swap(a, low, high);
        low++;
        high--;
      } else break;
    }
    if (less(a[low]!, a[end]!)) low++;
    swap(a, end, low);
    qSortHelper(a, start, low, less);
    start = low + 1;
    end++;
  }
}

/** Sorts `a` in place the way QML's JS engine would, and returns it. */
export function v4sort<T>(a: T[], cmp?: (x: T, y: T) => number): T[] {
  // V4 sorts undefined to the end and compares the rest; without a comparator, as strings.
  const defined = a.filter((v) => v !== undefined);
  const undef = a.length - defined.length;
  const less: Less<T> = cmp ? (x, y) => Number(cmp(x, y)) < 0 : (x, y) => String(x) < String(y);
  const n = defined.length;
  if (n > 1) qSortHelper(defined, 0, n, less);
  for (let i = 0; i < n; i++) a[i] = defined[i]!;
  for (let i = n; i < n + undef; i++) a[i] = undefined as T;
  return a;
}
