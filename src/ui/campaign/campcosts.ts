import { COST, fit, KIND_NEST, type Brood, type Unlock } from '../../campaign/broods';
import { Kind } from '../../sim/constants';
import { unlocked, wayOn, type RunState } from '../../campaign/run';

/**
 * The camp (#296): what each cost buys, shown on the thing it buys rather than said in a
 * hint. Pure helpers, so tests can check them without a DOM.
 */

export interface GrowPreview {
  /** the cap now, and after one more raise */
  cap: number;
  next: number;
  /** size and today's cap as percentages of the new cap, for the ghost segment on the size bar */
  sizePct: number;
  capPct: number;
}

/** A brood's size bar as it will be after Cap +COST.growBy. */
export function growPreview(b: Brood): GrowPreview {
  const next = b.cap + COST.growBy;
  return { cap: b.cap, next, sizePct: (100 * Math.min(b.size, b.cap)) / next, capPct: (100 * b.cap) / next };
}

/**
 * The broods an unlock powers: those whose kind this nest type makes. Until it's unlocked,
 * your nests make Swarmers for them instead (#134).
 */
export function unlockFor(run: RunState, u: Unlock): Brood[] {
  if (u === 'nova') return [];
  return run.broods.filter((b) => b.kind !== Kind.Dot && KIND_NEST[b.kind] === u);
}

/** The nest type a brood waits on, or null when its kind already spawns as itself. */
export function waitsOn(run: RunState, b: Brood): Unlock | null {
  if (b.kind === Kind.Dot) return null;
  const nest = KIND_NEST[b.kind] as Unlock;
  return unlocked(run, nest) ? null : nest;
}

export const woundedCount = (run: RunState): number => run.broods.filter((b) => !fit(b)).length;

/**
 * How many wounded broods you could heal now. It keeps back what a cornered run needs for its
 * only retry (#253), the way the brood pick's Heal does.
 */
export function healable(run: RunState): number {
  const spare = run.biomass - wayOn(run).reserve;
  return Math.max(0, Math.min(woundedCount(run), Math.floor(spare / COST.heal)));
}
