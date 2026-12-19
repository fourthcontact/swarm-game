/** A run's data (#350): the map, the Bloom and the run's state as saved, and the difficulty rules. */

import type { CaveLevel, MapSize, TerrainLevel } from '../../sim/mapgen';
import { ruleset, type Rules, type RulesetName } from '../../sim/rules';
import type { BattleReport, Brood } from '../broods';
import type { Warlord } from '../warlords';

export const MAP_W = 1000;
export const MAP_H = 620;
export const RUN_VERSION = 2;
/** The finale rules a run's finale node was built with (#252). Older saves have none: loadRun brings them up to date once. */
export const FINALE_RULES = 1;

/**
 * The run's difficulty, chosen when it starts. Mostly the Bloom: its pace is a
 * share of the fastest the shortest route survives, so the lower it is, the
 * more lost battles a run can take before the Bloom catches it. Gentle also
 * holds the Bloom still after a lost battle and costs broods less; the two ends
 * shift the bots a level on some nodes, and the finale's rivals differ by
 * difficulty. Three smooth dials scale the rest: rival production, how much
 * of a lost finale's damage the heart keeps, and the salvage a lost battle
 * pays. Tuned against the #68 targets (win % at skill 1 / 0.5: Gentle
 * 90/60, Standard 70/35, Hard 45, Brutal 20).
 * Calibrated with scripts/run-probe.ts against the human proxy's skill dial.
 */
export type RunDifficulty = 'gentle' | 'standard' | 'hard' | 'brutal';
export interface DifficultyRules {
  name: string;
  blurb: string;
  /** Bloom pace, as a share of the fastest the shortest route survives */
  pace: number;
  /** share of a turn's Bloom advance after a lost battle (#253: Gentle's Bloom slows, it doesn't stop) */
  lossStep: number;
  /** bot difficulty shift: -1 on Normal nodes (Gentle), +1 on Hard nodes (Brutal, whose finale also needs the rivals beaten) */
  bots: -1 | 0 | 1;
  /**
   * the finale's rivals and their bot difficulty (#68: it was the wall, a quarter of attempts won at 3 Hard rivals).
   * #252: one level above the run's hardest regular node, at most Brutal, so the finale is the run's hardest battle.
   * At most 2 Brutal rivals, as on Brutal's own late nodes: 3 won a tenth of finales, harder than Brutal's.
   */
  finale: { rivals: number; difficulty: number };
  /** share of its size a fielded brood keeps after a lost battle */
  lossKeep: number;
  /**
   * rival production, on top of their bot level: a smooth dial where bot levels are steps (#68).
   * #516: Standard 0.9 → 0.75 and Hard 1 → 0.85 after outriders (#513), whose rivals' Raiders take
   * undefended nests, cut full-run wins to 39% and 21% (144 runs; now 66% and 47%).
   */
  rivalProd: number;
  /** share of the damage done to the heart in a lost finale that it still bears next time (#68) */
  heartCarry: number;
  /** share of the node's reward a lost battle still pays (#68) */
  salvage: number;
  /** lost battles that can be fought again this run, for biomass (#253) */
  retries: number;
}
export const DIFFICULTIES: RunDifficulty[] = ['gentle', 'standard', 'hard', 'brutal'];
export const RUN_DIFFICULTY: Record<RunDifficulty, DifficultyRules> = {
  gentle: { name: 'Gentle', blurb: 'A slow Bloom, lighter losses and easier battles.', pace: 0.45, lossStep: 0.5, bots: -1, finale: { rivals: 2, difficulty: 3 }, lossKeep: 0.75, rivalProd: 0.8, heartCarry: 0.75, salvage: 0.35, retries: 3 },
  standard: { name: 'Standard', blurb: 'The Bloom leaves room for a lost battle or two.', pace: 0.45, lossStep: 1, bots: 0, finale: { rivals: 2, difficulty: 3 }, lossKeep: 0.5, rivalProd: 0.75, heartCarry: 0.5, salvage: 0.35, retries: 2 },
  hard: { name: 'Hard', blurb: 'A faster Bloom: little room for losses.', pace: 0.5, lossStep: 1, bots: 0, finale: { rivals: 2, difficulty: 3 }, lossKeep: 0.5, rivalProd: 0.85, heartCarry: 0.25, salvage: 0.2, retries: 1 },
  brutal: { name: 'Brutal', blurb: "Hard's Bloom, Brutal bots late on, and a finale where every enemy must fall.", pace: 0.5, lossStep: 1, bots: 1, finale: { rivals: 2, difficulty: 3 }, lossKeep: 0.5, rivalProd: 1, heartCarry: 0, salvage: 0, retries: 0 },
};
/** saves from before difficulty were Standard */
export const difficultyOf = (run: { difficulty?: RunDifficulty }): RunDifficulty => run.difficulty ?? 'standard';
/**
 * A run's ruleset (#520). Runs saved before rulesets were played with
 * Tactical's rules, and the #519 retune was measured with them: Tactical.
 */
export const runRules = (run: { rules?: RulesetName }): RulesetName => run.rules ?? 'tactical';
/**
 * A battle's rules for a run's ruleset: the preset without the start picker,
 * which the campaign never had (its starts come from the run's broods).
 */
export const battleRules = (name: RulesetName): Rules => ({ ...ruleset(name), startPick: false });

export type NodeKind = 'start' | 'conquest' | 'domination' | 'hold' | 'finale';

export interface RunNode {
  id: number;
  x: number;
  y: number;
  links: number[];
  kind: NodeKind;
  /** hops from the start */
  depth: number;
  /** the battle's own seed */
  seed: number;
  size: MapSize;
  caves: CaveLevel;
  terrain: TerrainLevel;
  rivals: number;
  /** bot difficulty 0..3 */
  difficulty: number;
  /** biomass for winning here (before nests, survivors and speed) */
  reward: number;
  /** winning here rescues a brood of this kind */
  rescue?: number;
  /** reaching this node saves a checkpoint the run can restart from once */
  checkpoint?: boolean;
  /** the warlord whose domain this node is in (its id) */
  domain?: number;
}

/** Where the Bloom grows from: a node you left, and the Bloom time you left it. */
export interface BloomSeed {
  x: number;
  y: number;
  born: number;
}

/**
 * The Bloom (#88): a band it waits in, off the left edge (x of its edge at
 * height y is `front + frontShape(y)`; it stays put), plus a circle around
 * every node you've left, growing by `step` a turn after a turn's lag.
 */
export interface Bloom {
  /** the band's edge (older saves: where their left-to-right front stopped) */
  front: number;
  /** how far a circle grows each turn */
  step: number;
  /** how far ahead the band runs at the top and bottom edges */
  bulge: number;
  /** [amplitude, frequency, phase] ripples along the band */
  waves: [number, number, number][];
  /** turns it has grown (it pauses after a loss on Gentle) */
  time: number;
  seeds: BloomSeed[];
}

export type RunStatus = 'active' | 'won' | 'lost';

export interface RunState {
  v: number;
  id: string;
  seedText: string;
  seed: number;
  /** the player's color */
  color: number;
  nodes: RunNode[];
  start: number;
  heart: number;
  /** the node you're standing on */
  at: number;
  /** nodes you've taken (a visited node is passed through without a battle) */
  visited: number[];
  /** nodes the Bloom has swallowed */
  swallowed: number[];
  /** the heart's wounds from lost finales: the share of its HP it starts the next one without (heartCarry) */
  heartWound?: number;
  /** FINALE_RULES when the finale node was built or last brought up to date (older saves: none) */
  finaleRules?: number;
  bloom: Bloom;
  turn: number;
  /** chosen at the start (older saves: Standard, see difficultyOf) */
  difficulty?: RunDifficulty;
  /** the battles' ruleset (#520), chosen at the start (older saves: Tactical, see runRules) */
  rules?: RulesetName;
  broods: Brood[];
  nextBrood: number;
  /** the broods fielded last time, as the default pick */
  fielded: number[];
  /** nest types usable in battle (bitmask; the Hive always) and Nova */
  unlocks: { nests: number; nova: boolean };
  biomass: number;
  /** run-wide rewards: power variants, perks and pacts (ids in rewards.ts) */
  perks: string[];
  /** a rescued brood waiting for a place (#134): the roster was full, so it's a swap or let it go */
  recruit?: Brood;
  /** a reward offer waiting to be picked (saved, so reloading shows the same one) */
  offer?: { ids: string[]; rerolls: number; weight?: Record<'common' | 'uncommon' | 'rare', number> };
  /** rival warlords and their domains (#66; older saves have none) */
  warlords?: Warlord[];
  status: RunStatus;
  /** why a lost run ended */
  lostTo?: 'broods' | 'bloom';
  /** the run as it stood at the checkpoint (JSON), until it's used */
  checkpointSave?: string;
  checkpointUsed: boolean;
  created: number;
  updated: number;
  log: { turn: number; node: number; won: boolean }[];
  /**
   * Biomass earned from battles over the whole run, spending aside (#271). Set from the run's start only:
   * a run from an older build never gets it, so its count can't be mistaken for the whole run's.
   */
  gathered?: number;
  /** broods that died, in order (#271; from the run's start only, like `gathered`) */
  fallen?: { id: number; name: string; kind: Brood['kind'] }[];
  /** lost battles reopened so far (#253) */
  retried?: number;
  /** retries paid per node (keys: node ids), so each retry of the same battle costs more; cleared when you win there */
  tries?: Record<string, number>;
  /** nodes you lost a battle at (#253): sealed until you pay to fight there again */
  sealed?: number[];
  /** the battle under way (#266), saved as it starts: a run resumed with it set left that battle (inBattle.ts) */
  fighting?: { node: number; fielded: number[]; turn: number; report?: BattleReport };
}
