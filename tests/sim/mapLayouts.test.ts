import { describe, expect, it } from 'vitest';
import { NEST_RADIUS } from '../../src/sim/constants';
import { CLASSIC_LAYOUTS, generateMap, teamSectors, type MapLayout, type MapParams, type MapSize, type MapSpec, type NestSpec } from '../../src/sim/mapgen';
import { createWorld, mapParamsOf, type MatchSetup } from '../../src/sim/setup';
import { Terrain } from '../../src/sim/terrain';

// Layouts that change the map's shape (#409): sides, strip, hubs and rim.
const NEW: readonly MapLayout[] = ['sides', 'strip', 'hubs', 'rim'];

const d = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
const capitals = (m: MapSpec): NestSpec[] => m.nests.filter((n) => n.player >= 0);
const capOf = (m: MapSpec, p: number) => capitals(m).find((n) => n.player === p)!;

function sound(m: MapSpec, players: number): void {
  for (const n of m.nests) {
    expect(n.x).toBeGreaterThan(NEST_RADIUS[n.type]);
    expect(n.x).toBeLessThan(m.width - NEST_RADIUS[n.type]);
    expect(n.y).toBeGreaterThan(NEST_RADIUS[n.type]);
    expect(n.y).toBeLessThan(m.height - NEST_RADIUS[n.type]);
    for (const o of m.nests) if (o !== n) expect(d(n, o)).toBeGreaterThan(60);
  }
  // One capital each.
  expect(capitals(m).map((n) => n.player).sort((a, b) => a - b)).toEqual(Array.from({ length: players }, (_, i) => i));
  expect(new Terrain(m.terrain, m.width, m.height).connected(m.nests.map((n) => [n.x, n.y]))).toBe(true);
}

describe('team sectors (#409)', () => {
  it('groups even teams in seat order, and refuses FFA, one team and uneven teams', () => {
    expect(teamSectors([0, 0, 1, 1], 4)).toEqual([[0, 1], [2, 3]]);
    expect(teamSectors([1, 0, 1, 0], 4)).toEqual([[0, 2], [1, 3]]);
    expect(teamSectors([0, 0, 1, 1, 2, 2], 6)).toEqual([[0, 1], [2, 3], [4, 5]]);
    expect(teamSectors([0, 1, 2, 3], 4)).toBeNull();
    expect(teamSectors([0, 0, 0], 3)).toBeNull();
    expect(teamSectors([0, 0, 0, 1, 1], 5)).toBeNull();
    expect(teamSectors(undefined, 4)).toBeNull();
  });
});

describe('layouts beyond the radial square (#409)', () => {
  it('every new layout is sound: nests apart, on the map, connected, one capital each, with forms, caves and teams', () => {
    const cases: [MapSize, number[] | undefined, MapParams['caves']][] = [
      ['medium', [0, 1], 'off'],
      ['medium', [0, 0, 1, 1], 'full'],
      ['large', [0, 0, 0, 1, 1, 1], 'off'],
      ['large', [0, 1, 2], 'belt'],
      ['large', [0, 0, 1, 1, 2, 2], 'off'],
      ['giant', [0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2], 'off'],
      ['large', [0, 0, 0, 1, 1], 'off'],
    ];
    for (const layout of NEW) {
      cases.forEach(([size, teams, caves], k) => {
        const players = teams!.length;
        const m = generateMap({ seed: 409 + k * 13 + layout.length, size, players, teams, layout, caves, terrain: 'standard' });
        expect(m.layout).toBe(layout);
        sound(m, players);
      });
    }
  });

  it('sides: each team starts together, every start nearer a teammate than any rival', () => {
    for (let s = 0; s < 8; s++) {
      for (const teams of [[0, 0, 1, 1], [0, 0, 0, 1, 1, 1], [0, 0, 1, 1, 2, 2]]) {
        const m = generateMap({ seed: 30 + s, size: 'large', players: teams.length, teams, layout: 'sides', terrain: 'standard' });
        for (let p = 0; p < teams.length; p++) {
          const near = (pred: (q: number) => boolean) => Math.min(...teams.map((_, q) => (q !== p && pred(q) ? d(capOf(m, p), capOf(m, q)) : Infinity)));
          expect(near((q) => teams[q] === teams[p])).toBeLessThan(near((q) => teams[q] !== teams[p]));
        }
      }
    }
  });

  it('sides: teams are each other\'s turned copies, so their starts reach the same nests', () => {
    for (let s = 0; s < 8; s++) {
      const teams = [0, 0, 0, 1, 1, 1];
      const m = generateMap({ seed: 60 + s, size: 'large', players: 6, teams, layout: 'sides', terrain: 'none' });
      const neutral = m.nests.filter((n) => n.player < 0);
      const reach = (p: number) => neutral.map((n) => d(n, capOf(m, p))).sort((a, b) => a - b).slice(0, 3).reduce((a, b) => a + b, 0);
      // Seat j of team 0 against seat j of team 1, as the rotation pairs them.
      for (let j = 0; j < 3; j++) expect(Math.max(reach(j), reach(3 + j)) / Math.min(reach(j), reach(3 + j))).toBeLessThan(1.2);
    }
  });

  it('strip: a long map with one team at each end; with three sides it keeps a usual shape', () => {
    for (let s = 0; s < 6; s++) {
      const m = generateMap({ seed: 80 + s, size: 'giant', players: 6, teams: [0, 0, 0, 1, 1, 1], layout: 'strip', terrain: 'standard' });
      expect(m.aspect!).toBeGreaterThan(2.3);
      for (let p = 0; p < 6; p++) expect(capOf(m, p).x < m.width / 2).toBe(p < 3);
      const three = generateMap({ seed: 80 + s, size: 'large', players: 6, teams: [0, 0, 1, 1, 2, 2], layout: 'strip', terrain: 'standard' });
      expect(three.aspect!).toBeLessThan(1.7);
    }
  });

  it('hubs: a walled open map gets rock between its pockets', () => {
    for (let s = 0; s < 6; s++) {
      const m = generateMap({ seed: 100 + s, size: 'large', players: 4, layout: 'hubs', form: 'classic', terrain: 'standard' });
      expect(m.fill).toBe('noise');
      expect(m.terrain.cave).toBeTruthy();
    }
  });

  it('rim: the middle is empty, the nests crowd the edge', () => {
    for (let s = 0; s < 6; s++) {
      const m = generateMap({ seed: 120 + s, size: 'large', players: 4, layout: 'rim', terrain: 'none' });
      const mid = { x: m.width / 2, y: m.height / 2 };
      // Only the natural expansions, just inside each start, come near it.
      for (const n of m.nests) expect(d(n, mid)).toBeGreaterThan(0.15 * Math.min(m.width, m.height));
      const out = (o: MapSpec) => o.nests.filter((n) => n.player < 0).reduce((t, n) => t + d(n, { x: o.width / 2, y: o.height / 2 }) / Math.min(o.width, o.height), 0) / o.nests.length;
      expect(out(m)).toBeGreaterThan(out(generateMap({ seed: 120 + s, size: 'large', players: 4, layout: 'classic', terrain: 'none' })));
    }
  });

  it('the seed picks new layouts only on Large and Giant, sides only with even teams, strip only with two sides', () => {
    const big = new Set<string>(), ffa = new Set<string>(), small = new Set<string>(), finale = new Set<string>();
    for (let s = 0; s < 80; s++) {
      big.add(generateMap({ seed: s, size: 'large', players: 4, teams: [0, 0, 1, 1] }).layout!);
      ffa.add(generateMap({ seed: s, size: 'large', players: 3, teams: [0, 1, 2] }).layout!);
      small.add(generateMap({ seed: s, size: 'medium', players: 4, teams: [0, 0, 1, 1] }).layout!);
      finale.add(generateMap({ seed: s, size: 'large', players: 4, teams: [0, 0, 1, 1], classicOnly: true }).layout!);
    }
    for (const l of NEW) expect(big.has(l)).toBe(true);
    expect(ffa.has('sides') || ffa.has('strip')).toBe(false);
    expect([...small].every((l) => CLASSIC_LAYOUTS.includes(l as MapLayout))).toBe(true);
    expect([...finale].every((l) => CLASSIC_LAYOUTS.includes(l as MapLayout))).toBe(true);
  });

  it('a match reads its teams: a skirmish with teams in any seat order starts each team together', () => {
    const setup: MatchSetup = {
      seed: 7,
      size: 'large',
      layout: 'sides',
      terrain: 'standard',
      players: [0, 1, 0, 1].map((team, i) => ({ faction: i, team, human: i === 0 })),
    };
    expect(mapParamsOf(setup).teams).toEqual([0, 1, 0, 1]);
    const w = createWorld(setup);
    const cap = (f: number) => w.nests.find((n) => n.capital && n.owner === f)!;
    expect(d(cap(0), cap(2))).toBeLessThan(Math.min(d(cap(0), cap(1)), d(cap(0), cap(3))));
  });
});
