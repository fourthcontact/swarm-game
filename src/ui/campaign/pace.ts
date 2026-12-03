/**
 * The run map's frame pacing (#386). While something moves under your hand (a drag,
 * a camera flight, a march, the turn's animation, the tour) every frame is drawn.
 * Otherwise the map draws at most about 60 times a second: a 60 Hz screen is unchanged,
 * a 120 Hz one draws every other frame.
 */

/** The idle frame interval, in ms. */
export const IDLE_MS = 1000 / 60;
/** How early a frame may come and still count (rAF timestamps jitter by a ms or two). */
const SLACK_MS = 4;

export class FramePace {
  private next = -Infinity;

  /** Draw this frame? `now` in ms. */
  due(now: number, busy: boolean): boolean {
    if (!busy && now < this.next - SLACK_MS) return false;
    // Keep to the 60 Hz grid while it's met, so a 90 Hz screen draws two frames in three, not one in two.
    this.next = now - this.next > IDLE_MS ? now + IDLE_MS : this.next + IDLE_MS;
    return true;
  }
}
