// Playtest rules' code, loaded on first use (#534). Drawn walls are off in
// every ruleset, so their sim code (walls.ts, ai/bot/walls.ts) stays out of
// the main chunk (#197): each registers itself here when imported, and the
// sim reaches it only in a match with Rules.walls on. The app loads it with
// the `?walls` flag; probes load it through scripts/env.ts, tests by import.
// A match with walls on and the code not loaded fails at createWorld, loudly,
// rather than playing differently from its peers.
import type { Command } from './commands';
import type { Nest, World } from './world';
import type { ThinkCtx } from './ai/bot/context';
import type { Bot } from './ai/bot';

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
  wallUp(b: Bot, w: World, t: ThinkCtx): void;
  wallDefence(w: World, me: number): Float64Array | null;
  spearsFirst(w: World, t: ThinkCtx, n: Nest, count: number): number[];
  wallAim(w: World, me: number, n: Nest): [number, number] | null;
  /** me's route between the two points crosses an enemy wall */
  walled(w: World, me: number, fx: number, fy: number, tx: number, ty: number): boolean;
}

// Plain `let`s set through functions, not fields of a const object. With
// `const P = { walls: null }` filled in by the lazy chunk, Rollup took every
// call through it for a call on null that changes nothing. It then dropped the
// code in movement.ts that reads wallBlock's output array, so in production
// builds enemies walked through walls (tests/build/prodSim.test.ts).
let sim: WallsSim | null = null;
let bot: WallsBot | null = null;

export function registerWalls(code: WallsSim): void {
  sim = code;
}
export function registerWallsBot(code: WallsBot): void {
  bot = code;
}

/** Has the walls code loaded, sim and bot? */
export const playtestLoaded = (): boolean => !!sim && !!bot;

/** The walls code; only called with walls on, which createWorld checks it has. */
export const wallsSim = (): WallsSim => sim!;
export const wallsBot = (): WallsBot => bot!;

/** Throws when a match with walls on would run without their code. */
export function needPlaytest(rules: { walls?: boolean } | undefined): void {
  if (rules?.walls && !playtestLoaded()) throw new Error('walls (#534): this match needs the walls code; open the game with ?walls');
}

