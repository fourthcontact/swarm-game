// Drawn walls (#534): a wall held by Shields, built with energy, joined to
// rock and other walls, broken by Spears, and shelter for a nest in a ring.
import { afterEach, describe, expect, it } from 'vitest';
import { ATTUNE, Kind, NestType, NEUTRAL, RETYPE, WALLS } from '../../src/sim/constants';
import { applyCommand } from '../../src/sim/commands';
import '../../src/sim/playtestLoad';
import { fullHash, restoreWorld, snapshotWorld } from '../../src/sim/snapshot';
import { createWorld } from '../../src/sim/setup';
import { ruleset } from '../../src/sim/rules';
import { planWall, shelterMult, standAt } from '../../src/sim/walls';
import { removeUnit, spawnUnit, type World } from '../../src/sim/world';
import { arena, botMatch, nest, runTicks } from '../helpers';

const saved = JSON.parse(JSON.stringify(WALLS));
afterEach(() => Object.assign(WALLS, JSON.parse(JSON.stringify(saved))));

function walledArena(): World {
  const w = arena(5, 1000, 600);
  w.rules.walls = true;
  for (const f of w.factions) f.energy = 100;
  // a nest of p0's far away, so the match goes on
  nest(w, 0, 60, 560, { spawnAcc: -1e9 });
  nest(w, 1, 940, 40, { spawnAcc: -1e9 });
  return w;
}

/** Shields of p1 holding a wall at x=500 from y=225 to 375, one in each of its five segments, built up. */
function walled(n = 5): { w: World; holders: number[] } {
  const w = walledArena();
  const holders: number[] = [];
  for (let k = 0; k < n; k++) holders.push(spawnUnit(w, 1, Kind.Tank, 540, 250 + k * 25, 540, 250 + k * 25, 10));
  expect(applyCommand(w, { t: 'wall', p: 1, units: holders.map((s) => w.uid[s]), pts: [500, 225, 500, 375] })).toBeNull();
  runTicks(w, 15 * 30);
  return { w, holders };
}

describe('drawn walls', () => {
  it('is locked with the rule off and leaves no state', () => {
    const w = arena(5, 1000, 600);
    const s = [0, 1, 2].map((k) => spawnUnit(w, 1, Kind.Tank, 500, 300 + k * 10, 500, 300 + k * 10, 10));
    expect(applyCommand(w, { t: 'wall', p: 1, units: s.map((i) => w.uid[i]), pts: [500, 240, 500, 360] })).toBe('locked');
    expect(w.walls).toBeUndefined();
  });

  it('a Shield stands in the middle of each segment and builds it with energy', () => {
    const { w, holders } = walled();
    const L = w.walls![0];
    expect(L.posts.length).toBe(6);
    expect(L.uid.slice().sort()).toEqual(holders.map((s) => w.uid[s]).sort());
    for (const s of holders) expect(Math.abs(w.x[s] - 500)).toBeLessThan(10);
    for (const hp of L.hp) expect(hp).toBe(WALLS.hp);
    expect(L.up.every((u) => u === 1)).toBe(true);
    // five segments built up from their free start, against the energy gained meanwhile
    expect(w.factions[1].energy).toBeLessThan(100 - 5 * WALLS.hp * (1 - WALLS.raise) * WALLS.energy + 15 * 0.9 * 1.5);
  });

  it('takes only the Shields the stroke needs, nearest first; the rest keep their orders', () => {
    const w = walledArena();
    const near = [0, 1, 2].map((k) => spawnUnit(w, 1, Kind.Tank, 520, 280 + k * 20, 520, 280 + k * 20, 10));
    const far = spawnUnit(w, 1, Kind.Tank, 900, 300, 950, 300, 10);
    const dot = spawnUnit(w, 1, Kind.Dot, 520, 300, 700, 500, 10);
    expect(applyCommand(w, { t: 'wall', p: 1, units: [...near, far, dot].map((s) => w.uid[s]), pts: [500, 255, 500, 345] })).toBeNull();
    expect(w.walls![0].uid.slice().sort()).toEqual(near.map((s) => w.uid[s]).sort());
    expect([w.ox[far], w.ox[dot]]).toEqual([950, 700]);
  });

  it('stops an enemy; an ally walks through', () => {
    const { w } = walled();
    const pal = spawnUnit(w, 1, Kind.Swift, 580, 300, 420, 300, 4);
    runTicks(w, 45);
    expect(w.x[pal]).toBeLessThan(500);
    // a Raider far from the wall's ends breaks at it instead of crossing
    const foe = spawnUnit(w, 0, Kind.Swift, 470, 300, 600, 300, 4);
    let crossed = false;
    runTicks(w, 60, { each: (ww) => void (ww.alive[foe] && ww.x[foe] > 500 && (crossed = true)) });
    expect(crossed).toBe(false);
  });

  it('a segment whose Shield leaves falls at once, so Shields sent to a new wall leave no old one standing', () => {
    const { w, holders } = walled();
    const L = w.walls![0];
    const k = L.uid.indexOf(w.uid[holders[2]]);
    applyCommand(w, { t: 'move', p: 1, units: [w.uid[holders[2]]], x: 900, y: 300, nest: -1 });
    runTicks(w, 2);
    expect(L.uid[k]).toBe(0);
    expect(L.up[k]).toBe(0);
    expect(L.up.filter((u) => u === 1).length).toBe(4);
    // the rest go to hold a new wall: the old one is gone, not blocking for a while longer
    const rest = holders.filter((s) => s !== holders[2]);
    expect(applyCommand(w, { t: 'wall', p: 1, units: rest.map((s) => w.uid[s]), pts: [700, 240, 700, 360] })).toBeNull();
    runTicks(w, 2);
    expect(w.walls!.length).toBe(1);
    expect(w.walls![0].posts[0].x).toBe(700);
    expect(w.wallSegs.length).toBe(0);
  });

  it('Spears break a segment faster than Swarmers do', () => {
    const time = (kind: number): number => {
      const { w, holders } = walled();
      // no walking round: this is about breaking through
      WALLS.detour = 0;
      WALLS.route = 1;
      void holders;
      // a worn wall, so four attackers can bring it down in the time
      w.walls![0].hp.fill(100);
      w.factions[1].energy = 0;
      for (let k = 0; k < 4; k++) spawnUnit(w, 0, kind, 470, 292 + k * 5, 620, 292 + k * 5, 10);
      let t = 0;
      runTicks(w, 900, { each: (ww) => (t++, ww.walls![0].up[2] !== 1) });
      Object.assign(WALLS, { detour: saved.detour, route: saved.route });
      return t;
    };
    expect(time(Kind.Lancer)).toBeLessThan(time(Kind.Dot) / 2);
  });

  it('units fire on a wall in the way of their target: Spears from range, and before the units behind it', () => {
    const { w } = walled();
    w.factions[1].energy = 0;
    const L = w.walls![0];
    // a defender just behind the wall, in a Spear's range from the other side
    const behind = spawnUnit(w, 1, Kind.Dot, 520, 300, 520, 300, 4);
    const spears = [0, 1, 2].map((k) => spawnUnit(w, 0, Kind.Lancer, 470, 292 + k * 8, 470, 292 + k * 8, 4));
    const before = Math.min(...L.hp);
    runTicks(w, 30, { each: (ww) => void (ww.factions[1].energy = 0) });
    // they never walked into the wall, yet it took their fire, and the defender behind it took none
    for (const s of spears) expect(w.x[s]).toBeLessThan(480);
    expect(Math.min(...L.hp)).toBeLessThan(before - 5);
    expect(w.hp[behind]).toBe(10);
    expect(w.wallShots.length).toBeGreaterThan(0);
  });

  it('a segment is not built up while under fire, only WALLS.calm after the last strike', () => {
    const { w } = walled();
    // no walking round (a route through costs nothing): the Spear is to break through
    WALLS.route = 1;
    const L = w.walls![0];
    L.hp.fill(300);
    const spear = spawnUnit(w, 0, Kind.Lancer, 470, 300, 700, 300, 4);
    const k = 2;
    runTicks(w, 3 * 30, { each: (ww) => void (ww.factions[1].energy = 100) });
    // struck the whole time: it only went down, with a Shield in it and energy to spare
    expect(L.hp[k]).toBeLessThan(300);
    const low = L.hp[k];
    removeUnit(w, spear);
    runTicks(w, Math.round(WALLS.calm * 30) - 5, { each: (ww) => void (ww.factions[1].energy = 100) });
    expect(L.hp[k]).toBe(low);
    runTicks(w, 60, { each: (ww) => void (ww.factions[1].energy = 100) });
    expect(L.hp[k]).toBeGreaterThan(low);
    WALLS.route = saved.route;
    // a segment nobody struck was built all along
    expect(L.hp[0]).toBeGreaterThan(500);
  });

  it("a player with no nest left loses its walls at once, and its Shields go free", () => {
    const { w } = walled();
    const L = w.walls![0];
    const shields = L.uid.map((u) => w.uidToSlot.get(u)!);
    expect(L.up.every((u) => u === 1)).toBe(true);
    for (const n of w.nests) if (n.owner === 1) n.owner = 0;
    runTicks(w, 2);
    expect(w.walls!.length).toBe(0);
    expect(w.wallSegs.length).toBe(0);
    for (const s of shields) {
      expect(w.alive[s]).toBe(1);
      expect(w.wallHold[s]).toBe(0);
    }
  });

  it('a unit only passing leaves a wall alone, though it sees a target behind it', () => {
    const { w } = walled();
    const L = w.walls![0];
    spawnUnit(w, 1, Kind.Dot, 520, 300, 520, 300, 4);
    // on its way down the near side of the wall, to a point the wall is not in the way of
    const s = spawnUnit(w, 0, Kind.Lancer, 470, 240, 470, 560, 4);
    let struck = 0;
    runTicks(w, 8 * 30, { each: (ww) => void (struck += ww.wallShots.length) });
    expect(struck).toBe(0);
    expect(Math.min(...L.hp)).toBe(WALLS.hp);
    expect(w.y[s]).toBeGreaterThan(450);
  });

  it('a tiny loop drawn on a nest is pushed out to a ring that keeps clear of it', () => {
    const w = walledArena();
    const n = nest(w, 1, 500, 300, { spawnAcc: -1e9 });
    const pts: number[] = [];
    for (let k = 0; k <= 12; k++) pts.push(n.x + 10 * Math.cos((k / 12) * 2 * Math.PI), n.y + 10 * Math.sin((k / 12) * 2 * Math.PI));
    // four Shields would have closed the tiny loop; the real ring is longer than they can hold
    const few = planWall(w, 1, pts, 4)!;
    expect(few.closed).toBe(false);
    const plan = planWall(w, 1, pts, 30)!;
    expect(plan.closed).toBe(true);
    expect(plan.need).toBeGreaterThanOrEqual(11);
    for (const q of plan.posts) expect(Math.hypot(q.x - n.x, q.y - n.y)).toBeGreaterThan(n.r + WALLS.clear - 1);
    // and a straight stroke across the nest bends round it
    const line = planWall(w, 1, [400, 300, 450, 300, 500, 300, 550, 300, 600, 300], 30)!;
    for (const q of line.posts) expect(Math.hypot(q.x - n.x, q.y - n.y)).toBeGreaterThan(n.r + WALLS.clear - 1);
  });

  it('has no spikes: a unit striking a wall takes nothing back', () => {
    const { w } = walled();
    WALLS.detour = 0;
    WALLS.route = 1;
    const sw = spawnUnit(w, 0, Kind.Dot, 470, 300, 620, 300, 4);
    const before = Math.min(...w.walls![0].hp);
    runTicks(w, 3 * 30);
    expect(Math.min(...w.walls![0].hp)).toBeLessThan(before);
    expect(w.hp[sw]).toBe(10);
  });

  it("keeps well clear of an enemy's nest, so it can't be jailed with a small ring", () => {
    const w = walledArena();
    const foe = nest(w, 0, 500, 300, { spawnAcc: -1e9 });
    const pts: number[] = [];
    for (let k = 0; k <= 16; k++) pts.push(foe.x + 60 * Math.cos((k / 16) * 2 * Math.PI), foe.y + 60 * Math.sin((k / 16) * 2 * Math.PI));
    // 20 Shields ringed it at 60 px; now the ring they are asked for is too wide for them
    expect(planWall(w, 1, pts, 20)!.closed).toBe(false);
    const plan = planWall(w, 1, pts, 40)!;
    expect(plan.need).toBeGreaterThanOrEqual(28);
    for (const q of plan.posts) expect(Math.hypot(q.x - foe.x, q.y - foe.y)).toBeGreaterThan(foe.r + WALLS.clearFoe - 1);
    // an unowned nest keeps only the short distance
    foe.owner = NEUTRAL;
    expect(planWall(w, 1, pts, 20)!.closed).toBe(true);
  });

  it('powers hit walls: a Nova and a Barrage wear down the segments in their radius, and may break them', () => {
    const { w } = walled();
    const L = w.walls![0];
    for (const f of w.factions) f.energy = 300;
    const dots = [0, 1, 2, 3, 4, 5].map((k) => spawnUnit(w, 0, Kind.Dot, 480, 290 + k * 4, 480, 290 + k * 4, 4));
    expect(applyCommand(w, { t: 'nova', p: 0, units: dots.map((s) => w.uid[s]) })).toBeNull();
    const worn = Math.min(...L.hp);
    expect(worn).toBeLessThanOrEqual(WALLS.hp - 110);
    // a Barrage: the wall's Shields are not hurt and take none of its budget, the segments do
    nest(w, 0, 420, 300, { type: NestType.Spire, spawnAcc: -1e9 });
    const pal = spawnUnit(w, 1, Kind.Dot, 508, 300, 508, 300, 4);
    expect(applyCommand(w, { t: 'barrage', p: 0, x: 500, y: 300 })).toBeNull();
    runTicks(w, 5 * 30, { each: (ww) => void (ww.factions[1].energy = 0) });
    expect(Math.min(...L.hp)).toBeLessThan(worn - 100);
    expect(w.alive[pal]).toBe(0);
    // and a worn segment breaks under one
    L.hp.fill(50);
    L.up.fill(1);
    w.factions[0].energy = 300;
    expect(applyCommand(w, { t: 'barrage', p: 0, x: 500, y: 300 })).toBeNull();
    runTicks(w, 5 * 30, { each: (ww) => void (ww.factions[1].energy = 0) });
    expect(L.up.some((u) => u === 0)).toBe(true);
  });

  it('guards take posts behind the wall, on the side of their nest, hold there and reach 80 px whatever their kind', () => {
    const { w } = walled();
    // p1's nest is to the east (940, 40): behind the wall at x=500 is x > 500
    const spears = [0, 1, 2, 3].map((k) => spawnUnit(w, 1, Kind.Lancer, 430, 280 + k * 10, 430, 280 + k * 10, 4));
    const dots = [0, 1].map((k) => spawnUnit(w, 1, Kind.Dot, 430, 330 + k * 10, 430, 330 + k * 10, 4));
    const all = [...spears, ...dots];
    expect(applyCommand(w, { t: 'guard', p: 1, units: all.map((s) => w.uid[s]), x: 500, y: 300 })).toBeNull();
    runTicks(w, 6 * 30);
    for (const s of all) {
      expect(w.x[s]).toBeGreaterThan(500);
      expect(w.x[s]).toBeLessThan(500 + WALLS.guard.back + 14);
      expect(w.y[s]).toBeGreaterThan(220);
      expect(w.y[s]).toBeLessThan(380);
      expect(w.wallGuard[s]).toBe(1);
    }
    // Spears take the front row, the rest line up behind them
    expect(Math.max(...spears.map((s) => w.x[s]))).toBeLessThan(Math.min(...dots.map((s) => w.x[s])) + 6);
    // an enemy past any of their own ranges but inside a guard's reach: Swarmers shoot it too, and none leaves its post
    for (const sp of spears) removeUnit(w, sp);
    const far = 500 + WALLS.guard.back - 70;
    const foe = spawnUnit(w, 0, Kind.Tank, far, 300, far, 300, 4);
    runTicks(w, 3 * 30);
    expect(w.alive[foe] ? w.hp[foe] : 0).toBeLessThan(34);
    for (const s of dots) expect(w.x[s]).toBeGreaterThan(500);
    // a move takes them off guard
    applyCommand(w, { t: 'move', p: 1, units: [w.uid[dots[0]]], x: 800, y: 300, nest: -1 });
    runTicks(w, 2);
    expect(w.wallGuard[dots[0]]).toBe(0);
    expect(w.guards!.length).toBe(1 * 5);
  });

  it('only the first two rows behind a wall are guards; more units line up behind them, unposted', () => {
    const { w } = walled();
    // the wall is 150 px long: 16 to a row
    const dots: number[] = [];
    for (let k = 0; k < 44; k++) dots.push(spawnUnit(w, 1, Kind.Dot, 560 + (k % 6) * 7, 270 + Math.floor(k / 6) * 7, 560, 300, 4));
    expect(applyCommand(w, { t: 'guard', p: 1, units: dots.map((s) => w.uid[s]), x: 500, y: 300 })).toBeNull();
    expect(w.guards!.length / 5).toBe(32);
    runTicks(w, 8 * 30);
    const row = (v: number) => dots.filter((s) => w.wallGuard[s] === v).length;
    expect(row(1)).toBeGreaterThanOrEqual(14);
    expect(row(2)).toBeGreaterThanOrEqual(12);
    expect(row(1) + row(2)).toBeLessThanOrEqual(32);
    // the other 12 went behind the wall too, as a third row, but hold no post
    const rest = dots.filter((s) => !w.guards!.includes(w.uid[s]));
    expect(rest.length).toBe(12);
    for (const s of rest) {
      expect(w.wallGuard[s]).toBe(0);
      expect(w.x[s]).toBeGreaterThan(500 + WALLS.guard.back + WALLS.guard.row);
      expect(w.x[s]).toBeLessThan(560);
    }
  });

  it('guards need a wall of their own, and go free when it is gone', () => {
    const w = walledArena();
    const d = spawnUnit(w, 1, Kind.Dot, 430, 300, 430, 300, 4);
    expect(applyCommand(w, { t: 'guard', p: 1, units: [w.uid[d]], x: 500, y: 300 })).toBe('target');
    const { w: w2, holders } = walled();
    const g = spawnUnit(w2, 1, Kind.Dot, 530, 300, 530, 300, 4);
    expect(applyCommand(w2, { t: 'guard', p: 1, units: [w2.uid[g]], x: 500, y: 300 })).toBeNull();
    runTicks(w2, 3 * 30);
    expect(w2.wallGuard[g]).toBe(1);
    applyCommand(w2, { t: 'move', p: 1, units: holders.map((s) => w2.uid[s]), x: 900, y: 300, nest: -1 });
    runTicks(w2, 3);
    expect(w2.wallGuard[g]).toBe(0);
    expect(w2.guards!.length).toBe(0);
  });

  it('Blink stops short of an enemy wall', () => {
    const { w } = walled();
    w.factions[0].energy = 200;
    const s = spawnUnit(w, 0, Kind.Swift, 450, 300, 450, 300, 4);
    nest(w, 0, 100, 500, { type: NestType.Swift, spawnAcc: -1e9 });
    expect(applyCommand(w, { t: 'blink', p: 0, units: [w.uid[s]], x: 560, y: 300 })).toBeNull();
    // with a buffer: it lands WALLS.blinkBack short of the wall, not against it
    expect(w.x[s]).toBeLessThanOrEqual(500 - WALLS.blinkBack);
  });

  it('a box drag that catches holders leaves them on the wall; holders alone are lifted', () => {
    const { w, holders } = walled();
    const other = spawnUnit(w, 1, Kind.Dot, 560, 300, 560, 300, 4);
    applyCommand(w, { t: 'move', p: 1, units: [...holders, other].map((s) => w.uid[s]), x: 900, y: 300, nest: -1 });
    runTicks(w, 60);
    for (const s of holders) expect(Math.abs(w.x[s] - 500)).toBeLessThan(10);
    expect(w.x[other]).toBeGreaterThan(600);
    applyCommand(w, { t: 'move', p: 1, units: holders.map((s) => w.uid[s]), x: 900, y: 300, nest: -1 });
    runTicks(w, 5);
    expect(w.walls!.length).toBe(0);
  });

  it('a wall drawn from a box that caught an old wall\'s holders uses only the fresh Shields', () => {
    const { w, holders } = walled();
    const fresh = [0, 1, 2].map((k) => spawnUnit(w, 1, Kind.Tank, 620, 280 + k * 20, 620, 280 + k * 20, 10));
    w.factions[1].energy = 100;
    const units = [...holders, ...fresh].map((s) => w.uid[s]);
    expect(applyCommand(w, { t: 'wall', p: 1, units, pts: [503, 300, 640, 300] })).toBeNull();
    runTicks(w, 30);
    const [old, joined] = w.walls!;
    expect(old.uid.slice().sort()).toEqual(holders.map((s) => w.uid[s]).sort());
    const used = joined.uid.filter((u) => u);
    expect(used.length).toBeGreaterThan(0);
    for (const u of used) expect(fresh.map((s) => w.uid[s])).toContain(u);
  });

  it('a wall redrawn with its own holders is the same wall: no second copy, no fresh hit points', () => {
    const { w, holders } = walled();
    for (const L of w.walls!) L.hp.fill(40);
    for (let n = 0; n < 3; n++) {
      w.factions[1].energy = 0;
      expect(applyCommand(w, { t: 'wall', p: 1, units: holders.map((s) => w.uid[s]), pts: [500, 225, 500, 375] })).toBeNull();
      runTicks(w, 2, { each: (ww) => void (ww.factions[1].energy = 0) });
    }
    expect(w.walls!.length).toBe(1);
    expect(w.walls![0].up.every((u) => u === 1)).toBe(true);
    for (const hp of w.walls![0].hp) expect(hp).toBe(40);
  });

  it('lifting a worn wall and drawing it again is no free repair: its Shields bring the wear with them', () => {
    const { w, holders } = walled();
    const L0 = w.walls![0];
    L0.hp.fill(40);
    L0.hit.fill(w.tick);
    w.factions[1].energy = 100;
    // step the holders aside (the wall falls), then draw the same wall again
    applyCommand(w, { t: 'move', p: 1, units: holders.map((s) => w.uid[s]), x: 520, y: 300, nest: -1 });
    runTicks(w, 3);
    expect(w.walls!.length).toBe(0);
    expect(applyCommand(w, { t: 'wall', p: 1, units: holders.map((s) => w.uid[s]), pts: [500, 225, 500, 375] })).toBeNull();
    runTicks(w, 3 * 30, { each: (ww) => ww.walls![0].up.every((u) => u === 1) });
    const L = w.walls![0];
    expect(L.up.every((u) => u === 1)).toBe(true);
    // not the free half: what it had, and still inside the no-repair time of its last strike
    for (const hp of L.hp) expect(hp).toBe(40);
    expect(w.worn!.length).toBe(0);
    // a Shield with no such past still starts a segment at the free half
    const fresh = [0, 1].map((k) => spawnUnit(w, 1, Kind.Tank, 700, 290 + k * 20, 700, 290 + k * 20, 10));
    w.factions[1].energy = 0;
    expect(applyCommand(w, { t: 'wall', p: 1, units: fresh.map((s) => w.uid[s]), pts: [700, 270, 700, 330] })).toBeNull();
    runTicks(w, 2 * 30, { each: (ww) => void (ww.factions[1].energy = 0) });
    expect(w.walls![1].hp.every((hp) => hp === WALLS.hp * WALLS.raise)).toBe(true);
  });

  it('joins: a stroke ending at your wall or the map edge is pinned there and needs no Shield', () => {
    const { w } = walled();
    // from the wall's side out toward the right: the start joins it
    const plan = planWall(w, 1, [503, 300, 600, 300], 10)!;
    expect(plan.posts[0].anchor).toBe(2);
    expect(plan.posts[0].x).toBeCloseTo(500, 0);
    expect(plan.need).toBe(plan.posts.length - 1);
    // a stroke to the map's edge joins it
    const edge = planWall(w, 1, [100, 100, 12, 100], 10)!;
    expect(edge.posts.at(-1)!.anchor).toBe(1);
    expect(edge.posts.at(-1)!.x).toBeLessThan(0);
    // an enemy's wall doesn't join
    expect(planWall(w, 0, [503, 300, 380, 300], 10)!.posts[0].anchor).toBe(0);
    // too few Shields: cut round the middle, joins dropped
    const cut = planWall(w, 1, [503, 300, 10, 300], 4)!;
    expect(cut.cut).toBe(true);
    expect(cut.posts.every((q) => !q.anchor)).toBe(true);
  });

  it('a ring shelters the nest inside: faster spawns once built up, lost on a breach', () => {
    const w = walledArena();
    const n = nest(w, 1, 500, 300, { spawnAcc: -1e9 });
    const ring: number[] = [];
    for (let k = 0; k < 16; k++) ring.push(500 + 70 * Math.cos((k / 16) * 2 * Math.PI), 300 + 70 * Math.sin((k / 16) * 2 * Math.PI));
    ring.push(ring[0] + 4, ring[1] + 4);
    const plan = planWall(w, 1, ring, 20)!;
    expect(plan.closed).toBe(true);
    const shields = plan.posts.map((q) => spawnUnit(w, 1, Kind.Tank, q.x, q.y, q.x, q.y, 10));
    expect(applyCommand(w, { t: 'wall', p: 1, units: shields.map((s) => w.uid[s]), pts: ring })).toBeNull();
    runTicks(w, (25 + WALLS.shelter.ramp) * 30);
    expect(shelterMult(w, n)).toBeCloseTo(1 + WALLS.shelter.gain, 5);
    w.walls![0].hp[3] = 0;
    runTicks(w, 2);
    expect(shelterMult(w, n)).toBe(1);
  });

  /** p1 draws `pts` with a Shield spawned on every post it needs, then it is built up with energy to spare. */
  const build = (w: World, pts: number[], shields = 200): void => {
    const plan = planWall(w, 1, pts, shields)!;
    const units = Array.from({ length: plan.need }, (_, k) => standAt(plan, k)).map(([x, y]) => spawnUnit(w, 1, Kind.Tank, x, y, x, y, 10));
    expect(applyCommand(w, { t: 'wall', p: 1, units: units.map((s) => w.uid[s]), pts })).toBeNull();
    for (let t = 0; t < 20 * 30; t++) {
      w.factions[1].energy = 100;
      runTicks(w, 1);
    }
  };
  const arc = (cx: number, cy: number, r: number, from: number, to: number, n = 12): number[] => {
    const pts: number[] = [];
    for (let k = 0; k <= n; k++) pts.push(cx + r * Math.cos(from + ((to - from) * k) / n), cy + r * Math.sin(from + ((to - from) * k) / n));
    return pts;
  };

  it('segments in rock take no Shield, so a stroke through rock is not cut for want of them', () => {
    // two chambers with rock between (as tests/sim/walls-bots.test.ts)
    const w = arena(11, 1000, 600, {
      walls: [], fields: [], crystals: [],
      cave: { zone: null, carves: [{ x1: 200, y1: 300, x2: 200, y2: 300, r: 100 }, { x1: 290, y1: 300, x2: 710, y2: 300, r: 28 }, { x1: 800, y1: 300, x2: 800, y2: 300, r: 100 }] },
    });
    w.rules.walls = true;
    const all = planWall(w, 0, [180, 350, 820, 350], 99)!;
    expect(all.rock.some((r) => r === 1)).toBe(true);
    expect(all.need).toBeLessThan(all.posts.length - 1);
    const plan = planWall(w, 0, [180, 350, 820, 350], all.need)!;
    expect(plan.cut).toBe(false);
    expect(plan.need).toBe(all.need);
    // one Shield short, and it is cut round its middle (here rock, so there is no wall at all)
    expect(planWall(w, 0, [180, 350, 820, 350], all.need - 1)?.cut ?? true).toBe(true);
  });

  it('a stroke takes as many Shields as its length needs: no cap', () => {
    const w = walledArena();
    const plan = planWall(w, 1, [100, 300, 900, 300], 60)!;
    expect(plan.cut).toBe(false);
    expect(plan.need).toBeGreaterThan(25);
    expect(plan.need).toBeLessThanOrEqual(28);
  });

  it('a segment stands as soon as both its ends are set, for no energy; a broken one takes its Shield with it', () => {
    const w = walledArena();
    w.factions[1].energy = 0;
    const pts = [100, 300, 900, 300];
    const plan = planWall(w, 1, pts, 60)!;
    const units = plan.posts.slice(1).map((_, k) => standAt(plan, k)).map(([x, y]) => spawnUnit(w, 1, Kind.Tank, x, y, x, y, 10));
    expect(applyCommand(w, { t: 'wall', p: 1, units: units.map((s) => w.uid[s]), pts })).toBeNull();
    runTicks(w, 3);
    const L = w.walls![0];
    expect(L.up.every((u) => u === 1)).toBe(true);
    expect(Math.min(...L.hp)).toBeGreaterThanOrEqual(WALLS.hp * WALLS.raise);
    // worn through: the Shield on its first post dies with it, and it stays down
    const holder = w.uidToSlot.get(L.uid[4])!;
    L.hp[4] = 0;
    runTicks(w, 2);
    expect(L.up[4]).toBe(0);
    expect(w.alive[holder]).toBe(0);
    expect(L.uid[4]).toBe(0);
    runTicks(w, 30);
    expect(L.up[4]).toBe(0);
    // a new Shield on the post raises it again
    const fresh = spawnUnit(w, 1, Kind.Tank, L.posts[4].x + 40, 330, L.posts[4].x + 40, 330, 10);
    runTicks(w, 6 * 30);
    expect(L.uid[4]).toBe(w.uid[fresh]);
    expect(L.up[4]).toBe(1);
  });

  it('attackers strike the segment, not the Shields in it; when it breaks its Shield dies', () => {
    const { w, holders } = walled();
    WALLS.detour = 0;
    w.factions[1].energy = 0;
    const L = w.walls![0];
    const full = holders.map((s) => w.hp[s]);
    for (let k = 0; k < 8; k++) spawnUnit(w, 0, Kind.Lancer, 440 + (k % 2) * 8, 285 + Math.floor(k / 2) * 8, 620, 300, 10);
    let broke = -1;
    for (let t = 0; t < 40 * 30 && broke < 0; t++) {
      w.factions[1].energy = 0;
      runTicks(w, 1);
      broke = L.up.indexOf(0);
      // until a segment goes, no holder is hurt and none fights
      if (broke < 0) holders.forEach((s, k) => expect(w.hp[s]).toBe(full[k]));
    }
    expect(broke).toBeGreaterThanOrEqual(0);
    runTicks(w, 2);
    expect(L.uid[broke]).toBe(0);
    expect(holders.filter((s) => w.alive[s]).length).toBe(holders.length - 1);
  });

  it("a dead holder's post is taken by a spare Shield of the same order nearby", () => {
    const w = walledArena();
    const near = [0, 1, 2, 3, 4].map((k) => spawnUnit(w, 1, Kind.Tank, 520, 250 + k * 25, 520, 250 + k * 25, 10));
    const spare = [0, 1].map((k) => spawnUnit(w, 1, Kind.Tank, 600, 290 + k * 20, 600, 290 + k * 20, 10));
    const far = spawnUnit(w, 1, Kind.Tank, 950, 560, 950, 560, 10);
    expect(applyCommand(w, { t: 'wall', p: 1, units: [...near, ...spare, far].map((s) => w.uid[s]), pts: [500, 225, 500, 375] })).toBeNull();
    runTicks(w, 5 * 30);
    const L = w.walls![0];
    expect(L.uid.every((u) => u !== 0)).toBe(true);
    expect(L.spare.length).toBe(3);
    const dead = w.uidToSlot.get(L.uid[2])!;
    removeUnit(w, dead);
    runTicks(w, 5 * 30);
    expect(L.uid[2]).not.toBe(0);
    expect(spare.map((s) => w.uid[s])).toContain(L.uid[2]);
    expect(w.wallHold[w.uidToSlot.get(L.uid[2])!]).toBeGreaterThan(0);
    expect(L.spare.length).toBe(2);
    // the far Shield is past WALLS.refill: with the near spares gone, a post stays empty
    for (const s of spare) if (w.alive[s] && !w.wallHold[s]) removeUnit(w, s);
    removeUnit(w, w.uidToSlot.get(L.uid[0])!);
    runTicks(w, 5 * 30);
    expect(L.uid[0]).toBe(0);
    expect(w.ox[far]).toBe(950);
  });

  it('with no spare, an idle Shield nearby takes the empty post; a busy or far one does not', () => {
    const w = walledArena();
    const near = [0, 1, 2, 3, 4].map((k) => spawnUnit(w, 1, Kind.Tank, 520, 250 + k * 25, 520, 250 + k * 25, 10));
    expect(applyCommand(w, { t: 'wall', p: 1, units: near.map((s) => w.uid[s]), pts: [500, 225, 500, 375] })).toBeNull();
    runTicks(w, 5 * 30);
    const L = w.walls![0];
    expect(L.spare.length).toBe(0);
    // none of these was in the order: one idle nearby, one walking past, one idle far away, and a Swarmer
    const idle = spawnUnit(w, 1, Kind.Tank, 620, 300, 620, 300, 10);
    const busy = spawnUnit(w, 1, Kind.Tank, 560, 300, 950, 100, 10);
    const far = spawnUnit(w, 1, Kind.Tank, 950, 560, 950, 560, 10);
    const dot = spawnUnit(w, 1, Kind.Dot, 540, 330, 540, 330, 10);
    removeUnit(w, w.uidToSlot.get(L.uid[2])!);
    runTicks(w, 8 * 30);
    expect(L.uid[2]).toBe(w.uid[idle]);
    expect(w.wallHold[idle]).toBeGreaterThan(0);
    expect(w.ox[busy]).toBe(950);
    expect(w.ox[far]).toBe(950);
    expect(w.ox[dot]).toBe(540);
    // another wall's holder is never taken
    const other = [0, 1, 2].map((k) => spawnUnit(w, 1, Kind.Tank, 580, 280 + k * 20, 580, 280 + k * 20, 10));
    expect(applyCommand(w, { t: 'wall', p: 1, units: other.map((s) => w.uid[s]), pts: [600, 255, 600, 345] })).toBeNull();
    runTicks(w, 3 * 30);
    removeUnit(w, w.uidToSlot.get(L.uid[0])!);
    runTicks(w, 6 * 30);
    expect(L.uid[0]).toBe(0);
    expect(w.walls![1].uid.every((u) => u !== 0)).toBe(true);
  });

  it('two joined strokes shelter the nest between them, until one is breached', () => {
    const w = walledArena();
    const n = nest(w, 1, 500, 300, { spawnAcc: -1e9 });
    build(w, arc(500, 300, 70, Math.PI / 2, (3 * Math.PI) / 2));
    runTicks(w, 2);
    expect(w.walls![0].closed).toBe(false);
    expect(w.shelter![n.id]).toBe(0);
    build(w, arc(500, 300, 70, -Math.PI / 2, Math.PI / 2));
    const second = w.walls![1];
    expect(second.closed).toBe(false);
    expect(second.posts[0].anchor).toBe(2);
    expect(second.posts[second.posts.length - 1].anchor).toBe(2);
    expect(w.shelter![n.id]).toBeGreaterThan(0);
    second.hp[2] = 0;
    runTicks(w, 2);
    expect(w.shelter![n.id]).toBe(0);
  });

  it("another player's wall going up and falling leaves a shelter as it was (#456)", () => {
    const run = (other: boolean): number[] => {
      const { w, holders } = walled();
      const n = nest(w, 0, 200, 300, { spawnAcc: -1e9 }), s: number[] = [];
      for (let k = 0; k < 40; k++) s.push(spawnUnit(w, 0, Kind.Tank, 200 + (k % 8) * 9, 380 + Math.floor(k / 8) * 9, 200 + (k % 8) * 9, 380 + Math.floor(k / 8) * 9, 10));
      const pts: number[] = [];
      for (let k = 0; k <= 24; k++) pts.push(200 + 90 * Math.cos((k * Math.PI) / 12), 300 + 90 * Math.sin((k * Math.PI) / 12));
      expect(applyCommand(w, { t: 'wall', p: 0, units: s.map((i) => w.uid[i]), pts })).toBeNull();
      const out: number[] = [];
      for (let k = 0; k < 30; k++) {
        if (other && k === 20) removeUnit(w, holders[2]);
        runTicks(w, 30);
        out.push(w.shelter![n.id]);
      }
      return out;
    };
    const alone = run(false);
    expect(alone[29]).toBeGreaterThan(300);
    expect(run(true)).toEqual(alone);
  });

  it("a wall joined to the map's edge at both ends shelters the nest behind it", () => {
    const w = walledArena();
    const n = nest(w, 1, 40, 300, { spawnAcc: -1e9 });
    build(w, arc(0, 300, 90, -Math.PI / 2 + 0.1, Math.PI / 2 - 0.1));
    const L = w.walls![0];
    expect(L.posts[0].anchor).toBe(1);
    expect(L.posts[L.posts.length - 1].anchor).toBe(1);
    expect(w.shelter![n.id]).toBeGreaterThan(0);
    // the other nests are outside it
    expect(w.shelter!.filter((t) => t > 0).length).toBe(1);
  });

  it('an enclosure past WALLS.shelter.area shelters nothing', () => {
    WALLS.shelter.area = 10000;
    const w = walledArena();
    const n = nest(w, 1, 500, 300, { spawnAcc: -1e9 });
    const ring = arc(500, 300, 70, 0, 2 * Math.PI, 16);
    build(w, ring);
    expect(w.walls![0].closed).toBe(true);
    expect(w.shelter![n.id]).toBe(0);
  });

  it('wild dots stop at a standing ring', () => {
    const w = walledArena();
    nest(w, 1, 500, 300, { spawnAcc: -1e9 });
    build(w, arc(500, 300, 60, 0, 2 * Math.PI, 16));
    const wild: number[] = [];
    for (let k = 0; k < 30; k++) {
      const s = spawnUnit(w, NEUTRAL, k % 5 === 4 ? Kind.Swift : Kind.Dot, 200 + (k % 6) * 8, 280 + Math.floor(k / 6) * 8, 500, 300, 10);
      w.wild[s] = 1;
      wild.push(s);
    }
    for (let t = 0; t < 10 * 30; t++) {
      w.factions[1].energy = 100;
      runTicks(w, 1);
      for (const s of wild) if (w.alive[s]) expect(Math.hypot(w.x[s] - 500, w.y[s] - 300)).toBeGreaterThan(45);
    }
  });

  it('a bot match with walls plays the same twice, and bots draw walls', () => {
    // Seed 36, re-pinned from 31: with Spear siege off in Tactical (#468) no bot draws a wall in seed 31's first 7 minutes.
    const setup = { ...botMatch(36, 4), rules: { ...ruleset('tactical'), walls: true, retype: true } };
    const play = () => {
      const w = createWorld(setup);
      runTicks(w, 7 * 60 * 30);
      return w;
    };
    const a = play(), b = play();
    expect(fullHash(a)).toBe(fullHash(b));
    expect(a.wallSeq ?? 0).toBeGreaterThan(0);
  }, 60_000);

  it('snapshots and restores mid-wall to the same state', () => {
    const setup = { ...botMatch(21, 2), rules: { ...ruleset('tactical'), walls: true, retype: true } };
    const w = createWorld(setup);
    runTicks(w, setup.opening! + 60);
    const mine: number[] = [];
    for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === 0) mine.push(i);
    const s = [0, 1, 2, 3].map((k) => spawnUnit(w, 0, Kind.Tank, w.x[mine[0]] + k * 20, w.y[mine[0]], w.x[mine[0]] + k * 20, w.y[mine[0]], 10));
    const x = w.x[mine[0]], y = w.y[mine[0]];
    expect(applyCommand(w, { t: 'wall', p: 0, units: s.map((i) => w.uid[i]), pts: [x - 40, y + 40, x + 40, y + 40] })).toBeNull();
    expect(applyCommand(w, { t: 'guard', p: 0, units: mine.slice(0, 6).map((i) => w.uid[i]), x, y: y + 40 })).toBeNull();
    runTicks(w, 90);
    expect(w.guards!.length).toBeGreaterThan(0);
    const copy = restoreWorld(setup, snapshotWorld(w));
    expect(fullHash(copy)).toBe(fullHash(w));
    // commands and bots read these before the next step rebuilds them, so they come back as they stood
    expect(w.wallSegs.length).toBeGreaterThan(0);
    expect(copy.wallSegs).toEqual(w.wallSegs);
    expect(copy.wallHeld).toEqual(w.wallHeld);
    runTicks(w, 120);
    runTicks(copy, 120);
    expect(fullHash(copy)).toBe(fullHash(w));
  });
});

describe('retype (#534)', () => {
  it('attune is open with the rule and pauses the nest', () => {
    const w = arena(5, 1000, 600);
    w.factions[1].energy = 100;
    const n = nest(w, 1, 300, 300, { level: 2 });
    expect(ATTUNE.on).toBe(false);
    expect(applyCommand(w, { t: 'attune', p: 1, nest: n.id, type: NestType.Forge })).toBe('locked');
    w.rules.retype = true;
    expect(applyCommand(w, { t: 'attune', p: 1, nest: n.id, type: NestType.Forge })).toBeNull();
    expect(n.type).toBe(NestType.Forge);
    expect(n.level).toBe(1);
    expect(n.control).toBe(RETYPE.control);
    expect(w.factions[1].energy).toBe(100 - ATTUNE.cost);
  });
});
