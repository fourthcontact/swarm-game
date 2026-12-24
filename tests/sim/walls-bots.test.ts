// Drawn walls (#534): bots ring a threatened nest with their Shields, and
// count enemy walls as defence, less so when they field Spears.
import { describe, expect, it } from 'vitest';
import { Bot } from '../../src/sim/ai/bot';
import { assess } from '../../src/sim/ai/bot/assess';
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
    for (let k = 0; k < 14; k++) spawnUnit(w, 0, Kind.Tank, 260 + (k % 7) * 16, 360 + Math.floor(k / 7) * 80, 260 + (k % 7) * 16, 360 + Math.floor(k / 7) * 80, 10);
    // a party of p1's coming at it
    for (let k = 0; k < 8; k++) spawnUnit(w, 1, Kind.Dot, 400 + k * 4, 400, 300, 400, 10);
    w.bots = [new Bot(0, { difficulty: 2, personality: 'turtler' }, 3)];
    runTicks(w, 120, { each: (ww) => !!ww.walls?.length });
    const L = w.walls?.[0];
    expect(L?.p).toBe(0);
    expect(L!.closed).toBe(true);
    expect(L!.posts.every((q) => (q.x - home.x) ** 2 + (q.y - home.y) ** 2 > home.r * home.r)).toBe(true);
  });

  it('a bot posts idle units behind its wall while enemies are at it, Spears first; none with nobody there', () => {
    const { w, home } = field();
    const sh: number[] = [];
    for (let k = 0; k < 14; k++) sh.push(spawnUnit(w, 0, Kind.Tank, 260 + (k % 7) * 16, 360 + Math.floor(k / 7) * 80, 260 + (k % 7) * 16, 360 + Math.floor(k / 7) * 80, 10));
    const pts: number[] = [];
    for (let k = 0; k <= 16; k++) pts.push(home.x + 62 * Math.cos((k / 16) * 2 * Math.PI), home.y + 62 * Math.sin((k / 16) * 2 * Math.PI));
    expect(applyCommand(w, { t: 'wall', p: 0, units: sh.map((i) => w.uid[i]), pts })).toBeNull();
    w.bots = [new Bot(0, { difficulty: 2, personality: 'turtler' }, 3)];
    // quiet: the wall goes up and nobody is posted
    const idle = [0, 1].map((k) => spawnUnit(w, 0, Kind.Dot, 290 + k * 6, 420, 290 + k * 6, 420, 6));
    runTicks(w, 8 * 30);
    expect(w.walls![0].up.every((u) => u === 1)).toBe(true);
    expect(w.guards?.length ?? 0).toBe(0);
    // a party of p1's at the wall: idle units inside go to guard posts, the Spears among them
    for (let k = 0; k < 8; k++) spawnUnit(w, 1, Kind.Dot, 400 + k * 4, 400, 400 + k * 4, 400, 10);
    const spears = [0, 1, 2, 3].map((k) => spawnUnit(w, 0, Kind.Lancer, 290 + k * 6, 400, 290 + k * 6, 400, 6));
    const dots = [0, 1, 2, 3].map((k) => spawnUnit(w, 0, Kind.Dot, 290 + k * 6, 410, 290 + k * 6, 410, 6));
    runTicks(w, 6 * 30, { each: (ww) => spears.every((s) => ww.wallGuard[s] === 1) });
    for (const s of spears) expect(w.wallGuard[s]).toBe(1);
    expect(w.guards!.length / 4).toBeGreaterThanOrEqual(4);
    void idle;
    void dots;
  });

  it('counts a wall its route must cross, though it is not beside the nest; not one it can walk round', () => {
    const { w, far } = field();
    // a short line across the straight road from p0's home to `far`: the route goes round it
    const s = [];
    for (let k = 0; k < 6; k++) s.push(spawnUnit(w, 1, Kind.Tank, 650, 325 + k * 30, 650, 325 + k * 30, 10));
    expect(applyCommand(w, { t: 'wall', p: 1, units: s.map((i) => w.uid[i]), pts: [650, 325, 650, 505] })).toBeNull();
    runTicks(w, 20 * 30);
    expect(wallDefence(w, 0)![far.id]).toBe(0);
    // the same line carried to both edges of the map: now there is no way round
    const t = [];
    for (let k = 0; k < 21; k++) t.push(spawnUnit(w, 1, Kind.Tank, 650, k < 11 ? 15 + k * 30 : 520 + (k - 11) * 30, 650, k < 11 ? 15 + k * 30 : 520 + (k - 11) * 30, 10));
    expect(applyCommand(w, { t: 'wall', p: 1, units: t.slice(0, 11).map((i) => w.uid[i]), pts: [650, 0, 650, 325] })).toBeNull();
    expect(applyCommand(w, { t: 'wall', p: 1, units: t.slice(11).map((i) => w.uid[i]), pts: [650, 505, 650, 800] })).toBeNull();
    runTicks(w, 20 * 30);
    expect(wallDefence(w, 0)![far.id]).toBeGreaterThan(10);
  });

  it('counts a rival wall as defence, less with Spears; aims at a closed ring\'s weakest segment', () => {
    const { w, far } = field();
    const s = [];
    for (let k = 0; k < 14; k++) s.push(spawnUnit(w, 1, Kind.Tank, 1000 + 70 * Math.cos(k), 400 + 70 * Math.sin(k), 1000 + 70 * Math.cos(k), 400 + 70 * Math.sin(k), 10));
    const pts: number[] = [];
    for (let k = 0; k <= 16; k++) pts.push(1000 + 70 * Math.cos((k / 16) * 2 * Math.PI), 400 + 70 * Math.sin((k / 16) * 2 * Math.PI));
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
    // a segment rock stands in for has no hit points, and is nothing to aim at
    L.rock[7] = 1;
    L.hp[7] = 0;
    L.up[7] = 0;
    expect(wallAim(w, 0, far)).toEqual(aim);
    // the Shields in the wall are not idle army to its owner's bot
    const idle = assess(new Bot(1, { difficulty: 2, personality: 'turtler' }, 3), w).idle;
    expect(w.wallHeld.length).toBeGreaterThan(0);
    for (const i of w.wallHeld) expect(idle).not.toContain(i);
    // with a gap, go for the nest
    L.hp[2] = 0;
    L.up[2] = 0;
    expect(wallAim(w, 0, far)).toBeNull();
  });

  it('a bot draws a line across the mouth of a threatened nest, rock to rock', () => {
    // two chambers joined by one tunnel 56 px wide (as tests/sim/chokes.test.ts)
    const w = arena(11, 1000, 600, {
      walls: [], fields: [], crystals: [],
      cave: { zone: null, carves: [{ x1: 200, y1: 300, x2: 200, y2: 300, r: 100 }, { x1: 290, y1: 300, x2: 710, y2: 300, r: 28 }, { x1: 800, y1: 300, x2: 800, y2: 300, r: 100 }] },
    });
    w.rules.walls = true;
    for (const f of w.factions) f.energy = 100;
    nest(w, 0, 200, 300, { spawnAcc: -1e9, level: 2 });
    nest(w, 1, 800, 300, { spawnAcc: -1e9 });
    // four Shields: far too few for a ring, enough for the mouth
    for (let k = 0; k < 4; k++) spawnUnit(w, 0, Kind.Tank, 170 + k * 14, 340, 170 + k * 14, 340, 10);
    for (let k = 0; k < 6; k++) spawnUnit(w, 1, Kind.Dot, 240 + k * 4, 300, 200, 300, 10);
    w.bots = [new Bot(0, { difficulty: 2, personality: 'turtler' }, 3)];
    runTicks(w, 200, { each: (ww) => !!ww.walls?.length });
    const L = w.walls?.[0];
    expect(L?.p).toBe(0);
    expect(L!.closed).toBe(false);
    expect(L!.posts[0].anchor).toBe(1);
    expect(L!.posts[L!.posts.length - 1].anchor).toBe(1);
    // it lies across the tunnel, near where the chamber opens into it
    for (const q of L!.posts) expect(q.x).toBeGreaterThan(260);
    for (const q of L!.posts) expect(q.x).toBeLessThan(360);
    runTicks(w, 12 * 30);
    // and seals it: every segment stands or is rock
    expect(w.walls![0].up.every((u, k) => u === 1 || w.walls![0].rock[k] === 1)).toBe(true);
  });
});
