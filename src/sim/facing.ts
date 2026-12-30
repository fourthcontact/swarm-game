// Which way a Spear faces, for the turning proposal (PACE.trial.turn, #456): it can only shoot what's in front of
// it, and it turns slowly. It faces the way it walks, and turns to an enemy once that's in reach. Kept as a unit
// vector, so turning needs no angles; (0, 0) until it first walks or shoots, and always with the proposal off.
import { DT } from './constants';
import { dcos, dsin, PI } from './mathx';
import type { World } from './world';

/** The tick's `turnTo` for this turning speed (degrees a second) and front (degrees to either side), or null with it off. */
export function turning(turn: number, front: number): ((w: World, i: number, dx: number, dy: number) => boolean) | null {
  if (!(turn > 0)) return null;
  const a = Math.min(PI, (turn * PI * DT) / 180);
  const cos = dcos(a), sin = dsin(a), ahead = dcos((front * PI) / 180);
  return (w, i, dx, dy) => turnTo(w, i, dx, dy, cos, sin, ahead);
}

/** Turn i one tick toward (dx, dy). True once that is within its front. */
function turnTo(w: World, i: number, dx: number, dy: number, cos: number, sin: number, ahead: number): boolean {
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d < 1e-6) return true;
  const gx = dx / d, gy = dy / d, x = w.dirX[i], y = w.dirY[i];
  const dot = x * gx + y * gy;
  if ((x === 0 && y === 0) || dot >= cos) {
    w.dirX[i] = gx;
    w.dirY[i] = gy;
    return true;
  }
  // Straight behind: it turns the same way every time.
  const s = x * gy - y * gx >= 0 ? sin : -sin;
  const nx = x * cos - y * s, ny = y * cos + x * s, l = Math.sqrt(nx * nx + ny * ny);
  w.dirX[i] = nx / l;
  w.dirY[i] = ny / l;
  return w.dirX[i] * gx + w.dirY[i] * gy >= ahead;
}
