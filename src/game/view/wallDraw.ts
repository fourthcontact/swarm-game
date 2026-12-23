/**
 * Drawn walls on screen (#534): drawing a stroke and sending the `wall`
 * order. What it draws (every wall, and the preview while drawing) lives in
 * wallArt.ts, loaded only in matches with walls on, to keep the main chunk
 * small (#197).
 *
 * Desktop: with 2+ Shields selected, a right-button drag draws a wall (a
 * right-click is still a move, and a right-button hold still opens the flag
 * wheel). Both modes: the Wall button arms drawing; then a drag draws, and a
 * click or tap on one of your nests rings it. Esc, a right-click or the
 * button again cancels.
 */
import { Lazy } from '../../app/lazy';
import { Kind, WALLS } from '../../sim/constants';
import type { Command } from '../../sim/commands';
import type { FxEvent, Nest, World } from '../../sim/world';
import type { Services } from './index';

/** What drawing needs from the match view. */
export interface WallHost {
  readonly world: World;
  readonly human: number;
  /** issue an order (false: not sent) */
  order(cmd: Command): boolean;
  /** the selected dots' uids */
  selected(): Iterable<number>;
  /** orders are off (watching, rejoining, a bot holds the seat, the match is over) */
  readonly idle: boolean;
}

const art = new Lazy(() => import('./wallArt'));

export class WallDraw {
  /** armed by the Wall button: the next drag draws, a click on your nest rings it */
  armed = false;
  /** the stroke being drawn, world px [x, y, ...]; null when not drawing */
  stroke: number[] | null = null;

  constructor(readonly s: Services, readonly h: WallHost) {
    if (h.world.rules.walls) art.prefetch();
  }

  /** Walls are on in this match. */
  get on(): boolean {
    return !!this.h.world.rules.walls;
  }

  /** The selected Shields that could hold a wall. */
  shields(): number[] {
    const w = this.h.world, out: number[] = [];
    for (const u of this.h.selected()) {
      const s = w.uidToSlot.get(u);
      if (s !== undefined && w.alive[s] && w.owner[s] === this.h.human && w.kind[s] === Kind.Tank) out.push(s);
    }
    return out;
  }

  /** Enough Shields selected to draw a wall now. */
  canDraw(): boolean {
    return this.on && !this.h.idle && this.shields().length >= WALLS.min;
  }

  /** The Wall button: arm, or disarm. */
  toggle(): void {
    if (this.armed) return this.cancel();
    if (!this.canDraw()) return void this.s.sfx.fail();
    this.armed = true;
    this.s.sfx.click();
  }

  cancel(): void {
    this.armed = false;
    this.stroke = null;
  }

  begin(wx: number, wy: number): void {
    this.stroke = [wx, wy];
  }

  extend(wx: number, wy: number): void {
    const st = this.stroke;
    if (!st) return;
    // a point every few px is plenty: the sim fits posts to the stroke anyway
    if (Math.hypot(wx - st[st.length - 2], wy - st[st.length - 1]) >= 4) st.push(wx, wy);
  }

  /** Let go: send the wall, or nothing if the stroke was too short. True if an order went. */
  finish(): boolean {
    const st = this.stroke;
    this.stroke = null;
    this.armed = false;
    if (!st || st.length < 4) return false;
    const a = art.value;
    return !!a && this.send(a.thinStroke(st, 10));
  }

  /** A click or tap on nest n while armed: ring it. */
  ring(n: Nest): boolean {
    this.armed = false;
    this.stroke = null;
    const a = art.value;
    return !!a && this.send(a.ringStroke(n, this.shields().length));
  }

  private send(pts: number[]): boolean {
    const units = this.shields().map((s) => this.h.world.uid[s]);
    if (units.length < WALLS.min) return false;
    const ok = this.h.order({ t: 'wall', p: this.h.human, units, pts });
    if (ok) this.s.sfx.order();
    return ok;
  }

  /** Every wall, and the stroke being drawn, once the art has loaded. */
  draw(time: number): void {
    if (this.on) art.value?.drawWalls(this, time);
  }

  /** The `wall*` fx (cosmetic). */
  feedback(e: FxEvent): void {
    art.value?.wallFeedback(this, e);
  }
}
