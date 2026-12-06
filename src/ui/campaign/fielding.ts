import { armyFor, BROOD_PROD, broodProd, LONE_WOLF } from '../../campaign/battle';
import { COST, fit, MIN_SIZE, VETERAN_WINS, veteran, WIN_GROWTH, type Brood } from '../../campaign/broods';
import { difficultyOf, maxFielded, retriesLeft, retryCost, RUN_DIFFICULTY, type RunState } from '../../campaign/run';

/**
 * The brood pick (#295): what's at stake, shown on the broods themselves rather than
 * explained above them. Pure helpers, so tests can check them without a DOM.
 */

/** Dots where the army meter's bar is full: the spawn bonus is at its cap there. */
export const METER_FULL = BROOD_PROD.ref + Math.round((BROOD_PROD.max - 1) / BROOD_PROD.per);

export interface ArmyMeter {
  /** dots that start the battle */
  dots: number;
  /** extra spawn speed, in percent */
  bonus: number;
  /** bar fill, 0..1, and where the bonus starts on it */
  fill: number;
  mark: number;
}

/** The army the pick makes, and how much faster your nests spawn with it (#276). */
export function armyMeter(run: RunState, picked: readonly number[]): ArmyMeter {
  const dots = armyFor(run, [...picked]).reduce((a, u) => a + u.count, 0);
  return {
    dots,
    bonus: Math.round((broodProd(run, [...picked]) - 1) * 100),
    fill: Math.min(1, dots / METER_FULL),
    mark: BROOD_PROD.ref / METER_FULL,
  };
}

export interface Tile {
  /** dots it fights with (Lone wolf triples it) */
  fights: number;
  /** its size after a lost battle, or 'dies' */
  loss: number | 'dies';
  /** one more win makes it a veteran */
  vetNext: boolean;
}

/** A fit brood's tile: what it brings and what a loss would leave of it. */
export function tile(run: RunState, b: Brood): Tile {
  const after = Math.floor(b.size * RUN_DIFFICULTY[difficultyOf(run)].lossKeep);
  return {
    fights: maxFielded(run) === 1 ? b.size * LONE_WOLF : b.size,
    loss: after < MIN_SIZE ? 'dies' : after,
    vetNext: !veteran(b) && b.wins === VETERAN_WINS - 1,
  };
}

/**
 * Tapping a brood. A full pick swaps out the latest pick rather than refusing, so the
 * cap never needs explaining. Returns the new pick, in the order picked.
 */
export function togglePick(run: RunState, picked: readonly number[], id: number): number[] {
  const b = run.broods.find((o) => o.id === id);
  if (!b || !fit(b)) return [...picked];
  if (picked.includes(id)) return picked.filter((p) => p !== id);
  const max = maxFielded(run);
  return picked.length < max ? [...picked, id] : [...picked.slice(0, max - 1), id];
}

/**
 * What healing a wounded brood here costs, or 0 when it can't be offered. It never offers
 * to spend biomass a sealed node's retry needs.
 */
export function healHere(run: RunState, b: Brood, nodeId: number): number {
  if (fit(b)) return 0;
  const keep = run.sealed?.includes(nodeId) ? retryCost(run, nodeId) : 0;
  return run.biomass - keep >= COST.heal ? COST.heal : 0;
}

/** The Fight button. With nothing picked it says what to do instead of greying out silently. */
export function fightLabel(run: RunState, id: number, count: number): { label: string; enabled: boolean } {
  const price = run.sealed?.includes(id) ? ` · ${retryCost(run, id)} biomass` : '';
  if (!run.broods.some(fit)) return { label: `Fight with the militia${price}`, enabled: true };
  if (count === 0) return { label: 'Pick a brood', enabled: false };
  return { label: `Fight with ${count} brood${count > 1 ? 's' : ''}${price}`, enabled: true };
}

/** One line under the buttons on what a loss costs. Loud only when retries are nearly gone. */
export function retryLine(run: RunState, id: number): { text: string; urgent: boolean } {
  const left = retriesLeft(run);
  return { text: left === 0 ? 'Lose: sealed for good' : `Lose: sealed · retry ${retryCost(run, id)} biomass`, urgent: left <= 1 };
}

/** The rules, behind the ⓘ: three short lines. */
export function fieldRules(run: RunState): string[] {
  const keep = RUN_DIFFICULTY[difficultyOf(run)].lossKeep;
  return [
    maxFielded(run) === 1
      ? `Lone wolf: one brood, at ${LONE_WOLF}× size, as veterans.`
      : `A bigger army spawns faster, from ${BROOD_PROD.ref} dots.`,
    `Win: each keeps its survivors, +${WIN_GROWTH}.`,
    `Lose: each is ${keep === 0.5 ? 'halved' : `cut to ${Math.round(keep * 100)}%`} and rests a battle. Under ${MIN_SIZE}, it dies.`,
  ];
}
