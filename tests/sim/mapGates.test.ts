import { describe, expect, it } from 'vitest';
import { applyCommand, type Command } from '../../src/sim/commands';
import { Kind, NEST_RADIUS, NEUTRAL, WARP } from '../../src/sim/constants';
import { canEnter, fixedGate } from '../../src/sim/gates';
import { worldHash } from '../../src/sim/hash';
import { generateMap, type MapSpec } from '../../src/sim/mapgen';
import { createWorld, mapParamsOf, type MatchSetup } from '../../src/sim/setup';
import { fullHash, restoreWorld, snapshotWorld } from '../../src/sim/snapshot';
import { Terrain } from '../../src/sim/terrain';
import { spawnUnit, World } from '../../src/sim/world';
import { arena, nest, runTicks } from '../helpers';

// Fixed map gates (#408).

const d = (ax: number, ay: number, bx: number, by: number) => Math.sqrt((ax - bx) ** 2 + (ay - by) ** 2);

describe('map gates in generation (#408)', () => {
  const teamsOf = (n: number, k: number) => Array.from({ length: n * k }, (_, i) => Math.floor(i / k));

  it('sides and strip place a gate per start, every one between two neutral nests, far apart walking', () => {
    for (const layout of ['sides', 'strip'] as const) {
      for (const [size, teams] of [['giant', teamsOf(2, 3)], ['giant', teamsOf(3, 4)], ['large', teamsOf(2, 3)]] as const) {
        for (let s = 0; s < 3; s++) {
          const m = generateMap({ seed: 408 + s, size, players: teams.length, teams, layout, terrain: 'standard', gates: true });
          const gates = m.gates!;
          // every team gets the same gates: a multiple of the team count
          expect(gates.length % new Set(teams).size).toBe(0);
          // at least one per team; on Giant, rarely fewer than one per start
          expect(gates.length).toBeGreaterThanOrEqual(new Set(teams).size);
          const t = new Terrain(m.terrain, m.width, m.height);
          const ends = new Set<number>();
          for (const g of gates) {
            for (const [n, x, y] of [[g.a, g.ax, g.ay], [g.b, g.bx, g.by]]) {
              expect(m.nests[n].player).toBe(-1);
              expect(ends.has(n)).toBe(false);
              ends.add(n);
              // beside its nest, on open ground
              expect(d(x, y, m.nests[n].x, m.nests[n].y)).toBeLessThan(NEST_RADIUS[m.nests[n].type] + WARP.ring + 60);
              expect(t.clearance(x, y)).toBeGreaterThan(0);
            }
            expect(t.pathDist(g.ax, g.ay, g.bx, g.by, 0)).toBeGreaterThanOrEqual(WARP.apart);
          }
        }
      }
    }
  });

  it('every team reaches its gates as its counterparts do', () => {
    for (let s = 0; s < 4; s++) {
      const teams = teamsOf(2, 3);
      const m = generateMap({ seed: 30 + s, size: 'giant', players: 6, teams, layout: 'sides', terrain: 'standard', gates: true });
      const t = new Terrain(m.terrain, m.width, m.height);
      // each start's walk to its team's nearest back end, by seat in team
      const capOf = (p: number) => m.nests.find((n) => n.player === p)!;
      const reach = (p: number) => Math.min(...m.gates!.map((g) => t.pathDist(capOf(p).x, capOf(p).y, g.ax, g.ay, 0)));
      for (let j = 0; j < 3; j++) expect(Math.max(reach(j), reach(3 + j)) / Math.min(reach(j), reach(3 + j))).toBeLessThan(1.25);
    }
  });

  it('only where a team holds a side: not on per-start layouts or without teams, and only when asked', () => {
    const plain = (o: object): MapSpec => generateMap({ seed: 5, size: 'giant', players: 6, terrain: 'standard', ...o });
    expect(plain({ layout: 'classic', teams: teamsOf(2, 3), gates: true }).gates).toBeUndefined();
    expect(plain({ layout: 'sides', teams: [0, 1, 2, 3, 4, 5], gates: true }).gates).toBeUndefined();
    expect(plain({ layout: 'sides', teams: teamsOf(2, 3) }).gates).toBeUndefined();
  });

  it('a match asks for them on Large and Giant, never on smaller maps or in the campaign finale', () => {
    const setup = (size: MatchSetup['size'], heart = false): MatchSetup => ({
      seed: 1,
      size,
      layout: 'sides',
      players: teamsOf(2, 2).map((team, i) => ({ faction: i, team, human: false })),
      ...(heart ? { heart: { strength: 1, rule: 'heart' as const } } : {}),
    });
    expect(mapParamsOf(setup('large')).gates).toBe(true);
    expect(mapParamsOf(setup('giant')).gates).toBe(true);
    expect(mapParamsOf(setup('medium')).gates).toBeUndefined();
    expect(mapParamsOf(setup('large', true)).gates).toBeUndefined();
    const w = createWorld(setup('giant'));
    expect(w.gates.length).toBe(4);
    expect(w.gates.every((g) => g.fixed && g.p === -1)).toBe(true);
  });
});

/**
 * An open 2400 x 800 field: faction 0 (team 0) holds nest 0 at the left and
 * nest 1 next to it; nest 2 at the right is neutral; faction 1 (team 1) holds
 * nest 3 at the top. A fixed gate from beside nest 1 to beside nest 2.
 */
function field(): World {
  const w = arena(9, 2400, 800);
  w.factions[1].active = true;
  w.setTeam(1, 1);
  nest(w, 0, 150, 400, { spawnAcc: -1e9 });
  nest(w, 0, 300, 400, { spawnAcc: -1e9 });
  nest(w, NEUTRAL, 2200, 400, { spawnAcc: -1e9 });
  // faction 1 holds a nest out of the way, so the match goes on
  nest(w, 1, 1200, 60, { spawnAcc: -1e9 });
  fixedGate(w, { nest: 1, x: 360, y: 400 }, { nest: 2, x: 2140, y: 400 });
  return w;
}
function dots(w: World, owner: number, n: number, x: number, y: number): number[] {
  const out: number[] = [];
  for (let k = 0; k < n; k++) out.push(w.uid[spawnUnit(w, owner, Kind.Dot, x + (k % 10) * 3, y + Math.floor(k / 10) * 3, x, y, 30)]);
  return out;
}
const move = (p: number, units: number[], x: number, y: number): Command => ({ t: 'move', p, units, x, y, nest: -1 });
const xOf = (w: World, uid: number) => w.x[w.uidToSlot.get(uid)!];

describe('map gates in play (#408)', () => {
  it('a team goes in from an end whose nest it holds, and comes out at the other, however many', () => {
    const w = field();
    const g = w.gates[0];
    expect(canEnter(w, g, 0, 1)).toBe(true);
    // the far end's nest is neutral: nobody goes in there
    expect(canEnter(w, g, 0, -1)).toBe(false);
    expect(canEnter(w, g, 1, 1)).toBe(false);
    const us = dots(w, 0, 120, 340, 400);
    applyCommand(w, move(0, us, 2100, 300));
    runTicks(w, 20 * 30);
    // all through (no capacity), far quicker than walking 1800 px
    expect(us.filter((u) => xOf(w, u) > 1900).length).toBe(120);
    expect(w.gates).toHaveLength(1);
    expect(g.closes).toBeGreaterThan(w.tick);
  });

  it("a team that doesn't hold the end walks, even ordered onto its ring", () => {
    const w = field();
    const them = dots(w, 1, 20, 420, 300);
    applyCommand(w, move(1, them, 360, 400));
    runTicks(w, 60);
    expect(them.every((u) => xOf(w, u) < 600)).toBe(true);
  });

  it('losing the entry nest, or a Lockdown on it, shuts that end; dots on their way walk on', () => {
    const w = field();
    const us = dots(w, 0, 30, 150, 600);
    applyCommand(w, move(0, us, 2100, 300));
    const headed = us.filter((u) => w.via[w.uidToSlot.get(u)!] !== 0).length;
    expect(headed).toBeGreaterThan(0);
    w.nests[1].owner = 1;
    runTicks(w, 3);
    expect(us.every((u) => w.via[w.uidToSlot.get(u)!] === 0)).toBe(true);
    // a Lockdown shuts it too
    w.nests[1].owner = 0;
    w.nests[1].lockedUntil = w.tick + 100;
    expect(canEnter(w, w.gates[0], 0, 1)).toBe(false);
  });

  it('a match with map gates replays and snapshots alike', () => {
    const setup: MatchSetup = {
      seed: 77,
      size: 'giant',
      layout: 'strip',
      terrain: 'standard',
      players: [0, 0, 1, 1].map((team, i) => ({ faction: i, team, human: false, bot: { difficulty: 3, personality: 'rusher' } })),
    };
    const a = createWorld(setup), b = createWorld(setup);
    expect(a.gates.length).toBeGreaterThan(0);
    runTicks(a, 900);
    runTicks(b, 900);
    expect(worldHash(a)).toBe(worldHash(b));
    const c = restoreWorld(setup, snapshotWorld(a));
    expect(fullHash(c)).toBe(fullHash(a));
    runTicks(a, 300);
    runTicks(c, 300);
    expect(worldHash(c)).toBe(worldHash(a));
  });
});
