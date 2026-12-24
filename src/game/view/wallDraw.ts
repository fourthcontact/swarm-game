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
 * J or the Guard button posts the selected units behind your nearest wall.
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

  /** The selected Shields that could hold a wall (none until the art has loaded). */
  shields(): number[] {
    return art.value?.freeShields(this) ?? [];
  }

  /** Enough Shields selected to draw a wall now. */
  canDraw(): boolean {
    return !!art.value?.canDraw(this);
  }

  /** The Wall button: arm, or disarm. */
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

  /** The Guard button, or J: the selection takes posts behind your nearest wall. */
  guard(): void {
    art.value?.sendGuard(this);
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
