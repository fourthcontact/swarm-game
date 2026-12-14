import { barredSpot, ECHO, echoOf } from '../../sim/echoes';
import type { Command } from '../../sim/commands';
import type { World } from '../../sim/world';

/**
 * Echoes (#443), the client side: where a click sends your wisp. A click near
 * a drop spot (one the next drop may use) lands on it, so a vote is easy to
 * place zoomed out. `snap` is how far away still counts, in world units.
 */
export function echoTarget(w: World, wx: number, wy: number, snap: number): [number, number] {
  if (!w.echoes || !w.events) return [wx, wy];
  const spots = w.events.spec.dropSpots;
  const bar = barredSpot(w);
  const r = Math.max(ECHO.voteRadius, snap);
  let best: [number, number] = [wx, wy], bd = r * r;
  spots.forEach(([x, y], j) => {
    const d = (x - wx) ** 2 + (y - wy) ** 2;
    if (j !== bar && d < bd) {
      bd = d;
      best = [x, y];
    }
  });
  return best;
}

/** Is (wx, wy) on a drop spot the Echoes can vote for, within `snap`? */
export function onSocket(w: World, wx: number, wy: number, snap: number): boolean {
  const [x, y] = echoTarget(w, wx, wy, snap);
  return x !== wx || y !== wy;
}

/**
 * The `echo` command for a click at (wx, wy) by player p, or null when p has
 * no Echo to steer (still playing, or the room has Echoes off). `watching`:
 * p is out and the match goes on.
 */
export function echoOrder(w: World, p: number, watching: boolean, wx: number, wy: number, snap: number): Extract<Command, { t: 'echo' }> | null {
  if (!watching || !echoOf(w, p)) return null;
  const [x, y] = echoTarget(w, wx, wy, snap);
  return { t: 'echo', p, x, y };
}
