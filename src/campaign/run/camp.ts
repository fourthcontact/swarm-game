/** The camp (#350): spending biomass on broods and unlocks, and on fighting a lost battle again. */

import { COST, UNLOCKS, type Unlock } from '../broods';
import { canStep, moves, needsBattle, reachable } from './turns';
import { RUN_DIFFICULTY, difficultyOf, type RunState } from './types';

export const unlocked = (run: RunState, u: Unlock): boolean => (u === 'nova' ? run.unlocks.nova : !!(run.unlocks.nests & (1 << u)));
/** Nova's price is fixed; a nest type costs COST.nestRise times more for each one already unlocked (#96, #133). */
export const unlockCost = (run: RunState, u: Unlock): number =>
  u === 'nova' ? COST.nova : Math.round(COST.nest * COST.nestRise ** UNLOCKS.filter((n) => n !== 'nova' && unlocked(run, n)).length);

/** Spend biomass at the camp. Returns false (and changes nothing) if it can't be done. */
export function heal(run: RunState, broodId: number): boolean {
  const b = run.broods.find((o) => o.id === broodId);
  if (!b || b.wounded === 0 || run.biomass < COST.heal) return false;
  run.biomass -= COST.heal;
  b.wounded = 0;
  return true;
}

export function grow(run: RunState, broodId: number): boolean {
  const b = run.broods.find((o) => o.id === broodId);
  if (!b || run.biomass < COST.grow(b)) return false;
  run.biomass -= COST.grow(b);
  b.cap += COST.growBy;
  b.grows++;
  return true;
}

export function unlock(run: RunState, u: Unlock): boolean {
  if (unlocked(run, u) || run.biomass < unlockCost(run, u)) return false;
  run.biomass -= unlockCost(run, u);
  if (u === 'nova') run.unlocks.nova = true;
  else run.unlocks.nests |= 1 << u;
  return true;
}

// ---- fighting a lost battle again (#253) -----------------------------------
//
// A lost battle is a whole turn, and it seals the node. Paying biomass opens
// it for one more try, as many times a run as the difficulty allows. With the
// heart out of reach and no retry you can pay for, or earn the price of, the
// Bloom takes the run.

/**
 * A retry costs half the node's reward (at least min), and half again for each retry of the same battle.
 * The finale pays no reward: its retry is priced off the map's richest node.
 */
export const RETRY = { share: 0.5, min: 10, rise: 0.5 };

export const retriesLeft = (run: RunState): number => Math.max(0, RUN_DIFFICULTY[difficultyOf(run)].retries - (run.retried ?? 0));

export function retryCost(run: RunState, id: number): number {
  const tries = run.tries?.[id] ?? 0;
  const reward = id === run.heart ? Math.max(...run.nodes.map((n) => n.reward)) : run.nodes[id].reward;
  return Math.round(Math.max(RETRY.min, reward * RETRY.share) * (1 + RETRY.rise * tries));
}

/** Sealed nodes you could step onto from where you stand, if you paid. */
export const sealedMoves = (run: RunState): number[] =>
  run.status !== 'active' ? [] : run.nodes[run.at].links.filter((n) => run.sealed?.includes(n) && canStep(run, run.at, n, true));

export const canRetry = (run: RunState, id: number): boolean =>
  run.status === 'active' && retriesLeft(run) > 0 && run.biomass >= retryCost(run, id) && sealedMoves(run).includes(id);

/** Pay to fight at a sealed node again. Returns false (and changes nothing) if it can't be paid for. */
export function payRetry(run: RunState, id: number): boolean {
  if (!canRetry(run, id)) return false;
  run.biomass -= retryCost(run, id);
  run.retried = (run.retried ?? 0) + 1;
  run.tries = { ...run.tries, [id]: (run.tries?.[id] ?? 0) + 1 };
  run.sealed = run.sealed!.filter((n) => n !== id);
  return true;
}

/** Sealed nodes a step from anywhere you can still reach: ones a retry could open. */
export function reopenable(run: RunState): number[] {
  const reach = reachable(run);
  if (!reach) return [];
  return (run.sealed ?? []).filter((s) => [...reach].some((a) => run.nodes[a].links.includes(s) && canStep(run, a, s, true)));
}

/**
 * Where the run stands for a way on (#253). `stranded`: the heart is out of
 * reach, and no sealed node in reach can be reopened, now or with biomass from
 * a battle you can still fight. `reserve`: while a retry is the only way on and
 * nothing in reach could pay for it, the biomass to keep for the cheapest one
 * (spending below it strands the run); else 0.
 */
export function wayOn(run: RunState): { stranded: boolean; reserve: number } {
  const none = { stranded: false, reserve: 0 };
  if (run.status !== 'active') return none;
  if (moves(run).length === 0 && sealedMoves(run).length === 0 && reopenable(run).length === 0) return { stranded: true, reserve: 0 };
  const reach = reachable(run)!;
  if (reach.has(run.heart)) return none;
  const reopen = retriesLeft(run) > 0 ? reopenable(run) : [];
  if (!reopen.length) return { stranded: true, reserve: 0 };
  // A battle still in reach could pay for a retry: not stranded, nothing to keep.
  if ([...reach].some((a) => needsBattle(run, a))) return none;
  const reserve = Math.min(...reopen.map((s) => retryCost(run, s)));
  return { stranded: run.biomass < reserve, reserve };
}

export const stranded = (run: RunState): boolean => wayOn(run).stranded;
