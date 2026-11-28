import { LONE_WOLF } from '../campaign/battle';
import { COST, fit, KIND_NAME, MILITIA, MIN_SIZE, WIN_GROWTH, type Brood } from '../campaign/broods';
import { difficultyOf, maxFielded, retryCost, RUN_DIFFICULTY, type RunState } from '../campaign/run';

/**
 * The brood pick's text (#295): what fielding means, why a brood can't go, and what Fight
 * will do. Plain helpers, so tests can check them without a DOM.
 */

/** What a lost battle leaves a brood, in words. */
export const lossText = (keep: number) => (keep === 0.5 ? 'halved' : `cut to ${Math.round(keep * 100)}%`);

/** The rules of fielding, one short line each: how many, a win, a loss. */
export function fieldRules(run: RunState): string[] {
  const max = maxFielded(run);
  const keep = lossText(RUN_DIFFICULTY[difficultyOf(run)].lossKeep);
  return [
    max === 1
      ? `Lone wolf: field <b>one</b> brood. It fights at ${LONE_WOLF}× size, as veterans.`
      : `Field up to <b>${max}</b> broods. They are your starting army.`,
    `<b>Win:</b> each keeps its survivors, a share of the new units of its kind, and ${WIN_GROWTH} more, up to its cap. One with none of its kind left is wiped out.`,
    `<b>Lose:</b> each is ${keep} and wounded, and sits out the next battle. One left below ${MIN_SIZE} dies.`,
  ];
}

export interface PickRow {
  /** in the pick */
  on: boolean;
  /** wounded: can't be fielded at all */
  hurt: boolean;
  /** fit, but the pick is full */
  full: boolean;
  /** why it can't go, or "" */
  why: string;
}

/** One brood's row in the pick. */
export function pickRow(run: RunState, b: Brood, picked: ReadonlySet<number>): PickRow {
  const on = picked.has(b.id);
  if (!fit(b)) {
    // Wounds only come from a lost battle (settleBroods), so that's the reason.
    const n = b.wounded;
    const heal = run.biomass >= COST.heal ? `, or heal it at camp for ${COST.heal} biomass` : '';
    return { on: false, hurt: true, full: false, why: `Wounded in a lost battle: sits out ${n === 1 ? 'the next battle' : `${n} battles`}${heal}.` };
  }
  const max = maxFielded(run);
  const full = !on && picked.size >= max;
  return { on, hurt: false, full, why: full ? `Up to ${max} brood${max > 1 ? 's' : ''}: untick one to field this one.` : '' };
}

export interface FightButton {
  label: string;
  enabled: boolean;
  /** shown above the buttons, or "" */
  note: string;
}

/** The Fight button, and a note when it's blocked or the militia fights. */
export function fightButton(run: RunState, id: number, count: number): FightButton {
  const price = run.sealed?.includes(id) ? ` · ${retryCost(run, id)} biomass` : '';
  if (!run.broods.some(fit))
    return {
      label: `Fight with the militia${price}`,
      enabled: true,
      note: `Every brood is wounded. A militia of ${MILITIA.count} ${KIND_NAME[MILITIA.kind]} fights this one, and no brood is at risk.`,
    };
  if (count === 0) return { label: `Fight${price}`, enabled: false, note: 'Pick at least one brood to fight.' };
  return { label: `Fight with ${count} brood${count > 1 ? 's' : ''}${price}`, enabled: true, note: '' };
}
