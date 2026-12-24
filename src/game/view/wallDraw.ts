/**
 * Drawn walls on screen (#534): drawing a stroke and sending the `wall`
 * order. What it draws (every wall, and the preview while drawing) lives in
 * wallArt.ts, loaded only in matches with walls on, to keep the main chunk
 * small (#197).
 *
 * Left button only, and the same on touch: with 2+ free Shields selected
 * (not already holding a wall), K or the Wall button arms drawing. Then a
 * drag draws a wall, and a click or tap on one of your nests rings it. A
 * click or tap anywhere else, the button again, K again or Esc cancels.
 * Drawing disarms after one stroke, so an ordinary box drag never draws.
 * A move order given on one of your walls (right-click, or a tap) posts the
 * selected units behind it as guards; the wall under the cursor lights up.
 * Joining needs no gesture: a stroke that ends at your wall, rock or the
 * map's edge pins there (the preview shows a diamond).
 */
import { Lazy } from '../../app/lazy';
import type { Command } from '../../sim/commands';
import type { FxEvent, Nest, World } from '../../sim/world';
import type { Services } from './index';

/** What drawing needs from the match view. */
export interface WallHost {
  readonly world: World;
  readonly human: number;
  /** issue an order (false: not sent) */
  order(cmd: Command): boolean;
  /** world position under the cursor, or null */
  readonly cursor: [number, number] | null;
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

  /** The Wall button or K: arm, or disarm. With walls off the art does nothing. */
  toggle(): void {
    art.value?.toggle(this);
  }

  cancel(): void {
    this.armed = false;
    this.stroke = null;
  }

  begin(wx: number, wy: number): void {
    this.stroke = [wx, wy];
  }

  extend(wx: number, wy: number): void {
    art.value?.extend(this, wx, wy);
  }

  /** Let go: send the wall, or nothing if the stroke was too short. True if an order went. */
  finish(): boolean {
    return !!art.value?.finish(this);
  }

  /** A click or tap while armed: on one of your nests, ring it; anywhere else, disarm. */
  ring(n: Nest | null): boolean {
    return !!art.value?.ring(this, n);
  }

  /** A move order at (wx, wy): on one of your walls, the selected units guard it instead. True if it took the order. */
  guardAt(wx: number, wy: number): boolean {
    return !!art.value?.sendGuard(this, wx, wy);
  }

  /** Every wall, and the stroke being drawn, once the art has loaded. */
  draw(time: number): void {
    art.value?.drawWalls(this, time);
  }

  /** The `wall*` fx (cosmetic). */
  feedback(e: FxEvent): void {
    art.value?.wallFeedback(this, e);
  }
}
