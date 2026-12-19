/**
 * Loose orders (#505): a move that skips the formation a mixed group would
 * otherwise take. Desktop: Ctrl or Alt (Option, or Cmd on a Mac) held with
 * the right-click. Touch: tap the same spot twice quickly; the second tap
 * re-sends the order loose.
 */

/** Is this right-click a loose order? */
export const looseKey = (e: { altKey: boolean; ctrlKey: boolean; metaKey: boolean }): boolean => e.altKey || e.ctrlKey || e.metaKey;

/** Two order taps this close in time (ms) and on screen (px) make a loose order. */
export const DOUBLE_TAP_MS = 320;
export const DOUBLE_TAP_PX = 24;

/** Remembers the last order tap; `hit` says whether this one is its double. */
export class DoubleTap {
  private t = -Infinity;
  private x = 0;
  private y = 0;

  hit(t: number, x: number, y: number): boolean {
    const dbl = t - this.t < DOUBLE_TAP_MS && Math.hypot(x - this.x, y - this.y) < DOUBLE_TAP_PX;
    // a third tap starts over, so tap-tap-tap isn't two loose orders
    this.t = dbl ? -Infinity : t;
    this.x = x;
    this.y = y;
    return dbl;
  }

  reset(): void {
    this.t = -Infinity;
  }
}
