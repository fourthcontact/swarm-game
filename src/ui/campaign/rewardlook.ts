import type { Brood } from '../../campaign/broods';
import { POWER_LABEL, REWARD, type Power, type Reward } from '../../campaign/rewards';
import { strainHomes, type RunState } from '../../campaign/run';

/**
 * How a reward or recruit pick reads (#297): a reward's effect as chips, where it goes, and
 * what a recruit swap gives up. Pure, so tests can check them without a DOM.
 */

export interface EffectParts {
  /** gains, one chip each ("+20% speed") */
  up: string[];
  /** drawbacks, one chip each ("−10% HP"); a pact's cost is always one */
  down: string[];
  /** the part of the text that isn't a signed number, kept as one short line */
  rest: string;
}

/** A signed amount at the start of a phrase: "+20% speed", "−10% HP", "+1 supply per nest held". */
const SIGNED = /^[+−-]\d+(\.\d+)?%?\s/;

/**
 * A reward's text split into chips. Phrases that start with a signed amount become a gain or
 * a drawback; a pact's gain and cost are chips whatever they say. A power variant's
 * "Barrage: " lead is dropped, since the card's emblem names the power.
 */
export function effectParts(r: Reward): EffectParts {
  let text = r.text;
  if (r.power) {
    const lead = `${POWER_LABEL[r.power]}: `;
    if (text.startsWith(lead)) text = text.slice(lead.length);
  }
  const out: EffectParts = { up: [], down: [], rest: '' };
  const rest: string[] = [];
  for (const part of text.split(/, (?=[+−-]\d)/)) {
    if (SIGNED.test(part)) (part[0] === '+' ? out.up : out.down).push(part);
    else if (r.family === 'pact') out.up.push(part);
    else rest.push(part);
  }
  if (r.cost) out.down.push(r.cost);
  out.rest = rest.join(', ');
  if (out.rest) out.rest = out.rest[0].toUpperCase() + out.rest.slice(1);
  return out;
}

export type RewardWhere =
  | { to: 'broods'; homes: ReturnType<typeof strainHomes> }
  | { to: 'power'; power: Power; replaces?: string }
  | { to: 'run' };

/** Where a reward goes: a strain to a brood of its kind, a variant onto its power (replacing the one held), the rest to the run. */
export function rewardWhere(run: RunState, r: Reward): RewardWhere {
  if (r.family === 'strain') return { to: 'broods', homes: strainHomes(run, r.id) };
  if (r.power) {
    const held = run.perks.find((p) => p !== r.id && REWARD[p]?.power === r.power);
    return held ? { to: 'power', power: r.power, replaces: held } : { to: 'power', power: r.power };
  }
  return { to: 'run' };
}

export interface RecruitLoss {
  /** strain names that leave with the brood */
  strains: string[];
  wins: number;
  fielded: boolean;
  wounded: boolean;
}

/** What swapping this brood out for a recruit gives up. */
export function recruitLoss(run: RunState, b: Brood): RecruitLoss {
  return {
    strains: b.strains.map((s) => REWARD[s]?.name ?? s),
    wins: b.wins,
    fielded: run.fielded.includes(b.id),
    wounded: b.wounded > 0,
  };
}
