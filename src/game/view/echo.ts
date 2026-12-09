import { ECHO, echoOf } from '../../sim/echoes';
import type { World } from '../../sim/world';

/**
 * Echoes (#443), the client side: where a click sends your wisp. A click near
 * one of the Omen's spots lands on it, so a vote is easy to place zoomed out.
 * `snap` is how far away still counts, in world units.
 */
export function echoTarget(w: World, wx: number, wy: number, snap: number): [number, number] {
  const om = w.echoes?.omen;
  if (!om) return [wx, wy];
  const spots = w.events!.spec.dropSpots;
  const r = Math.max(ECHO.voteRadius, snap);
  let best: [number, number] = [wx, wy], bd = r * r;
  for (const j of om.spots) {
    const d = (spots[j][0] - wx) ** 2 + (spots[j][1] - wy) ** 2;
    if (d < bd) {
      bd = d;
      best = [spots[j][0], spots[j][1]];
    }
  }
  return best;
}

/** Has this player an Echo to steer? */
export const hasEcho = (w: World, p: number): boolean => !!echoOf(w, p);
