// Sizing an attack (#456), in every mode: dots count for what they are worth in
// a fight, as the defenders do, and a bot saves up for a near nest it can't afford yet.
import { UNIT_STATS } from '../../constants';
import type { World } from '../../world';
import { SAVE_UP } from './config';
import type { ThinkCtx } from './context';

/**
 * What `slots` are worth in a fight, as a nest's defenders are counted: a Shield 3,
 * a Swarmer 1. Counted as one each, 15 Shields stayed home from a nest held by 4,
 * and a Forge start often never left (#456). Never under 1 a dot, so Raiders go as they did.
 */
export function strength(w: World, slots: Iterable<number>): number {
  let sum = 0;
  for (const s of slots) sum += Math.max(1, UNIT_STATS[w.kind[s]].weight);
  return sum;
}

/**
 * Whether the affordable target is so much farther than the better one the bot can't pay for yet
 * that it should save up instead. Small bots walked 600 px past the nests beside their start to a
 * weakly guarded one, lost the squad there and began again, so they never left home (#456).
 */
export const tooFar = (dist: number, bestDist: number): boolean => dist > bestDist * SAVE_UP.detour;

/** The average strength of the bot's free dots; 1 with none. */
export function worth(w: World, t: ThinkCtx): number {
  const free = t.idle.filter((s) => !t.used.has(s));
  return free.length ? strength(w, free) / free.length : 1;
}

/**
 * `pre` and the free dots nearest (x, y) that bring it up to `want` strength, marked used.
 * Not a number of average dots: the nearest may all be Swarmers, with the Shields behind them.
 */
export function muster(w: World, t: ThinkCtx, x: number, y: number, want: number, pre: number[]): number[] {
  const out = pre.slice();
  let have = strength(w, pre);
  const d2 = (s: number) => (w.x[s] - x) ** 2 + (w.y[s] - y) ** 2;
  for (const s of t.idle.filter((s) => !t.used.has(s)).sort((a, b) => d2(a) - d2(b) || a - b)) {
    // the sums are floats
    if (have >= want - 1e-6) break;
    have += strength(w, [s]);
    t.used.add(s);
    out.push(s);
  }
  return out;
}
