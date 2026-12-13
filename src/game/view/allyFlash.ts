/**
 * An order onto an ally's nest (#410): your dots can't take it, they help hold
 * it. So the order shows the ally's chevron, big and bright, settling onto the
 * one the nest always wears: "reinforce", not "attack".
 */
import { WHITE } from '../../content/factions';
import { MATCH_RGB } from '../../render/palette';
import type { Renderer } from '../../render/renderer';
import { allyChevron } from '../../render/scene';
import type { World } from '../../sim/world';

/** seconds the flash takes to settle */
export const ALLY_FLASH_SECS = 0.7;

export class AllyFlash {
  private readonly list: { nest: number; owner: number; t0: number }[] = [];

  /**
   * Flash nest `nest`'s chevron from `time` (s), while `owner` (the ally) still
   * holds it; a second order on it starts it again.
   */
  add(nest: number, owner: number, time: number): void {
    const f = this.list.find((x) => x.nest === nest);
    if (f) (f.t0 = time), (f.owner = owner);
    else this.list.push({ nest, owner, t0: time });
  }

  /** How many flashes are running (for tests). */
  get size(): number {
    return this.list.length;
  }

  /** Each frame, after the world: draw the running flashes and drop the finished ones. */
  draw(r: Renderer, w: World, time: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const { nest, owner, t0 } = this.list[i];
      const k = (time - t0) / ALLY_FLASH_SECS;
      const n = w.nests[nest];
      // taken or lost mid-flash: it no longer says "friendly"
      if (k >= 1 || !n || n.owner !== owner) {
        this.list.splice(i, 1);
        continue;
      }
      // starts half again as big, eases down onto the resting chevron as it fades
      const e = 1 - (1 - k) * (1 - k);
      allyChevron(r, w, n, MATCH_RGB[owner] ?? WHITE, 1.5 - 0.5 * e, 1 - e);
    }
  }
}
