import type { Command } from '../sim/commands';
import type { World } from '../sim/world';

/**
 * Rally points back home (#532). A box drag selects the nest under the dots,
 * so each move order also sends that nest's rally point to the target: new
 * dots stream to the front and the nests behind stay empty. This gives one
 * `rally` per nest of p's whose rally point is somewhere else, back onto the
 * nest. One command each, since a rally has a single point.
 */
export function rallyHomeOrders(w: World, p: number): Command[] {
  const out: Command[] = [];
  for (const n of w.nests) {
    if (n.owner !== p || (n.rallyX === n.x && n.rallyY === n.y)) continue;
    out.push({ t: 'rally', p, nests: [n.id], x: n.x, y: n.y });
  }
  return out;
}

/** Does p have a rally point to send home? */
export function hasAwayRally(w: World, p: number): boolean {
  for (const n of w.nests) if (n.owner === p && (n.rallyX !== n.x || n.rallyY !== n.y)) return true;
  return false;
}
