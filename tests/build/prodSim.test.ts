// The sim as players get it: built with the project's vite config, then run
// (#534). Rollup once dropped the code that stops a unit at an enemy wall, and
// every other test runs the source, so none of them saw it.
import { build } from 'vite';
import { beforeAll, describe, expect, it } from 'vitest';
import { ALL_IN } from '../../src/sim/ai/bot/config';
import { TICK_HZ, WALLS } from '../../src/sim/constants';
import type { Rules } from '../../src/sim/rules';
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

/** A bot match at the slower pace: a hash every 10 s. `late` jumps the clock to where all-ins start after that many ticks. */
function paced(s: Sim, seed: number, ticks: number, rules: Partial<Rules>, late = 0): { hashes: number[]; allIns: number } {
  const w = s.createWorld({ ...botMatch(seed, 4, 'small'), rules: { ...s.ruleset('tactical'), startPick: false, ...rules } });
  if (late) w.domShare = 2; // nobody wins by nests first
  const hashes: number[] = [], out = new Set<number>();
  for (let t = 1; t <= ticks; t++) {
    if (t === late) w.tick = ALL_IN.from * TICK_HZ;
    s.step(w, []);
    w.fx.length = w.deaths.length = 0;
    for (const b of w.bots) if (b.allIn && !b.allIn.muster) out.add(b.faction);
    if (t % 300 === 0) hashes.push(s.fullHash(w));
  }
  return { hashes, allIns: out.size };
}

/** 24 Swarmers into a Forge, and a raid that calls the next batch back: what p0 has, and a hash. */
function converts(s: Sim): { shields: number; back: number; hash: number } {
  const w = new s.World(5, 1000, 600);
  w.rules.convert = true;
  for (const f of [0, 1]) {
    w.factions[f].active = true;
    w.setTeam(f, f);
  }
  const n = nest(w, 0, 500, 300, { type: 1, spawnAcc: -1e9 });
  nest(w, 1, 940, 40, { spawnAcc: -1e9 });
  const dots = (p: number, k: number, kind: number, x: number) => Array.from({ length: k }, (_, i) => s.spawnUnit(w, p, kind, x, 250 + i * 4, x, 300, 60));
  const send = () => s.applyCommand(w, { t: 'convert', p: 0, nest: n.id, units: dots(0, 24, s.Kind.Dot, 420).map((i) => w.uid[i]) });
  expect(send()).toBeNull();
  for (let t = 0; t < 1500; t++) s.step(w, []);
  const count = (kind: number) => { let k = 0; for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === 0 && w.kind[i] === kind) k++; return k; };
  const shields = count(s.Kind.Tank);
  expect(send()).toBeNull();
  dots(1, 3, s.Kind.Tank, 500);
  for (let t = 0; t < 10; t++) s.step(w, []);
  let back = 0;
  for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === 0 && w.kind[i] === s.Kind.Dot && w.state[i] === 0) back++;
  return { shields, back, hash: s.fullHash(w) };
}

describe('production build (#534)', () => {
  it('a drawn wall pushes back an enemy that touches it, as in the source', () => {
    const b = touch(built);
    expect(b.x).toBeLessThan(500 - WALLS.thick);
    expect(b).toEqual(touch(source));
  });

  // Seeds whose units run into walls: seed 3 from tick 1711 (picked again when four starts moved to the corners, #456), seed 19 from 1470 (when bots began sizing attacks by strength and saving up, #456).
  it.each([
    [3, 4, 2100],
    [19, 2, 1800],
  ])('a bot match with walls on hashes as in the source (seed %i)', (seed, players, ticks) => {
    const b = match(built, seed, players, ticks);
    expect(b.walls).toBeGreaterThan(0);
    expect(b).toEqual(match(source, seed, players, ticks));
  });

  // Long enough for bots' attacks to gather and rest; the match below covers the late rules.
  it('a bot match at the slower pace hashes as in the source', () => {
    const b = paced(built, 5, 3600, { pace: true });
    expect(b).toEqual(paced(source, 5, 3600, { pace: true }));
    expect(b.hashes).not.toEqual(paced(source, 5, 3600, {}).hashes);
  }, 60_000);

  it('dots convert at a Forge as in the source', () => {
    const b = converts(built);
    expect(b.shields).toBe(8);
    expect(b).toEqual(converts(source));
  });

  it('so does one with walls and the slower pace where a bot goes all in', () => {
    const rules = { walls: true, retype: true, pace: true };
    // seed 6: two bots go all in (picked again when four starts moved to the corners, #456)
    const b = paced(built, 6, 9900, rules, 6600);
    expect(b.allIns).toBeGreaterThan(0);
    expect(b).toEqual(paced(source, 6, 9900, rules, 6600));
  }, 60_000);
});
