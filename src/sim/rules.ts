/**
 * Rulesets (#520): which of the #456 rules a match plays with. Each match
 * carries its own in MatchSetup.rules, so rooms and replays run the same
 * rules. The rules' numbers stay in constants.ts (POSITIONING, FORMATION, …),
 * where probes can still tune them; this only says which rules are on.
 *
 * Rush is main's game plus outriders and own-kind power prices, which are
 * always on. Tactical turns everything on.
 */
export interface Rules {
  /** positioning (#467): the counter lean and Spear close damage (POSITIONING) */
  positioning: boolean;
  /** formation moves (#505, FORMATION) */
  formation: boolean;
  /** Spear siege (#468, SPEAR_SIEGE) */
  siege: boolean;
  /** elbow room (#511, ELBOW) */
  elbow: boolean;
  /** outriders (#513, OUTRIDERS) */
  outriders: boolean;
  /** choose your start (#514, START_PICK): generated maps, and never in Hold the line */
  startPick: boolean;
  /**
   * unit jobs (#529, JOBS): Doorstop and Fire on the march. Absent is off, so
   * setups, saves and goldens from before it are unchanged. Off in both
   * presets until approved.
   */
  jobs?: boolean;
}

export type RulesetName = 'rush' | 'tactical';
export const RULESET_NAMES: readonly RulesetName[] = ['rush', 'tactical'];
export const RULE_KEYS: readonly (keyof Rules)[] = ['positioning', 'formation', 'siege', 'elbow', 'outriders', 'startPick', 'jobs'];
/** Keys added after rulesets shipped: a save or setup may leave one out, and then it is off (#529). */
const LATE_KEYS: readonly (keyof Rules)[] = ['jobs'];

export const RULESETS: Readonly<Record<RulesetName, Readonly<Rules>>> = {
  rush: { positioning: false, formation: false, siege: false, elbow: false, outriders: true, startPick: false },
  tactical: { positioning: true, formation: true, siege: true, elbow: true, outriders: true, startPick: true },
};

/**
 * The rules of a setup that names none: what the sim ran before rulesets, so
 * tests, goldens and old replays keep their outcomes. That is Tactical
 * without the start picker, which a setup had to ask for (#514). The app
 * always names its rules. Probes set this with the RULES env option
 * (scripts/env.ts); nothing else should change it. Unit jobs (#529) came
 * later still, so they stay off here whatever Tactical says.
 */
export const RULES_DEFAULT: Rules = { ...RULESETS.tactical, startPick: false };
delete RULES_DEFAULT.jobs;

/** A setup's rules: its own, else RULES_DEFAULT. A fresh copy. */
export function rulesOf(rules: Rules | undefined): Rules {
  return { ...(rules ?? RULES_DEFAULT) };
}

/** The preset these rules are, or null for a mix (probes). */
export function rulesetName(r: Rules): RulesetName | null {
  return RULESET_NAMES.find((k) => RULE_KEYS.every((key) => !!RULESETS[k][key] === !!r[key])) ?? null;
}

/** A preset's rules, as a fresh object for a setup. */
export const ruleset = (name: RulesetName): Rules => ({ ...RULESETS[name] });

/**
 * Rules from the wire or a save: the known keys, each a boolean, and nothing
 * else; else null. A key added later (LATE_KEYS) may be missing, and is
 * then left out (off), so saves from before it still load and hash the same.
 */
export function parseRules(o: unknown): Rules | null {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const r = o as Record<string, unknown>;
  if (Object.keys(r).some((k) => !RULE_KEYS.includes(k as keyof Rules))) return null;
  const out = {} as Rules;
  for (const k of RULE_KEYS) {
    if (r[k] === undefined && LATE_KEYS.includes(k)) continue;
    if (typeof r[k] !== 'boolean') return null;
    out[k] = r[k] as boolean;
  }
  return out;
}
