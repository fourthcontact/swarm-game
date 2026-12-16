/**
 * What a selection power costs (#469): a base plus a price per dot, and a
 * lower price for a dot of the power's own kind (POWER_OWN), so selecting a
 * type is the cheap way to cast. Short of energy, Surge and Fortify take the
 * dots the energy covers, nearest the group's middle first; Blink jumps the
 * whole group or nothing, so it never strands part of it.
 */

import { POWER, POWER_OWN, type GroupPower } from './constants';
import { inArmy, type World } from './world';

export type { GroupPower };

/** Base, per-dot and own-kind prices of each selection power, before mods. */
function rates(power: GroupPower): [number, number, number] {
  if (power === 'surge') return [POWER.surgeCost, POWER.surgePerDot, POWER.surgePerOwn];
  if (power === 'fortify') return [POWER.fortifyCost, POWER.fortifyPerDot, POWER.fortifyPerOwn];
  return [POWER.blinkCost, POWER.blinkPerDot, POWER.blinkPerOwn];
}

/** Is a dot of `kind` one of the power's own kinds? */
export const isOwn = (power: GroupPower, kind: number): boolean => ((POWER_OWN[power] >> kind) & 1) === 1;

/** The price before mods of `power` on `other` dots of other kinds and `own` of its own kinds. */
export function groupPrice(power: GroupPower, other: number, own: number): number {
  const [base, per, perOwn] = rates(power);
  return base + per * other + perOwn * own;
}

/** What `power` on `other` and `own` dots costs p (its mods: Surge's price). */
export function groupCost(w: World, p: number, power: GroupPower, other: number, own: number): number {
  const price = groupPrice(power, other, own);
  return power === 'surge' ? price * w.factions[p].mods.surgeCost : price;
}

/** What `power` on these slots costs p. */
export function slotsCost(w: World, p: number, power: GroupPower, slots: readonly number[]): number {
  let own = 0;
  for (const s of slots) if (isOwn(power, w.kind[s])) own++;
  return groupCost(w, p, power, slots.length - own, own);
}

/** The cheapest one-dot cast of `power` for p: a group power is usable while it covers that. */
export function oneDotCost(w: World, p: number, power: GroupPower): number {
  const [, per, perOwn] = rates(power);
  return per <= perOwn ? groupCost(w, p, power, 1, 0) : groupCost(w, p, power, 0, 1);
}

/** Whether `power` takes the dots the energy covers when short (Blink doesn't). */
export const partial = (power: GroupPower): boolean => power !== 'blink';

/** The `k` of `slots` nearest (x, y), ties by slot. */
export function nearest(w: World, slots: readonly number[], k: number, x: number, y: number): number[] {
  const d2 = (s: number) => (w.x[s] - x) ** 2 + (w.y[s] - y) ** 2;
  return [...slots].sort((a, b) => d2(a) - d2(b) || a - b).slice(0, k);
}

/**
 * The dots of `slots` p can cast `power` on: all of them if `afford` passes
 * their price; for a partial power, else the most it passes, nearest (x, y)
 * first (ties by slot); else none. The same array when all of them fit.
 */
export function groupPick(w: World, p: number, power: GroupPower, afford: (cost: number) => boolean, slots: number[], x: number, y: number): number[] {
  if (afford(slotsCost(w, p, power, slots))) return slots;
  if (!partial(power)) return [];
  const order = nearest(w, slots, slots.length, x, y);
  // The price of each nearest-first prefix only grows, so walk down from the whole group.
  let own = 0;
  for (const s of order) if (isOwn(power, w.kind[s])) own++;
  for (let k = order.length - 1; k > 0; k--) {
    if (isOwn(power, w.kind[order[k]])) own--;
    if (afford(groupCost(w, p, power, k - own, own))) return order.slice(0, k);
  }
  return [];
}

/** p's dots among these uids that an order reaches (owned, in the army), as slots. */
export function reach(w: World, p: number, uids: Iterable<number>): number[] {
  const out: number[] = [];
  for (const u of uids) {
    const s = w.uidToSlot.get(u);
    if (s !== undefined && w.owner[s] === p && inArmy(w, s)) out.push(s);
  }
  return out;
}

/** The full price of a `power` order on these uids, for the client's button. */
export function orderCost(w: World, p: number, power: GroupPower, uids: Iterable<number>): number {
  return slotsCost(w, p, power, reach(w, p, uids));
}

/**
 * What a `power` order on these uids would spend now: its full price, or,
 * when p's energy is short, the price of the dots that energy covers (Surge,
 * Fortify). 0: none. Under Blood price, the full price.
 */
export function orderSpend(w: World, p: number, power: GroupPower, uids: Iterable<number>): number {
  const slots = reach(w, p, uids);
  const f = w.factions[p];
  if (f.mods.bloodPrice) return slotsCost(w, p, power, slots);
  if (!slots.length) return 0;
  let cx = 0, cy = 0;
  for (const s of slots) (cx += w.x[s]), (cy += w.y[s]);
  const g = groupPick(w, p, power, (c) => f.energy >= c, slots, cx / slots.length, cy / slots.length);
  return g.length ? slotsCost(w, p, power, g) : 0;
}
