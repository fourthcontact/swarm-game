/**
 * Choose your start (#514): where the picker sits by your start nest while
 * picks are open, and how much of the window is left. No words: three nest
 * shapes in your colour, the current one lit, a bar running down.
 */
import type { Camera } from '../../render/camera';
import { START_PICK, TICK_HZ } from '../../sim/constants';
import { canPickStart, startNest } from '../../sim/starts';
import type { World } from '../../sim/world';

export interface StartPickSpot {
  /** screen position (CSS px) of the picker's top centre, or its bottom centre when `above` */
  x: number;
  y: number;
  /** the picker sits above the nest (the YOU tag took below) */
  above: boolean;
  /** the start's type now */
  type: number;
  /** the types on offer, in order */
  types: readonly number[];
  /** share of the window left, 1 down to 0 */
  left: number;
}

/** The picker for `human`, or null when there is nothing to pick (or the start is off screen). */
export function startPickSpot(w: World, human: number, camera: Camera, dpr: number, youBelow: boolean, pt: Float64Array): StartPickSpot | null {
  if (human < 0 || !canPickStart(w, human)) return null;
  const n = startNest(w, human)!;
  const p = camera.toScreenInto(n.x, n.y, pt);
  const sx = p[0] / dpr, sy = p[1] / dpr, sr = (n.r * camera.zoom) / dpr;
  if (sx < 0 || sy < 0 || sx > camera.viewW / dpr || sy > camera.viewH / dpr) return null;
  // full through the opening, then running down to the window's end
  const left = Math.max(0, Math.min(1, (w.startUntil - w.tick) / (START_PICK.secs * TICK_HZ)));
  // opposite the YOU tag (#235), which sits above the nest unless that's under the top bar
  const above = youBelow;
  return { x: sx, y: above ? sy - sr - 12 : sy + sr + 12, above, type: n.type, types: START_PICK.types, left };
}
