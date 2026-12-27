/**
 * Rulesets (#520): which of the #456 rules a match plays with. Each match
 * carries its own in MatchSetup.rules, so rooms and replays run the same
 * rules. The rules' numbers stay in constants.ts (POSITIONING, FORMATION, …),
 * where probes can still tune them; this only says which rules are on.
 *
 * Rush is main's game plus outriders and own-kind power prices, which are
 * always on. Tactical turns everything on but Spear siege, which is off in both
 * for now (#468); a setup can still name it.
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
  /** quick march (#526): formations march at their mean pace and don't wait (FORMATION.quickFloor) */
  quickMarch: boolean;
  /** choose your start (#514, START_PICK): generated maps, and never in Hold the line */
  startPick: boolean;
  /**
   * Playtest rules (#534), off in every ruleset and absent unless on, so
   * setups, saves and goldens without them are unchanged. `?walls` turns
   * both on for Tactical. Drawn walls held by Shields, and shelter (WALLS).
   */
  walls?: boolean;
  /** retype a nest by attune, with a changeover (RETYPE) */
  retype?: boolean;
  /** the slower pace (PACE in pace.ts), also a playtest key: `?pace`, for Tactical */
  pace?: boolean;
  /** Convert (convert.ts), also a playtest key: dots walk into a nest and come out as its type. `?convert`, for Tactical */
  convert?: boolean;
}

/** The playtest keys (#534): optional, and only ever present as true. */
export const PLAYTEST_KEYS = ['walls', 'retype', 'pace', 'convert'] as const;

export type RulesetName = 'rush' | 'tactical';
export const RULESET_NAMES: readonly RulesetName[] = ['rush', 'tactical'];
export const RULE_KEYS: readonly (keyof Rules)[] = ['positioning', 'formation', 'siege', 'elbow', 'outriders', 'quickMarch', 'startPick'];

export const RULESETS: Readonly<Record<RulesetName, Readonly<Rules>>> = {
  rush: { positioning: false, formation: false, siege: false, elbow: false, outriders: true, quickMarch: false, startPick: false },
  tactical: { positioning: true, formation: true, siege: false, elbow: true, outriders: true, quickMarch: true, startPick: true },
};

/**
 * The rules of a setup that names none: what the sim ran before rulesets, so
 * tests, goldens and old replays keep their outcomes. That is Tactical
 * without the start picker, which a setup had to ask for (#514), and without
 * quick march, which came later (#526), but with Spear siege, which Tactical
 * has since dropped (#468). The app always names its rules. Probes set this with the RULES env option
 * (scripts/env.ts); nothing else should change it.
 */
export const RULES_DEFAULT: Rules = { ...RULESETS.tactical, siege: true, startPick: false, quickMarch: false };

/** A setup's rules: its own, else RULES_DEFAULT. A fresh copy. */
export function rulesOf(rules: Rules | undefined): Rules {
  return { ...(rules ?? RULES_DEFAULT) };
}

/** The preset these rules are, or null for a mix (probes). Playtest keys (#534) don't count: a label, not an identity. */
export function rulesetName(r: Rules): RulesetName | null {
  return RULESET_NAMES.find((k) => RULE_KEYS.every((key) => RULESETS[k][key] === r[key])) ?? null;
}

/** A preset's rules, as a fresh object for a setup. */
export const ruleset = (name: RulesetName): Rules => ({ ...RULESETS[name] });

/** Keys a setup from an older build may lack, and what that means: the rule wasn't there (#526). */
const LATER_KEYS: Partial<Rules> = { quickMarch: false };

/** Rules from the wire or a save: exactly the known keys, each a boolean; else null. A key added later (LATER_KEYS) may be missing. */
export function parseRules(o: unknown): Rules | null {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const r: Record<string, unknown> = { ...LATER_KEYS, ...(o as Record<string, unknown>) };
  // Playtest keys (#534) may come along, each a boolean; kept only when on.
  let extra = 0;
  const play: Partial<Rules> = {};
  for (const k of PLAYTEST_KEYS) {
    if (!(k in r)) continue;
    if (typeof r[k] !== 'boolean') return null;
    extra++;
    if (r[k]) play[k] = true;
  }
  if (Object.keys(r).length !== RULE_KEYS.length + extra) return null;
  const out = {} as Rules;
  for (const k of RULE_KEYS) {
    if (typeof r[k] !== 'boolean') return null;
    out[k] = r[k] as boolean;
  }
  return { ...out, ...play };
}
