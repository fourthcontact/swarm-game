import { describe, expect, it } from 'vitest';
import { applyCommand, type Command } from '../../src/sim/commands';
import { Kind, MAP_GATE, NEUTRAL, TICK_HZ, WARP } from '../../src/sim/constants';
import { canEnter, fixedGate } from '../../src/sim/gates';
import { worldHash } from '../../src/sim/hash';
import { generateMap, type MapSpec } from '../../src/sim/mapgen';
import { gateCopies, gatesRolled } from '../../src/sim/mapgen/warps';
import { createWorld, mapParamsOf, type MatchSetup } from '../../src/sim/setup';
import { fullHash, restoreWorld, snapshotWorld } from '../../src/sim/snapshot';
import { Terrain } from '../../src/sim/terrain';
import { spawnUnit, World } from '../../src/sim/world';
import { arena, nest, runTicks } from '../helpers';

// Fixed map gates (#408).

const d = (ax: number, ay: number, bx: number, by: number) => Math.sqrt((ax - bx) ** 2 + (ay - by) ** 2);

describe('map gates in generation (#408)', () => {
  const teamsOf = (n: number, k: number) => Array.from({ length: n * k }, (_, i) => Math.floor(i / k));
  /** n seeds from `from` on that the roll gives gates (or, with false, leaves bare) */
  const seedsFrom = (from: number, n: number, rolled = true) => {
    const out: number[] = [];
    for (let s = from; out.length < n; s++) if (gatesRolled(s) === rolled) out.push(s);
    return out;
  };

  it('sides and strip place gate ends on open ground, clear of nests and each other, a third of the map apart', () => {
    for (const layout of ['sides', 'strip'] as const) {
      for (const [size, teams] of [['giant', teamsOf(2, 3)], ['large', teamsOf(2, 2)], ['large', teamsOf(2, 3)]] as const) {
        for (const seed of seedsFrom(408, 3)) {
          const m = generateMap({ seed, size, players: teams.length, teams, layout, terrain: 'standard', gates: true });
          const gates = m.gates!;
          // every team gets the same gates: a multiple of the team count, and at least one each
          expect(gates.length % new Set(teams).size).toBe(0);
          expect(gates.length).toBeGreaterThanOrEqual(new Set(teams).size);
          const t = new Terrain(m.terrain, m.width, m.height);
          // each pair comes as one copy per team's side, in a row
          const P = new Set(teams).size;
          const ends = gates.flatMap((g, i) => [[g.ax, g.ay, Math.floor(i / P)], [g.bx, g.by, Math.floor(i / P)]]);
          for (const [x, y] of ends) {
            expect(t.clearance(x, y)).toBeGreaterThan(MAP_GATE.ring * 0.5);
            for (const n of m.nests) expect(d(x, y, n.x, n.y)).toBeGreaterThanOrEqual(MAP_GATE.clear - 1);
          }
          // other gates' ends keep the spacing; a pair's own copies only the nests' clearance
          ends.forEach(([x, y, p], i) => ends.forEach(([x2, y2, p2], j) => j > i && expect(d(x, y, x2, y2)).toBeGreaterThanOrEqual((p === p2 ? MAP_GATE.clear : MAP_GATE.spacing) - 1)));
          for (const g of gates) expect(t.pathDist(g.ax, g.ay, g.bx, g.by, 0)).toBeGreaterThanOrEqual(MAP_GATE.apart * Math.max(m.width, m.height));
        }
      }
    }
  });

  it('every team reaches its gates as its counterparts do', () => {
    for (const seed of seedsFrom(30, 4)) {
      const teams = teamsOf(2, 3);
      const m = generateMap({ seed, size: 'giant', players: 6, teams, layout: 'sides', terrain: 'standard', gates: true });
      const t = new Terrain(m.terrain, m.width, m.height);
      // each start's walk to its team's nearest back end, by seat in team
      const capOf = (p: number) => m.nests.find((n) => n.player === p)!;
      const reach = (p: number) => Math.min(...m.gates!.map((g) => t.pathDist(capOf(p).x, capOf(p).y, g.ax, g.ay, 0)));
      for (let j = 0; j < 3; j++) expect(Math.max(reach(j), reach(3 + j)) / Math.min(reach(j), reach(3 + j))).toBeLessThan(1.25);
    }
  });

  it('every layout, with or without teams, only when asked', () => {
    const plain = (o: object): MapSpec => generateMap({ seed: seedsFrom(5, 1)[0], size: 'giant', players: 6, terrain: 'standard', ...o });
    for (const layout of ['classic', 'open', 'hubs', 'rim'] as const) {
      expect(plain({ layout, teams: teamsOf(2, 3), gates: true }).gates?.length).toBeGreaterThanOrEqual(2);
      expect(plain({ layout, teams: [0, 1, 2, 3, 4, 5], gates: true }).gates?.length).toBeGreaterThanOrEqual(2);
    }
    expect(plain({ layout: 'sides', teams: teamsOf(2, 3) }).gates).toBeUndefined();
  });

  it('a map has at most four gates; with many starts each pair has fewer copies, on ground as even as can be', () => {
    expect(gateCopies(2)).toEqual([2]);
    expect(gateCopies(4)).toEqual([4]);
    expect(gateCopies(6)).toEqual([3, 2, 1]);
    expect(gateCopies(12)).toEqual([4, 3, 2, 1]);
    for (const players of [6, 8, 12]) {
      const teams = Array.from({ length: players }, (_, i) => i);
      let some = 0;
      for (const seed of seedsFrom(700, 3)) {
        const m = generateMap({ seed, size: 'giant', players, teams, terrain: 'standard', gates: true });
        const n = m.gates?.length ?? 0;
        expect(n).toBeLessThanOrEqual(MAP_GATE.most);
        if (n >= 2) some++;
      }
      expect(some).toBeGreaterThanOrEqual(2);
    }
  });

  it('some maps have none: about MAP_GATE.none of them, on a roll of their own', () => {
    const N = 400;
    const none = Array.from({ length: N }, (_, s) => s).filter((s) => !gatesRolled(s)).length;
    expect(none / N).toBeGreaterThan(MAP_GATE.none - 0.05);
    expect(none / N).toBeLessThan(MAP_GATE.none + 0.05);
    // a seed the roll leaves bare gets no gates, and the same nests as without gates
    const p = { seed: seedsFrom(0, 1, false)[0], size: 'giant' as const, players: 4, teams: [0, 1, 2, 3], terrain: 'standard' as const };
    const on = generateMap({ ...p, gates: true }), off = generateMap(p);
    expect(on.gates).toBeUndefined();
    expect(on.nests).toEqual(off.nests);
  });

  it('a nest gives way to an end, the same one in every sector, so starts stay alike', () => {
    // seeds where open ground alone finds no pair (4 and 6 starts: a pair per start, and fewer copies than starts);
    // the 4-start ones were picked again when those moved to the corners (#456)
    for (const [players, seed] of [[4, 633], [4, 641], [6, 607]]) {
      const p = { seed, size: 'giant' as const, players, teams: Array.from({ length: players }, (_, i) => i), terrain: 'standard' as const };
      const off = generateMap(p), on = generateMap({ ...p, gates: true });
      const lost = off.nests.length - on.nests.length;
      expect(lost).toBeGreaterThan(0);
      // whole groups of copies: one per sector
      expect(lost % players).toBe(0);
      // and the starts keep the same mix of nests
      const mix = (n: MapSpec['nests']) => n.filter((x) => x.player < 0).map((x) => x.type);
      const offMix = mix(off.nests), onMix = mix(on.nests);
      for (const t of new Set(offMix)) expect((offMix.filter((x) => x === t).length - onMix.filter((x) => x === t).length) % players).toBe(0);
      for (const g of on.gates!) for (const n of on.nests) for (const [x, y] of [[g.ax, g.ay], [g.bx, g.by]]) expect(d(x, y, n.x, n.y)).toBeGreaterThanOrEqual(MAP_GATE.clear - 1);
    }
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
 * An open 2400 x 800 field: faction 0 and 2 (team 0) hold nests 0 and 1 at
 * the left; nest 2 at the right is neutral; faction 1 (team 1) holds nest 3 at
 * the top, out of the way, so the match goes on. A map gate stands on its own
 * at (500, 400) and (2000, 400), facing nests 1 and 2.
 */
function field(): World {
  const w = arena(9, 2400, 800);
  for (const f of [1, 2]) w.factions[f].active = true;
  w.setTeam(1, 1);
  w.setTeam(2, 0);
  nest(w, 0, 150, 400, { spawnAcc: -1e9 });
  nest(w, 2, 300, 400, { spawnAcc: -1e9 });
  nest(w, NEUTRAL, 2200, 400, { spawnAcc: -1e9 });
  nest(w, 1, 1200, 60, { spawnAcc: -1e9 });
  fixedGate(w, { nest: 1, x: 500, y: 400 }, { nest: 2, x: 2000, y: 400 });
  return w;
}
function dots(w: World, owner: number, n: number, x: number, y: number): number[] {
  const out: number[] = [];
  for (let k = 0; k < n; k++) out.push(w.uid[spawnUnit(w, owner, Kind.Dot, x + (k % 10) * 3, y + Math.floor(k / 10) * 3, x, y, 30)]);
  return out;
}
const move = (p: number, units: number[], x: number, y: number): Command => ({ t: 'move', p, units, x, y, nest: -1 });
const at = (w: World, uid: number): [number, number] => [w.x[w.uidToSlot.get(uid)!], w.y[w.uidToSlot.get(uid)!]];
const xOf = (w: World, uid: number) => at(w, uid)[0];
const mid = (w: World, us: number[]): [number, number] => {
  const ps = us.map((u) => at(w, u));
  return [ps.reduce((a, p) => a + p[0], 0) / ps.length, ps.reduce((a, p) => a + p[1], 0) / ps.length];
};

describe('map gates in play (#408)', () => {
  it('an end is taken like a weak nest, kept when its takers leave, and drained and retaken by the other team', () => {
    const w = field();
    const g = w.gates[0];
    expect(g.hold).toEqual([-1, -1]);
    expect(canEnter(w, g, 0, 1)).toBe(false);
    const us = dots(w, 0, 8, 495, 395);
    // faster than a level-1 nest: a few seconds for a handful of dots
    runTicks(w, 6 * 30);
    expect(g.hold![0]).toBe(0);
    expect(canEnter(w, g, 0, 1)).toBe(true);
    // the far end is still nobody's
    expect(canEnter(w, g, 0, -1)).toBe(false);
    applyCommand(w, move(0, us, 300, 600));
    runTicks(w, 6 * 30);
    expect(g.hold![0]).toBe(0);
    // the other team drains it to nobody, then takes it
    dots(w, 1, 8, 495, 395);
    runTicks(w, 4 * 30);
    expect(g.hold![0]).not.toBe(0);
    runTicks(w, 6 * 30);
    expect(g.hold![0]).toBe(1);
    expect(canEnter(w, g, 0, 1)).toBe(false);
    expect(canEnter(w, g, 1, 1)).toBe(true);
  });

  it('fighting on an end freezes it', () => {
    const w = field();
    const g = w.gates[0];
    g.hold![0] = 0;
    g.ctl![0] = 1;
    dots(w, 0, 6, 490, 400);
    dots(w, 1, 6, 510, 400);
    runTicks(w, 3);
    expect(g.ctl![0]).toBe(1);
    expect(g.hold![0]).toBe(0);
  });

  it('a team goes in from an end it holds and comes out at the other, however many', () => {
    const w = field();
    const g = w.gates[0];
    g.hold![0] = 0;
    g.ctl![0] = 1;
    const us = dots(w, 0, 120, 480, 400);
    applyCommand(w, move(0, us, 2100, 300));
    runTicks(w, 20 * 30);
    // all through (no capacity), far quicker than walking 1500 px
    expect(us.filter((u) => xOf(w, u) > 1900).length).toBe(120);
    expect(w.gates).toHaveLength(1);
    expect(g.closes).toBeGreaterThan(w.tick);
  });

  it('a group at the middle of an end comes out together, not one by one to be picked off', () => {
    const w = field();
    const g = w.gates[0];
    g.hold![0] = 0;
    g.ctl![0] = 1;
    const us = dots(w, 0, 30, 487, 393);
    applyCommand(w, move(0, us, 2100, 300));
    // 30 dots at WARP.rate a second, plus a tick to start
    runTicks(w, Math.ceil((30 * TICK_HZ) / WARP.rate) + 1);
    expect(us.filter((u) => xOf(w, u) > 1900).length).toBe(30);
  });

  it("ordered onto an end the team doesn't hold, dots wait in it, take it, then go through on their own", () => {
    const w = field();
    const g = w.gates[0];
    const them = dots(w, 1, 20, 560, 300);
    applyCommand(w, move(1, them, 500, 400));
    runTicks(w, 30);
    // not theirs yet: nobody through
    expect(g.hold![0]).toBe(-1);
    expect(them.every((u) => xOf(w, u) < 700)).toBe(true);
    runTicks(w, 15 * 30);
    expect(g.hold![0]).toBe(1);
    expect(them.every((u) => xOf(w, u) > 1900)).toBe(true);
  });

  it('dots go through only near the middle of an end, not anywhere in its ring', () => {
    const w = field();
    const g = w.gates[0];
    g.hold![0] = 0;
    g.ctl![0] = 1;
    // in the ring, outside the black hole
    const us = dots(w, 0, 1, 500 + MAP_GATE.ring - 10, 400);
    applyCommand(w, move(0, us, 500, 400));
    runTicks(w, 1);
    expect(xOf(w, us[0])).toBeLessThan(700);
    runTicks(w, 3 * 30);
    expect(xOf(w, us[0])).toBeGreaterThan(1900);
  });

  it('each dot out of a gate leaves a landing fx: where it landed, from the exit', () => {
    const w = field();
    const g = w.gates[0];
    g.hold![0] = 0;
    g.ctl![0] = 1;
    const us = dots(w, 0, 10, 480, 400);
    applyCommand(w, move(0, us, 500, 400));
    const lands: { x: number; y: number; x0: number; y0: number }[] = [];
    runTicks(w, 5 * 30, { each: (w) => void lands.push(...w.fx.filter((e) => e.type === 'warpLand')) });
    expect(lands).toHaveLength(10);
    for (const e of lands) {
      expect([e.x0, e.y0]).toEqual([g.bx, g.by]);
      expect(d(e.x, e.y, g.bx, g.by)).toBeGreaterThan(MAP_GATE.ring);
    }
  });

  it('losing the entry shuts that end; dots on their way walk on', () => {
    const w = field();
    const g = w.gates[0];
    g.hold![0] = 0;
    g.ctl![0] = 1;
    const us = dots(w, 0, 30, 150, 600);
    applyCommand(w, move(0, us, 2100, 300));
    expect(us.filter((u) => w.via[w.uidToSlot.get(u)!] !== 0).length).toBeGreaterThan(0);
    g.hold![0] = 1;
    runTicks(w, 3);
    expect(us.every((u) => w.via[w.uidToSlot.get(u)!] === 0)).toBe(true);
  });

  it("each teammate's dots gather at a spot of their own past the exit, toward the ground it links to", () => {
    const w = field();
    const g = w.gates[0];
    g.hold![0] = 0;
    g.ctl![0] = 1;
    const a = dots(w, 0, 20, 470, 380), b = dots(w, 2, 20, 470, 420);
    // both ordered onto the ring: through, then gather
    applyCommand(w, move(0, a, 500, 400));
    applyCommand(w, move(2, b, 500, 400));
    runTicks(w, 10 * 30);
    expect([...a, ...b].every((u) => xOf(w, u) > 1900)).toBe(true);
    const [ax, ay] = mid(w, a), [bx, by] = mid(w, b);
    // apart from each other, each in a tight group
    expect(d(ax, ay, bx, by)).toBeGreaterThan(40);
    for (const [us, cx, cy] of [[a, ax, ay], [b, bx, by]] as const) for (const u of us) expect(d(...at(w, u), cx, cy)).toBeLessThan(45);
    // the first seat's spot lies toward the nest the exit faces (nest 2, to the right)
    expect(ax).toBeGreaterThan(2000);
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
