// Routing with drawn walls in it (#534): a unit goes round a hostile wall when
// that is the shorter way, and through it, breaking it, when it is not.
import { describe, expect, it } from 'vitest';
import { applyCommand } from '../../src/sim/commands';
import { Kind, WALLS } from '../../src/sim/constants';
import '../../src/sim/playtestLoad';
import { firstWall } from '../../src/sim/wallRoute';
import { removeUnit, spawnUnit, type World } from '../../src/sim/world';
import { arena, nest, runTicks } from '../helpers';

/** p1 holds a wall along x=500 from y0 to y1, built up; p0 has a nest far off. */
function field(y0: number, y1: number): World {
  const w = arena(5, 1000, 600);
  w.rules.walls = true;
  for (const f of w.factions) f.energy = 100;
  nest(w, 0, 60, 560, { spawnAcc: -1e9 });
  nest(w, 1, 940, 40, { spawnAcc: -1e9 });
  const n = Math.ceil((y1 - y0) / WALLS.space);
  const s = [];
  for (let k = 0; k < n; k++) s.push(spawnUnit(w, 1, Kind.Tank, 520, y0 + 15 + k * 30, 520, y0 + 15 + k * 30, 10));
  expect(applyCommand(w, { t: 'wall', p: 1, units: s.map((i) => w.uid[i]), pts: [500, y0, 500, y1] })).toBeNull();
  runTicks(w, 15 * 30);
  expect(w.walls![0].up.every((u) => u === 1)).toBe(true);
  return w;
}

describe('routing round drawn walls', () => {
  it('walks round a short wall without touching it', () => {
    const w = field(225, 375);
    const hp = w.walls![0].hp.slice();
    const s = spawnUnit(w, 0, Kind.Dot, 300, 300, 700, 300, 4);
    let struck = 0, stopped = 0;
    runTicks(w, 20 * 30, { each: (ww) => void ((struck += ww.wallShots.length), (stopped += ww.wallHit[s])) });
    expect(w.x[s]).toBeGreaterThan(680);
    expect(struck).toBe(0);
    expect(stopped).toBe(0);
    expect(w.walls![0].hp).toEqual(hp.map(() => WALLS.hp));
    // the wall's owner walks straight through
    removeUnit(w, s);
    const own = spawnUnit(w, 1, Kind.Dot, 700, 285, 300, 285, 4);
    runTicks(w, 12 * 30);
    expect(w.x[own]).toBeLessThan(320);
    expect(firstWall(w, 0, 300, 300, 700, 300)).toBe(-1);
  });

  it('breaks through a wall that seals the way', () => {
    const w = field(0, 600);
    expect(firstWall(w, 0, 300, 300, 700, 300)).toBe(0);
    const s = [0, 1, 2, 3, 4, 5].map((k) => spawnUnit(w, 0, Kind.Lancer, 300, 280 + k * 8, 700, 300, 4));
    let struck = 0;
    runTicks(w, 12 * 30, { each: (ww) => void (struck += ww.wallShots.length) });
    expect(struck).toBeGreaterThan(0);
    for (const i of s) expect(w.x[i]).toBeLessThan(500);
    expect(Math.min(...w.walls![0].hp)).toBeLessThan(WALLS.hp - 50);
  });

  it('takes the long way round only while it is shorter than breaking through', () => {
    // open only at the bottom: from the top, round is about 2 x 450 px against WALLS.route
    const w = field(0, 540);
    expect(firstWall(w, 0, 300, 60, 700, 60)).toBe(0);
    expect(firstWall(w, 0, 300, 500, 700, 500)).toBe(-1);
  });

  it('a crowd goes through a one-segment gap and nobody sticks at its corners', () => {
    const w = field(0, 600);
    const L = w.walls![0];
    // open segment 10 (y 300 to 330): broken, its Shield dead, nobody to refill it
    L.hp[10] = 0;
    runTicks(w, 2);
    expect(L.up[10]).toBe(0);
    const us = [];
    for (let k = 0; k < 120; k++) us.push(spawnUnit(w, 0, Kind.Dot, 250 + (k % 10) * 9, 200 + Math.floor(k / 10) * 9, 750, 315, 30));
    runTicks(w, 25 * 30, { each: (ww) => void (ww.factions[1].energy = 0) });
    expect(us.filter((i) => w.alive[i] && w.x[i] < 505).length).toBe(0);
    expect(L.up.filter((u) => u === 1).length).toBe(19);
  });

  it('a unit ordered beside thin rock arrives, with an enemy wall elsewhere on the map', () => {
    // a rock wall one tile thick, through the middle tile of the order point's route block
    const w = arena(5, 1000, 600, { walls: [{ x1: 488, y1: 100, x2: 488, y2: 500, r: 8 }], fields: [], crystals: [] });
    w.rules.walls = true;
    for (const f of w.factions) f.energy = 100;
    nest(w, 0, 60, 560, { spawnAcc: -1e9 });
    nest(w, 1, 940, 40, { spawnAcc: -1e9 });
    const h = [0, 1, 2].map((k) => spawnUnit(w, 1, Kind.Tank, 850 + k * 20, 60, 850 + k * 20, 60, 10));
    expect(applyCommand(w, { t: 'wall', p: 1, units: h.map((i) => w.uid[i]), pts: [840, 80, 900, 80] })).toBeNull();
    runTicks(w, 60);
    expect(w.wallSegs.length).toBeGreaterThan(0);
    const u = spawnUnit(w, 0, Kind.Dot, 700, 300, 700, 300, 4);
    applyCommand(w, { t: 'move', p: 0, units: [w.uid[u]], x: 508, y: 300, nest: -1 });
    runTicks(w, 10 * 30);
    // it was routed to the far side of the rock and stuck at the rock's end
    expect(Math.hypot(w.x[u] - 508, w.y[u] - 300)).toBeLessThan(16);
  });
});
