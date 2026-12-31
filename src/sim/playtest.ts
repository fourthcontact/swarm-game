// The code of rules only Tactical skirmishes and rooms play, loaded on first
// use (#534; named for the playtests they came from). The menu's demo, Rush,
// the campaign and the tutorial never need drawn walls, the slower pace or
// Convert, so their sim code (walls.ts, pace.ts, the same names in ai/bot/, and
// convert.ts) stays out of the main chunk (#197): each registers itself here
// when imported, and the sim reaches it only in a match with one of those
// rules on. The app loads it ahead of such a match (app/tacticalPart.ts);
// probes load it through scripts/env.ts, tests by import. A match with
// any of them on and the code not loaded fails at createWorld, loudly, rather than
// playing differently from its peers.
import { escalation } from './constants';
import { sizeOf } from './rules';
import type { Command } from './commands';
import type { ConvertPick } from './convert';
import type { Concede, Convert, Nest, World } from './world';
import type { ThinkCtx } from './ai/bot/context';
import type { Bot } from './ai/bot';
import type { MapSpec } from './mapgen';
import type { MatchSetup } from './setup';

export interface WallsSim {
  updateWalls(w: World): void;
  wallOrder(w: World, p: number, slots: number[], pts: number[]): 'locked' | 'units' | 'target' | null;
  /** the `guard` order: post units behind p's wall nearest (x, y) */
  guardOrder(w: World, p: number, slots: number[], x: number, y: number): 'locked' | 'units' | 'target' | null;
  /** a power's blast on the segments hostile to `by` within r of (x, y) */
  blast(w: World, by: number, x: number, y: number, r: number, dmg: number, fall: number): void;
  /** hash the walls and guards */
  mix(w: World, mix: (v: number) => void): void;
  wallBlock(w: World, i: number, x0: number, y0: number, x1: number, y1: number, out: number[]): void;
  hitWall(w: World, i: number, tx: number, ty: number, march?: boolean): number;
  blinkStop(w: World, i: number, x0: number, y0: number, x1: number, y1: number, out: number[]): void;
  keepHolders(w: World, slots: number[]): number[];
  shelterMult(w: World, n: Nest): number;
  /** Terrain.steer and walkDist for a unit of `me`, with hostile walls priced in */
  steer(w: World, me: number, x: number, y: number, tx: number, ty: number): boolean;
  walkDist(w: World, me: number, x: number, y: number, tx: number, ty: number): number;
}

export interface WallsBot {
  allIn(b: Bot, w: World, t: ThinkCtx): void;
  wallUp(b: Bot, w: World, t: ThinkCtx): void;
  wallDefence(w: World, me: number): Float64Array | null;
  spearsFirst(w: World, t: ThinkCtx, n: Nest, count: number): number[];
  wallAim(w: World, me: number, n: Nest): [number, number] | null;
  /** me's route between the two points crosses an enemy wall */
  walled(w: World, me: number, fx: number, fy: number, tx: number, ty: number): boolean;
}

/** The slower pace (pace.ts): only asked in a match with it on. */
export interface PaceSim {
  /** multiply every dot's speed, every nest's spawn rate and the energy trickle */
  move(w: World): number;
  spawn(w: World): number;
  energy(w: World): number;
  /** multiply what a crystal gives, and the energy drawn walls cost */
  crystal(): number;
  wall(): number;
  /** multiplies the damage of dots, turrets and the Colossus */
  fight(w: World): number;
  /** the Spear proposals (PACE.trial, #456) */
  trial(): { charge: { speed: number; kinds: number[] }; dps: number; splash: number; fade: number };
  /** turns Spear i toward (dx, dy) for a tick, true once that's in front of it (facing.ts); null: Spears shoot any way at once */
  turning(): ((w: World, i: number, dx: number, dy: number) => boolean) | null;
  /** how long a Spear aims before its first shot (s) */
  aim(w: World): number;
  /** multiplies every change standing dots make to a nest's control */
  capture(w: World): number;
  /** 0 before escalation, 1 once it is complete */
  escalation(w: World): number;
  /** the tick escalation is `k` (0..1) of the way through */
  escalationAt(k: number): number;
  /** the share of nests that wins, from the match's own `share` */
  winShare(w: World, share: number): number;
  // the bots' side (ai/bot/pace.ts)
  openingEnd(w: World, f: number): number;
  holdsOff(b: Bot, w: World, n: Nest): boolean;
  startRest(b: Bot, w: World, n: Nest): void;
  /** a look at whether to give up; true once the bot has resigned */
  concede(b: Bot, w: World): boolean;
  /** p's answer to a side of bots asking to resign; false if nobody asked p */
  answerConcede(w: World, p: number, team: number, ok: boolean): boolean;
  /** the side p is being asked about and hasn't answered, or null */
  askedOf(w: World, p: number): Concede | null;
  /** gather `group` in the open before it attacks n; false to go straight in */
  gather(b: Bot, w: World, t: ThinkCtx, group: number[], n: Nest): boolean;
}

/** Convert (convert.ts): only asked in a match with it on. */
export interface ConvertSim {
  /** the `convert` order: `slots` of p's into nest `id` */
  order(w: World, p: number, id: number, slots: number[]): 'locked' | 'target' | 'needless' | 'units' | null;
  /** what would go into p's nest `n` from `slots` now, and come out; null for nothing, or if it takes none now */
  pick(w: World, p: number, n: Nest, slots: readonly number[]): ConvertPick | null;
  /** a converting unit's step, before it moves; false once it has gone in */
  walk(w: World, s: number): boolean;
  /** the batch nest `id` is working on, whose machine its dots make for */
  at(w: World, id: number): Convert | undefined;
  /** work on every batch under way */
  update(w: World): void;
  /** supply p's dots inside nests still use */
  held(w: World, p: number): number;
}

// Plain `let`s set through functions, not fields of a const object. With
// `const P = { walls: null }` filled in by the lazy chunk, Rollup took every
// call through it for a call on null that changes nothing. It then dropped the
// code in movement.ts that reads wallBlock's output array, so in production
// builds enemies walked through walls (tests/build/prodSim.test.ts).
let sim: WallsSim | null = null;
let bot: WallsBot | null = null;
let pace: PaceSim | null = null;
let convert: ConvertSim | null = null;
let varied: Varied | null = null;

export function registerWalls(code: WallsSim): void {
  sim = code;
}
export function registerWallsBot(code: WallsBot): void {
  bot = code;
}
export function registerPace(code: PaceSim): void {
  pace = code;
}
export function registerConvert(code: ConvertSim): void {
  convert = code;
}

export function registerVaried(code: Varied): void {
  varied = code;
}

/** Has the playtest rules' code loaded? playtestLoad.ts brings all of it at once. */
export const playtestLoaded = (): boolean => !!sim && !!bot && !!pace && !!convert;

/** The walls code; only called with walls on, which createWorld checks it has. */
export const wallsSim = (): WallsSim => sim!;
export const wallsBot = (): WallsBot => bot!;
/** Convert's code; only called in a match with it on. */
export const convertSim = (): ConvertSim => convert!;

/** The slower pace's code in a match that plays it, else null: `paceOf(w)?.capture(w) ?? 1`. */
export const paceOf = (w: World): PaceSim | null => (w.rules.pace ? pace : null);

/** Multiplies every dot's speed in this match, for what plans by walking time too. */
export const moveOf = (w: World): number => paceOf(w)?.move(w) ?? sizeOf(w, 'walk');

/** Multiplies what dots, turrets and the Colossus deal in this match; powers and rifts aren't slowed. */
export const fightOf = (w: World): number => paceOf(w)?.fight(w) ?? 1;

/** Escalation on this match's schedule, 0..1. */
export const escalationOf = (w: World): number => paceOf(w)?.escalation(w) ?? escalation(w.tick);

/** The code that varies a map's rocks and rifts; only called with `varied` on, which createWorld checks it has. */
export const variedMap = (map: MapSpec, setup: MatchSetup): MapSpec => varied!(map, setup);

type Varied = (map: MapSpec, setup: MatchSetup) => MapSpec;
type PlayKeys = { walls?: boolean; pace?: boolean; convert?: boolean; small?: boolean; varied?: boolean };

/** Do these rules need what only Tactical loads? Rush needs the varied maps alone. */
export const tacticalCode = (rules: PlayKeys | undefined): boolean => !!(rules?.walls || rules?.pace || rules?.convert || rules?.small);

/** Do these rules need playtest code that isn't loaded yet? */
export const lacksPlaytest = (rules: PlayKeys | undefined): boolean => (tacticalCode(rules) && !playtestLoaded()) || (!!rules?.varied && !varied);

/** Throws when a match with walls, the slower pace, Convert or varied maps on would run without their code. */
export function needPlaytest(rules: PlayKeys | undefined): void {
  if (lacksPlaytest(rules)) throw new Error('playtestLoad.ts not loaded');
}

