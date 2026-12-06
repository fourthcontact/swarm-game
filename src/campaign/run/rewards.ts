/** A run's reward and recruit picks (#350). The rewards themselves are in ../rewards.ts. */

import { MAX_FIELDED, type Brood } from '../broods';
import { HUNGER_BLOOM, REROLL, REWARD, STRAIN_SLOTS, rollOffer } from '../rewards';
import { speedBloom } from './bloom';
import type { RunState } from './types';

/** How many broods may fight: one under Lone wolf. */
export const maxFielded = (run: RunState): number => (run.perks.includes('lone-wolf') ? 1 : MAX_FIELDED);
export const rerollCost = (run: RunState): number => REROLL.base + REROLL.step * (run.offer?.rerolls ?? 0);

/** A new offer for biomass. Returns false (and changes nothing) if it can't be paid for. */
export function rerollOffer(run: RunState): boolean {
  const o = run.offer;
  if (!o || run.biomass < rerollCost(run)) return false;
  run.biomass -= rerollCost(run);
  o.rerolls++;
  o.ids = rollOffer(run, o.rerolls, o.weight);
  return true;
}

export function skipReward(run: RunState): void {
  run.offer = undefined;
}

/** The waiting rescued brood takes `replaceId`'s place in the roster (#134). Returns false if there's no such brood. */
export function takeRecruit(run: RunState, replaceId: number): boolean {
  const k = run.broods.findIndex((b) => b.id === replaceId);
  if (!run.recruit || k < 0) return false;
  run.broods[k] = run.recruit;
  run.fielded = run.fielded.filter((id) => id !== replaceId);
  run.recruit = undefined;
  return true;
}

/** Let the waiting rescued brood go. */
export function skipRecruit(run: RunState): void {
  run.recruit = undefined;
}

/** Where a strain could go (#109): broods of its kind that don't hold it yet, full (a pick replaces one) or not, and fielded. */
export function strainHomes(run: RunState, id: string): { brood: Brood; full: boolean; fielded: boolean }[] {
  const r = REWARD[id];
  if (r?.family !== 'strain') return [];
  return run.broods
    .filter((b) => b.kind === r.kind && !b.strains.includes(id))
    .map((brood) => ({ brood, full: brood.strains.length >= STRAIN_SLOTS, fielded: run.fielded.includes(brood.id) }));
}

/**
 * Take a reward from the offer. Strains go to `broodId` (one of its kind),
 * replacing `replace` when its slots are full; a power variant replaces the
 * one held for that power. Returns false if the pick isn't valid.
 */
export function takeReward(run: RunState, id: string, broodId?: number, replace?: string): boolean {
  const r = REWARD[id];
  if (!r || !run.offer?.ids.includes(id)) return false;
  if (r.family === 'strain') {
    const b = run.broods.find((o) => o.id === broodId);
    if (!b || b.kind !== r.kind || b.strains.includes(id)) return false;
    if (b.strains.length >= STRAIN_SLOTS) {
      const k = replace === undefined ? -1 : b.strains.indexOf(replace);
      if (k < 0) return false;
      b.strains.splice(k, 1);
    }
    b.strains.push(id);
  } else {
    if (run.perks.includes(id)) return false;
    if (r.power) run.perks = run.perks.filter((p) => REWARD[p]?.power !== r.power);
    run.perks.push(id);
    if (id === 'hunger') speedBloom(run.bloom, HUNGER_BLOOM);
    if (id === 'lone-wolf') run.fielded = run.fielded.slice(0, 1);
  }
  run.offer = undefined;
  return true;
}
