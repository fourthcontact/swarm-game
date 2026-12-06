/** Warlords in a run (#66, #350): who still lives, and whose ground a node is. Placing them is in ../warlords.ts. */

import { TIER_WEIGHT } from '../rewards';
import { DOMAIN_WEIGHT, STRONGHOLD_WEIGHT, type Warlord } from '../warlords';
import type { RunState } from './types';

/** A warlord still in the run: its stronghold neither taken nor swallowed. */
export const living = (run: RunState, w: Warlord): boolean => !w.broken && !run.swallowed.includes(w.stronghold);

/** How many of a warlord's domain nodes the Bloom has swallowed. */
export const erosion = (run: RunState, w: Warlord): number => w.nodes.filter((id) => run.swallowed.includes(id)).length;

/** The living warlord whose domain holds this node, if any. */
export function warlordAt(run: RunState, id: number): Warlord | undefined {
  const d = run.nodes[id].domain;
  const w = d === undefined ? undefined : run.warlords?.[d];
  return w && living(run, w) ? w : undefined;
}

/**
 * The warlord in a node's battle: the living one whose domain it is, or the
 * one whose stronghold it is even once broken (so the debrief still shows who
 * you beat). The finale has none: see `finaleWarlords`.
 */
export function warlordFighting(run: RunState, id: number): Warlord | undefined {
  return warlordAt(run, id) ?? run.warlords?.find((w) => w.stronghold === id);
}

/** Living warlords whose domains border the heart: they join the finale. */
export function finaleWarlords(run: RunState): Warlord[] {
  const near = new Set(run.nodes[run.heart].links);
  return (run.warlords ?? []).filter((w) => living(run, w) && w.nodes.some((id) => near.has(id)));
}

/** Offer weights after a win here: richer in a domain, richest at its stronghold. */
export function offerWeight(id: number, lord: Warlord | undefined): typeof TIER_WEIGHT {
  if (!lord) return TIER_WEIGHT;
  return lord.stronghold === id ? STRONGHOLD_WEIGHT : DOMAIN_WEIGHT;
}
