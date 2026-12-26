// The sim as players get it: built with the project's vite config, then run
// (#534). Rollup once dropped the code that stops a unit at an enemy wall, and
// every other test runs the source, so none of them saw it.
import { build } from 'vite';
import { beforeAll, describe, expect, it } from 'vitest';
import { WALLS } from '../../src/sim/constants';
import * as source from './simEntry';
import { botMatch, nest } from '../helpers';

type Sim = typeof source;
let built: Sim;
const OUT = 'node_modules/.cache/prod-sim';

beforeAll(async () => {
  await build({
    logLevel: 'warn',
    build: {
      outDir: OUT,
      emptyOutDir: true,
      copyPublicDir: false,
      rollupOptions: {
        input: 'tests/build/simEntry.ts',
        preserveEntrySignatures: 'strict',
        output: { entryFileNames: 'sim.mjs', chunkFileNames: '[name].mjs' },
      },
    },
  });
  built = (await import(/* @vite-ignore */ new URL(`../../${OUT}/sim.mjs`, import.meta.url).href)) as Sim;
  await Promise.all([source.loadPlaytest(), built.loadPlaytest()]);
}, 60_000);

/**
 * p1's wall on x=500, built up, and a p0 Raider put down touching it: x after
 * one tick. A Raider sent at the wall would prove nothing: it stops to fight
 * before it touches.
 */
function touch(s: Sim): { x: number; hash: number } {
  const w = new s.World(5, 1000, 600);
  w.rules.walls = true;
  for (const f of [0, 1]) {
    w.factions[f].active = true;
    w.setTeam(f, f);
    w.factions[f].energy = 100;
  }
  const holders = [0, 1, 2, 3, 4].map((k) => s.spawnUnit(w, 1, s.Kind.Tank, 540, 250 + k * 25, 540, 250 + k * 25, 10));
  // a nest each, far off, so the match goes on
  nest(w, 0, 60, 560, { spawnAcc: -1e9 });
  nest(w, 1, 940, 40, { spawnAcc: -1e9 });
  expect(s.applyCommand(w, { t: 'wall', p: 1, units: holders.map((i) => w.uid[i]), pts: [500, 225, 500, 375] })).toBeNull();
  for (let t = 0; t < 450; t++) s.step(w, []);
  const foe = s.spawnUnit(w, 0, s.Kind.Swift, 499, 300, 640, 300, 10);
  s.step(w, []);
  return { x: w.x[foe], hash: s.fullHash(w) };
}

/** A bot match with walls on: a hash every 10 s, and the most walls standing. */
function match(s: Sim, seed: number, players: number, ticks: number): { hashes: number[]; walls: number } {
  const w = s.createWorld({ ...botMatch(seed, players, 'small'), rules: { ...s.ruleset('tactical'), walls: true, retype: true } });
  const hashes: number[] = [];
  let walls = 0;
  for (let t = 1; t <= ticks; t++) {
    s.step(w, []);
    w.fx.length = w.deaths.length = 0;
    walls = Math.max(walls, w.walls?.length ?? 0);
    if (t % 300 === 0) hashes.push(s.fullHash(w));
  }
  return { hashes, walls };
}

describe('production build (#534)', () => {
  it('a drawn wall pushes back an enemy that touches it, as in the source', () => {
    const b = touch(built);
    expect(b.x).toBeLessThan(500 - WALLS.thick);
    expect(b).toEqual(touch(source));
  });

  // Seeds whose units run into walls: seed 5 from tick 840, seed 2 from 3324.
  it.each([
    [5, 4, 1800],
    [2, 2, 3780],
  ])('a bot match with walls on hashes as in the source (seed %i)', (seed, players, ticks) => {
    const b = match(built, seed, players, ticks);
    expect(b.walls).toBeGreaterThan(0);
    expect(b).toEqual(match(source, seed, players, ticks));
  });
});
