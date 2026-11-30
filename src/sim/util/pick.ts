import type { Rng } from '../rng';

/**
 * A weighted random index: one `rng.next()` draw, scaled by the weights'
 * total (summed in order) and walked down them in order. `fallback` is
 * returned when the walk runs off the end (all weights zero, or float
 * rounding on the last one). Callers each had their own fallback (#325).
 */
export function weightedIndex(rng: Rng, weights: ArrayLike<number>, fallback: number): number {
  let total = 0;
  for (let i = 0; i < weights.length; i++) total += weights[i];
  let r = rng.next() * total;
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r < 0) return i;
  }
  return fallback;
}
