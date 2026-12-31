// Qt Quick geometry rules the port reproduces by hand (Yoga rounds every box to whole pixels).

/** First device pixel an unantialiased Qt quad starting at `v` covers: the scene graph fills the
 * pixels whose centres fall inside the quad, so pixel p is in iff p + 0.5 >= v. */
export const qtSnap = (v: number) => Math.ceil(v - 0.5) + 0; // + 0: never -0

/** Device pixels [L, R) an unantialiased Qt quad at x with width w covers (Rectangle radius 0,
 * Image smooth: false). Abutting quads (x2 = x + w) share the edge pixel-exactly: R1 === L2. */
export function qtSpan(x: number, w: number): [number, number] {
  return [qtSnap(x), Math.max(qtSnap(x), qtSnap(x + w))];
}

/** A fractional position as a whole-pixel layout position plus a draw-time translate. */
export function pinned(pos: number): { at: number; shift: number } {
  const at = Math.floor(pos);
  return { at, shift: pos - at };
}

/** Put a box of whole-pixel `size` so its centre lands on the fractional `centre` (Qt rotates and
 * centres about the item's exact centre): layout at `at`, translate by `shift` (0 <= shift < 1). */
export function centred(centre: number, size: number): { at: number; shift: number } {
  return pinned(centre - size / 2);
}
