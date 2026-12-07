/**
 * Warp on screen (#407): the aim's state and clicks. What it draws (the
 * gates, the aim, edge arrows) and its feedback for the `warp*` fx live in
 * warpArt.ts, loaded on first use: only Large and Giant maps have Warp, and
 * the main chunk has a size budget (#197).
 *
 * Aim: X (or the Warp button) arms it. Click near a nest your team holds for
 * the entry, then near another for the exit; Esc or a right-click cancels.
 * With dots selected, the entry starts at the team nest nearest them, so the
 * first click picks the exit, and those dots go in when it's cast (#452).
 * Off-screen team nests get edge arrows: a click or tap on one picks that nest.
 *
 * The aim keeps the points clicked, not the ends: where an end lands beside
 * its nest depends on where the other end is (`warpEnd`), and the sim places
 * both from the same two points.
 */
import { Lazy } from '../../app/lazy';
import { TICK_HZ, WARP } from '../../sim/constants';
import type { Command } from '../../sim/commands';
import { POWER_LOCK } from '../../sim/mods';
import { warpAfford, warpEnd, warpWait, type WarpEnd } from '../../sim/gates';
import type { Camera } from '../../render/camera';
import type { FxEvent, World } from '../../sim/world';
import type { Services } from './index';

/** What the aim needs from the match view. */
export interface WarpHost {
  readonly world: World;
  readonly human: number;
  /** issue an order (false: not sent); `cost` for the pending energy */
  order(cmd: Command, cost: number): boolean;
  /** the selected dots' centre, or null with none */
  selectionCenter(): [number, number] | null;
  /** the selected dots' uids */
  selected(): number[];
  /** orders are off (watching, rejoining, a bot holds the seat, the match is over) */
  readonly idle: boolean;
}

/** An edge arrow for an off-screen team nest while aiming: device px. */
export interface WarpArrow {
  nest: number;
  sx: number;
  sy: number;
}

/** an edge arrow is picked by a click or tap within this many CSS px of it */
export const ARROW_PICK = 26;

/** an order lands on a gate's ring within this many CSS px of its centre, however far out the camera is (#452) */
export const RING_PICK = 30;

/**
 * The centre of the gate ring an order at world (wx, wy) is meant for, or
 * null: the nearest end within its ring, or within RING_PICK CSS px on
 * screen, so a ring stays easy to hit zoomed out. A click on a nest's body is
 * the nest's (`onNest`).
 */
export function ringPick(w: World, cam: Camera, dpr: number, wx: number, wy: number, onNest: boolean): [number, number] | null {
  if (!w.gates.length || onNest) return null;
  const [sx, sy] = cam.toScreen(wx, wy);
  const pick = RING_PICK * dpr;
  let best: [number, number] | null = null, bd = Infinity;
  for (const g of w.gates) {
    for (const [x, y] of [[g.ax, g.ay], [g.bx, g.by]] as const) {
      const [gx, gy] = cam.toScreen(x, y);
      const ds = (gx - sx) ** 2 + (gy - sy) ** 2;
      const inRing = (x - wx) ** 2 + (y - wy) ** 2 <= WARP.ring * WARP.ring;
      if ((inRing || ds <= pick * pick) && ds < bd) (bd = ds), (best = [x, y]);
    }
  }
  return best;
}

/** Is Warp on for p in this match: Large or Giant, and not locked or Feral? */
export function warpOn(w: World, p: number): boolean {
  const m = w.factions[p]?.mods;
  return !!m && w.warpOn && !m.noPowers && !(m.lockedPowers & POWER_LOCK.warp);
}

/** The Warp button's state for p: shown, ready, p's gate up, or seconds of cooldown left. */
export function warpState(w: World, p: number): { show: boolean; ready: boolean; open: boolean; secs: number } {
  if (!warpOn(w, p)) return { show: false, ready: false, open: false, secs: 0 };
  const wait = warpWait(w, p);
  return { show: true, ready: wait === 0, open: wait < 0, secs: wait > 0 ? Math.ceil(wait / TICK_HZ) : 0 };
}

/** Both ends of a gate aimed from point a to point b, or null with no nest to anchor to. */
export function warpEnds(w: World, p: number, a: AimPoint, b: AimPoint): [WarpEnd, WarpEnd] | null {
  const ea = warpEnd(w, p, a.x, a.y, b.x, b.y), eb = warpEnd(w, p, b.x, b.y, a.x, a.y);
  return ea && eb ? [ea, eb] : null;
}

/** A point clicked while aiming. */
export interface AimPoint {
  x: number;
  y: number;
}

/** Can a gate open from a to b: two nests, far enough apart to walk? */
export function warpFits(w: World, a: WarpEnd, b: WarpEnd): boolean {
  return a.nest !== b.nest && w.terrain.pathDist(a.x, a.y, b.x, b.y, w.tick) >= WARP.apart;
}

const art = new Lazy(() => import('./warpArt'));

export class WarpAim {
  /** armed: the next click places a gate end */
  active = false;
  /** the point aimed at for the entry, once placed */
  entry: AimPoint | null = null;
  /** this frame's edge arrows for off-screen team nests, set by the art while aiming */
  readonly arrows: WarpArrow[] = [];

  constructor(readonly s: Services, readonly h: WarpHost) {
    if (h.world.warpOn) art.prefetch();
  }

  /** X or the Warp button: arm it, or disarm it if it's armed. */
  start(): void {
    if (this.active) return this.cancel();
    const { world: w, human: p } = this.h;
    if (this.h.idle || p < 0 || !warpOn(w, p)) return;
    const wait = warpWait(w, p);
    if (wait !== 0 || !warpAfford(w, p)) return void this.s.sfx.fail();
    this.active = true;
    // With dots selected, the entry is the team nest nearest them.
    const c = this.h.selectionCenter();
    this.entry = c && warpEnd(w, p, c[0], c[1]) ? { x: c[0], y: c[1] } : null;
    this.s.sfx.click();
  }

  cancel(): void {
    this.active = false;
    this.entry = null;
    this.arrows.length = 0;
  }

  /**
   * A click or tap while armed, at world (wx, wy) and device px (sx, sy). An
   * edge arrow under it picks its nest. True if the aim took it.
   */
  click(wx: number, wy: number, sx: number, sy: number): boolean {
    if (!this.active) return false;
    const { world: w, human: p } = this.h;
    const pick = ARROW_PICK * this.s.renderer.dpr;
    let bd = pick * pick;
    for (const a of this.arrows) {
      const d = (a.sx - sx) ** 2 + (a.sy - sy) ** 2;
      if (d <= bd) (bd = d), ([wx, wy] = [w.nests[a.nest].x, w.nests[a.nest].y]);
    }
    const at = { x: wx, y: wy };
    if (!this.entry) {
      if (!warpEnd(w, p, wx, wy)) {
        this.s.sfx.fail();
        return true;
      }
      this.entry = at;
      this.s.sfx.click();
      return true;
    }
    const a = this.entry;
    const ends = warpEnds(w, p, a, at);
    if (!ends || !warpFits(w, ends[0], ends[1])) {
      this.s.sfx.fail();
      return true;
    }
    this.cancel();
    this.h.order({ t: 'warp', p, x: a.x, y: a.y, tx: wx, ty: wy, units: this.h.selected() }, WARP.cost);
    this.s.sfx.order();
    return true;
  }

  /** The gates, the aim and their edge arrows, once the art has loaded. */
  draw(cursor: [number, number] | null, time: number, alpha: number, allies: Uint8Array | null): void {
    if (this.h.world.gates.length || this.active) art.value?.drawWarp(this, cursor, time, alpha, allies);
  }

  /** The `warp*` fx (cosmetic: any before the art loads are skipped). */
  feedback(e: FxEvent): void {
    art.value?.warpFeedback(this, e);
  }
}
