// Drawn walls (#534): bots ring a threatened nest with their Shields, and
// count enemy walls as defence, less so when they field Spears.
import { describe, expect, it } from 'vitest';
import { Bot } from '../../src/sim/ai/bot';
import { wallAim, wallDefence } from '../../src/sim/ai/bot/walls';
import { Kind } from '../../src/sim/constants';
import { applyCommand } from '../../src/sim/commands';
import '../../src/sim/playtestLoad';
import { spawnUnit } from '../../src/sim/world';
import { arena, nest, runTicks } from '../helpers';

function field() {
  const w = arena(9, 1200, 800);
  w.rules.walls = true;
  for (const f of w.factions) f.energy = 100;
  const home = nest(w, 0, 300, 400, { spawnAcc: -1e9, level: 2 });
  const far = nest(w, 1, 1000, 400, { spawnAcc: -1e9 });
  return { w, home, far };
}

describe('bots and drawn walls', () => {
  it('a bot rings a threatened nest with idle Shields', () => {
    const { w, home } = field();
    for (let k = 0; k < 10; k++) spawnUnit(w, 0, Kind.Tank, 260 + (k % 5) * 16, 360 + Math.floor(k / 5) * 80, 260 + (k % 5) * 16, 360 + Math.floor(k / 5) * 80, 10);
    // a party of p1's coming at it
    for (let k = 0; k < 8; k++) spawnUnit(w, 1, Kind.Dot, 400 + k * 4, 400, 300, 400, 10);
    w.bots = [new Bot(0, { difficulty: 2, personality: 'turtler' }, 3)];
    runTicks(w, 120, { each: (ww) => !!ww.walls?.length });
    const L = w.walls?.[0];
    expect(L?.p).toBe(0);
    expect(L!.closed).toBe(true);
    expect(L!.posts.every((q) => (q.x - home.x) ** 2 + (q.y - home.y) ** 2 > home.r * home.r)).toBe(true);
  });

  it('counts a wall that stands in the way of a target, though it is not beside the nest', () => {
    const { w, far } = field();
    const other = nest(w, 1, 1000, 700, { spawnAcc: -1e9 });
    // p1 holds a line across the straight road from p0's home to `far`, well away from both nests
    const s = [];
    for (let k = 0; k < 6; k++) s.push(spawnUnit(w, 1, Kind.Tank, 650, 325 + k * 30, 650, 325 + k * 30, 10));
    expect(applyCommand(w, { t: 'wall', p: 1, units: s.map((i) => w.uid[i]), pts: [650, 325, 650, 505] })).toBeNull();
    runTicks(w, 20 * 30);
    const d = wallDefence(w, 0)!;
    expect(d[far.id]).toBeGreaterThan(10);
    // the road to the other nest runs clear of it
    expect(d[other.id]).toBe(0);
  });

  it('counts a rival wall as defence, less with Spears; aims at a closed ring\'s weakest segment', () => {
    const { w, far } = field();
    const s = [];
    for (let k = 0; k < 10; k++) s.push(spawnUnit(w, 1, Kind.Tank, 1000 + 60 * Math.cos(k), 400 + 60 * Math.sin(k), 1000 + 60 * Math.cos(k), 400 + 60 * Math.sin(k), 10));
    const pts: number[] = [];
    for (let k = 0; k <= 16; k++) pts.push(1000 + 60 * Math.cos((k / 16) * 2 * Math.PI), 400 + 60 * Math.sin((k / 16) * 2 * Math.PI));
    expect(applyCommand(w, { t: 'wall', p: 1, units: s.map((i) => w.uid[i]), pts })).toBeNull();
    runTicks(w, 20 * 30);
    for (let k = 0; k < 5; k++) spawnUnit(w, 0, Kind.Dot, 100, 100 + k * 10, 100, 100 + k * 10, 10);
    const plain = wallDefence(w, 0)![far.id];
    expect(plain).toBeGreaterThan(10);
    for (let k = 0; k < 20; k++) spawnUnit(w, 0, Kind.Lancer, 120, 100 + k * 10, 120, 100 + k * 10, 10);
    expect(wallDefence(w, 0)![far.id]).toBeLessThan(plain * 0.6);
    const L = w.walls![0];
    L.hp[2] = 50;
    const aim = wallAim(w, 0, far)!;
    const a = L.posts[2], b = L.posts[3];
    expect(Math.hypot(aim[0] - (a.x + b.x) / 2, aim[1] - (a.y + b.y) / 2)).toBeCloseTo(24, 0);
    // with a gap, go for the nest
    L.hp[2] = 0;
    L.up[2] = 0;
    expect(wallAim(w, 0, far)).toBeNull();
  });
});
