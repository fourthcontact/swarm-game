import { onTestFinished } from 'vitest';
import type { Command } from '../src/sim/commands';
import { NestType } from '../src/sim/constants';
import type { MatchSetup } from '../src/sim/setup';
import { step } from '../src/sim/step';
import type { TerrainSpec } from '../src/sim/terrain';
import { World, type Nest } from '../src/sim/world';

export function botMatch(seed: number, n = 4, size: MatchSetup['size'] = 'medium'): MatchSetup {
  const pers = ['rusher', 'turtler', 'expander', 'opportunist'] as const;
  return {
    seed,
    size,
    players: Array.from({ length: n }, (_, i) => ({
      faction: i,
      team: i,
      human: false,
      bot: { difficulty: 2, personality: pers[i % 4] },
    })),
  };
}

/** An empty field with factions 0 and 1 in play, each its own team, and no nests (#322). */
export function arena(seed: number, width: number, height: number, terrain?: TerrainSpec): World {
  const w = new World(seed, width, height, terrain);
  for (const f of [0, 1]) {
    w.factions[f].active = true;
    w.setTeam(f, f);
  }
  return w;
}

/**
 * Put a level-1 Hive held by `owner` at (x, y) and return it (#322). One
 * place builds the Nest, so a new Nest field is added here and nowhere else.
 * `o` overrides any field: `{ spawnAcc: -1e9 }` for a nest that never spawns.
 */
export function nest(w: World, owner: number, x: number, y: number, o: Partial<Nest> = {}): Nest {
  const n: Nest = {
    id: w.nests.length, x, y, r: 26, type: NestType.Hive, owner, level: 1, control: 1, controller: owner, spawnAcc: 0,
    rallyX: x, rallyY: y, feedProgress: 0, feedIncoming: 0, lastSpawn: 0, contested: false, capital: false, lockedUntil: 0, garrison: 0, visited: 0,
    ...o,
  };
  w.nests.push(n);
  return n;
}

export interface RunOpts {
  /** each tick's commands, from the world as it stands */
  think?: (w: World) => readonly Command[];
  /** after each step, before its fx and deaths are cleared; return true to stop */
  each?: (w: World) => boolean | void;
}

/**
 * Step up to `ticks` times, as a client would: clear `fx` and `deaths` after
 * each tick so they don't pile up (#322). Stops once the match is over, since
 * step() does nothing after that. Returns the ticks stepped.
 */
export function runTicks(w: World, ticks: number, o: RunOpts = {}): number {
  let t = 0;
  while (t < ticks && !w.over) {
    step(w, o.think ? o.think(w) : []);
    t++;
    const stop = o.each?.(w);
    w.fx = [];
    w.deaths = [];
    if (stop) break;
  }
  return t;
}

/**
 * A Map-backed localStorage on globalThis, as the browser has (#322). It is
 * put back as it was when the test ends, pass or fail, so it can't leak into
 * the next test. Call it inside a test. Returns the backing map.
 */
export function stubStorage(): Map<string, string> {
  const mem = new Map<string, string>();
  const g = globalThis as { localStorage?: unknown };
  const had = 'localStorage' in g;
  const before = g.localStorage;
  g.localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
    clear: () => mem.clear(),
    key: (i: number) => [...mem.keys()][i] ?? null,
    get length() {
      return mem.size;
    },
  };
  onTestFinished(() => {
    if (had) g.localStorage = before;
    else delete g.localStorage;
  });
  return mem;
}
