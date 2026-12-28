import { Kind } from './constants';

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
   * Drawn walls held by Shields, and shelter (WALLS, #534). This key and the
   * three below are on in every Tactical skirmish and room (matchRules in
   * game/matchSetup.ts, #456). RULESETS leaves them out, since the campaign
   * and the tutorial play Tactical without them. They are absent unless on,
   * so setups, saves and goldens without them are unchanged.
   */
  walls?: boolean;
  /** retype a nest by attune, with a changeover (RETYPE) */
  retype?: boolean;
  /** the slower pace (PACE in pace.ts); not in Hold the line */
  pace?: boolean;
  /** Convert (convert.ts): dots walk into a nest and come out as its type */
  convert?: boolean;
  /**
   * Trials (`?scale`, #456), set by app/dev/scale only. parseRules refuses
   * them, so no room or save can carry them; one that is adopted goes through
   * OPTIONAL_KEYS and a PROTOCOL_VERSION bump.
   */
  /** dots keep this share of the usual distance from each other */
  spacing?: number;
  /** paths on a finer grid, through any gap a dot fits (FINE_TILE) */
  gaps?: boolean;
  /** what is smaller than usual, and its share of the usual size (sizeOf) */
  sizes?: Partial<Record<SizeKey, number>>;
}

/**
 * turret: how far turrets and a Bastion's armor reach; crystal, drop: the zone to stand on;
 * range: how far dots shoot, and spear: how far Spears do, whose reach is their strength; clear: how far drawn walls keep from nests; wall: a segment's length
 * and thickness, and the guards' rows behind it; home: how far from a nest's middle its first
 * dots, its guards and new dots stand; machine: Convert's machine, and how far out it stands;
 * nova, barrage: their radius; blink: how far it jumps; warp: a map gate's ring,
 * and how far from a nest a cast one stands; gate: a cast one's ring; launch: how far from a nest a Barrage
 * may land; guard: the least a guard behind a drawn wall reaches; speed: how fast every dot walks;
 * capture: the slower pace's capture speed, until its ending. With any of them set, an order onto a crystal or a drop
 * goes to its middle (zoneAt in commands.ts).
 */
export type SizeKey = 'turret' | 'crystal' | 'drop' | 'range' | 'spear' | 'clear' | 'wall' | 'home' | 'machine' | 'nova' | 'barrage' | 'blink' | 'warp' | 'gate' | 'launch' | 'guard' | 'speed' | 'capture';

/** This match's share of the usual size for `k`: 1 without the trial. */
export const sizeOf = (w: { rules: Rules }, k: SizeKey): number => w.rules.sizes?.[k] ?? 1;

/** The same for how far a dot of `kind` shoots. */
export const rangeOf = (w: { rules: Rules }, kind: number): number => sizeOf(w, kind === Kind.Lancer ? 'spear' : 'range');

/** The optional keys (#534): only ever present as true. */
export const OPTIONAL_KEYS = ['walls', 'retype', 'pace', 'convert'] as const;

export type RulesetName = 'rush' | 'tactical';
export const RULESET_NAMES: readonly RulesetName[] = ['rush', 'tactical'];
export const RULE_KEYS: readonly Exclude<keyof Rules, 'spacing' | 'sizes'>[] = ['positioning', 'formation', 'siege', 'elbow', 'outriders', 'quickMarch', 'startPick'];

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

/** The preset these rules are, or null for a mix (probes). OPTIONAL_KEYS don't count: a label, not an identity. */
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
  // Optional keys (#534) may come along, each a boolean; kept only when on.
  let extra = 0;
  const play: Partial<Rules> = {};
  for (const k of OPTIONAL_KEYS) {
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
