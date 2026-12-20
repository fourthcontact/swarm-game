import { afterEach, describe, expect, it } from 'vitest';
import { applyCommand, type Command } from '../../src/sim/commands';
import { FORMATION, Kind, NEUTRAL, UNIT_STATS } from '../../src/sim/constants';
import { clusters, formationMove } from '../../src/sim/formation';
import { fixedGate } from '../../src/sim/gates';
import { createWorld } from '../../src/sim/setup';
import { decodeSnap, fullHash, restoreWorld, serializeWorld } from '../../src/sim/snapshot';
import { orderX, orderY, spawnUnit, type World } from '../../src/sim/world';
import { arena, botMatch, nest, runTicks } from '../helpers';

// Formation moves (#505): a move order to a mixed group puts Shields ahead,
// Spears behind, Swarmers across the middle and Raiders on the wings, and the
// group travels at its slowest member's pace. On by default.

const OFF = { ...FORMATION };
afterEach(() => void Object.assign(FORMATION, OFF));

/** A field with a home nest for each side far off, so nothing ends the match. */
function field(): World {
  const w = arena(5, 2000, 1200);
  nest(w, 0, 100, 100, { spawnAcc: -1e9 });
  nest(w, 1, 1900, 1100, { spawnAcc: -1e9 });
  return w;
}

/** A scrambled blob of faction 0 around (x, y): kinds mixed through it. Returns uids. */
function blob(w: World, x: number, y: number, counts: [number, number, number, number]): number[] {
  const kinds: number[] = [];
  counts.forEach((n, k) => {
    for (let m = 0; m < n; m++) kinds.push(k);
  });
  const uids: number[] = [];
  const side = Math.ceil(Math.sqrt(kinds.length));
  kinds.forEach((k, j) => {
    // a fixed shuffle: kind order is spread through the block
    const q = (j * 37) % kinds.length;
    const px = x + (q % side) * 8, py = y + Math.floor(q / side) * 8;
    uids.push(w.uid[spawnUnit(w, 0, k, px, py, px, py, 10)]);
  });
  return uids;
}

const move = (units: number[], x: number, y: number, o: Partial<Extract<Command, { t: 'move' }>> = {}): Command => ({ t: 'move', p: 0, units, x, y, nest: -1, ...o });

/** Mean position along +x (the facing in these tests) of each kind's live units. */
function depth(w: World): number[] {
  const sum = [0, 0, 0, 0], n = [0, 0, 0, 0];
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i] || w.owner[i] !== 0 || w.kind[i] > 3) continue;
    sum[w.kind[i]] += w.x[i];
    n[w.kind[i]]++;
  }
  return sum.map((s, k) => (n[k] ? s / n[k] : NaN));
}

/** Distinct order points of faction 0's units that have one (the lanes, or the one plain point). */
function lanePoints(w: World): Set<string> {
  const pts = new Set<string>();
  for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === 0 && w.kind[i] <= 3 && w.ox[i] !== w.x[i]) pts.add(`${w.ox[i]},${w.oy[i]}`);
  return pts;
}

/** Mean order-point x of each kind (the facing is +x in these tests). */
function laneDepth(w: World): number[] {
  const sum = [0, 0, 0, 0], n = [0, 0, 0, 0];
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i] || w.owner[i] !== 0 || w.kind[i] > 3) continue;
    sum[w.kind[i]] += w.ox[i];
    n[w.kind[i]]++;
  }
  return sum.map((s, k) => (n[k] ? s / n[k] : NaN));
}

describe('formation moves (#505)', () => {
  it('turned off: a mixed group gets the plain order, and nothing new is saved or hashed', () => {
    expect(FORMATION.on).toBe(true);
    FORMATION.on = false;
    const a = field(), b = field();
    const ua = blob(a, 300, 560, [20, 10, 10, 10]);
    blob(b, 300, 560, [20, 10, 10, 10]);
    const ha = fullHash(a);
    applyCommand(a, move(ua, 1200, 600));
    for (let i = 0; i < a.n; i++) {
      if (!a.alive[i] || a.owner[i] !== 0 || a.kind[i] > 3) continue;
      expect([a.ox[i], a.oy[i], a.march[i]]).toEqual([1200, 600, 0]);
    }
    // no formation state anywhere: a snapshot is the same as one from a build without it
    for (const k of ['march', 'marchEnd', 'laneX', 'laneY', 'formX', 'formY', 'faceX', 'faceY', 'thenAr'] as const) expect(a[k].every((v) => v === 0)).toBe(true);
    expect(ha).toBe(fullHash(b));
  });

  it('gives each type its slot along the facing: Shields ahead, Spears behind, Raiders on the wings', () => {
    FORMATION.on = true;
    const w = field();
    const uids = blob(w, 300, 560, [30, 12, 12, 10]);
    expect(applyCommand(w, move(uids, 1200, 600))).toBeNull();
    const lanes = { x: [[], [], [], []] as number[][], y: [[], [], [], []] as number[][] };
    for (let i = 0; i < w.n; i++) {
      if (!w.alive[i] || w.owner[i] !== 0 || w.kind[i] > 3 || w.ox[i] === w.x[i]) continue;
      lanes.x[w.kind[i]].push(w.ox[i]);
      lanes.y[w.kind[i]].push(w.oy[i]);
    }
    const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
    // facing is about +x: Shields' lanes ahead of the point, Spears' behind, Swarmers on it
    const [dot, tank, lancer] = [mean(lanes.x[Kind.Dot]), mean(lanes.x[Kind.Tank]), mean(lanes.x[Kind.Lancer])];
    expect(tank - dot).toBeGreaterThan(FORMATION.shieldAhead);
    expect(dot - lancer).toBeGreaterThan(FORMATION.spearBehind);
    expect(Math.abs(dot - 1200)).toBeLessThan(5);
    // Raiders split to the two wings, outside every other lane
    const ry = lanes.y[Kind.Swift];
    const inner = [...lanes.y[Kind.Dot], ...lanes.y[Kind.Tank], ...lanes.y[Kind.Lancer]];
    expect(ry.filter((y) => y < Math.min(...inner)).length).toBe(5);
    expect(ry.filter((y) => y > Math.max(...inner)).length).toBe(5);
    // Swarmers spread across the middle in more than one lane
    expect(new Set(lanes.y[Kind.Dot]).size).toBeGreaterThan(1);
  });

  it('the group travels at its slowest member pace and arrives in formation', () => {
    FORMATION.on = true;
    const w = field();
    const uids = blob(w, 300, 560, [30, 12, 12, 10]);
    const slow = Math.min(...[0, 1, 2, 3].map((k) => UNIT_STATS[k].speed));
    let maxLead = 0;
    runTicks(w, 40 * 30, {
      think: (w) => (w.tick === 1 ? [move(uids, 1200, 600)] : []),
      each: (w) => {
        if (w.tick !== 15 * 30) return;
        // mid-way: Raiders (72 px/s) have not run off ahead of the Shields (28 px/s)
        const d = depth(w);
        maxLead = d[Kind.Swift] - d[Kind.Tank];
      },
    });
    expect(maxLead).toBeLessThan(40);
    // arrived: rows in order along the facing
    const d = depth(w);
    expect(d[Kind.Tank]).toBeGreaterThan(d[Kind.Dot] + 20);
    expect(d[Kind.Dot]).toBeGreaterThan(d[Kind.Lancer] + 30);
    // nobody marched faster than the slowest type's speed by much (a unit catching up to its lane may)
    for (let i = 0; i < w.n; i++) if (w.alive[i] && w.march[i]) expect(w.march[i]).toBeLessThanOrEqual(slow + 1e-9);
  });

  it('without the formation the same group strings out: Raiders far ahead of Shields', () => {
    FORMATION.on = false;
    const w = field();
    const uids = blob(w, 300, 560, [30, 12, 12, 10]);
    let lead = 0;
    runTicks(w, 16 * 30, {
      think: (w) => (w.tick === 1 ? [move(uids, 1200, 600)] : []),
      each: (w) => {
        if (w.tick === 15 * 30) lead = depth(w)[Kind.Swift] - depth(w)[Kind.Tank];
      },
    });
    expect(lead).toBeGreaterThan(150);
  });

  it('a loose order skips the formation', () => {
    FORMATION.on = true;
    const w = field();
    const uids = blob(w, 300, 560, [20, 10, 10, 10]);
    applyCommand(w, move(uids, 1200, 600, { loose: true }));
    for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === 0 && w.kind[i] <= 3 && w.ox[i] !== w.x[i]) expect([w.ox[i], w.oy[i], w.march[i]]).toEqual([1200, 600, 0]);
  });

  it('one type or a short move keeps the plain packing', () => {
    FORMATION.on = true;
    let w = field();
    let u = blob(w, 300, 560, [30, 0, 0, 0]);
    applyCommand(w, move(u, 1200, 600));
    expect(lanePoints(w).size).toBe(1);
    w = field();
    u = blob(w, 300, 560, [20, 10, 10, 10]);
    applyCommand(w, move(u, 340, 590));
    expect(lanePoints(w).size).toBe(1);
  });

  // Fitting to the room there is (#505): on generated maps walls and nests are everywhere, so the
  // formation closes up instead of giving up.
  it('next to another nest the formation forms with no lane on the nest', () => {
    FORMATION.on = true;
    const w = field();
    const n = nest(w, 1, 1200, 600, { spawnAcc: -1e9 });
    const u = blob(w, 300, 560, [20, 10, 10, 10]);
    applyCommand(w, move(u, 1200 - n.r - 10, 600));
    const pts = lanePoints(w);
    expect(pts.size).toBeGreaterThan(3);
    for (const p of pts) {
      const [x, y] = p.split(',').map(Number);
      // the order point itself is the player's; every other lane keeps off the ring
      if (x !== 1200 - n.r - 10 || y !== 600) expect(Math.hypot(x - n.x, y - n.y)).toBeGreaterThanOrEqual(n.r);
    }
    // Shields still ahead of Spears
    const d = laneDepth(w);
    expect(d[Kind.Tank]).toBeGreaterThan(d[Kind.Lancer]);
  });

  it('a wall just past the point: the Shield row comes back to this side of it', () => {
    FORMATION.on = true;
    const w = arena(5, 2000, 1200, { walls: [{ x1: 1222, y1: 300, x2: 1222, y2: 900, r: 8 }], fields: [], crystals: [] });
    nest(w, 0, 100, 100, { spawnAcc: -1e9 });
    nest(w, 1, 1900, 1100, { spawnAcc: -1e9 });
    applyCommand(w, move(blob(w, 300, 560, [20, 10, 10, 10]), 1200, 600));
    expect(lanePoints(w).size).toBeGreaterThan(3);
    for (const p of lanePoints(w)) expect(Number(p.split(',')[0])).toBeLessThan(1222 - 8);
    const d = laneDepth(w);
    expect(d[Kind.Tank]).toBeGreaterThan(d[Kind.Dot]);
    expect(d[Kind.Dot]).toBeGreaterThan(d[Kind.Lancer]);
  });

  it('in a corridor the rows close up across and keep their order along it', () => {
    FORMATION.on = true;
    // a 50 px corridor along +x
    const w = arena(5, 2000, 1200, { walls: [{ x1: 600, y1: 567, x2: 1600, y2: 567, r: 8 }, { x1: 600, y1: 633, x2: 1600, y2: 633, r: 8 }], fields: [], crystals: [] });
    nest(w, 0, 100, 100, { spawnAcc: -1e9 });
    nest(w, 1, 1900, 1100, { spawnAcc: -1e9 });
    applyCommand(w, move(blob(w, 300, 590, [20, 10, 10, 10]), 1200, 600));
    const pts = lanePoints(w);
    expect(pts.size).toBeGreaterThan(2);
    for (const p of pts) {
      const y = Number(p.split(',')[1]);
      expect(y).toBeGreaterThan(575);
      expect(y).toBeLessThan(625);
    }
    const d = laneDepth(w);
    expect(d[Kind.Tank]).toBeGreaterThan(d[Kind.Dot] + 5);
    expect(d[Kind.Dot]).toBeGreaterThan(d[Kind.Lancer] + 5);
  });

  it('with no room for any lane off the point, the plain packing', () => {
    FORMATION.on = true;
    // a pocket 12 px across, walls on all four sides
    const box = [
      { x1: 1186, y1: 586, x2: 1214, y2: 586, r: 8 },
      { x1: 1186, y1: 614, x2: 1214, y2: 614, r: 8 },
      { x1: 1186, y1: 586, x2: 1186, y2: 614, r: 8 },
      { x1: 1214, y1: 586, x2: 1214, y2: 614, r: 8 },
    ];
    const w = arena(5, 2000, 1200, { walls: box, fields: [], crystals: [] });
    nest(w, 0, 100, 100, { spawnAcc: -1e9 });
    nest(w, 1, 1900, 1100, { spawnAcc: -1e9 });
    const u = blob(w, 300, 560, [20, 10, 10, 10]).map((id) => w.uidToSlot.get(id)!);
    expect(formationMove(w, u, 1200, 600)).toBe(false);
    expect(w.march.every((v) => v === 0)).toBe(true);
  });

  // The group never stops to sort itself out (#505): a dot ahead of the schedule slows, but keeps
  // going at least half the march pace, past a wall as in the open.
  it('nobody stands still to wait for the rows, past a wall either', () => {
    FORMATION.on = true;
    const w = arena(5, 2000, 1200, { walls: [{ x1: 700, y1: 470, x2: 700, y2: 590, r: 8 }], fields: [], crystals: [] });
    nest(w, 0, 100, 100, { spawnAcc: -1e9 });
    nest(w, 1, 1900, 1100, { spawnAcc: -1e9 });
    const uids = blob(w, 300, 560, [20, 10, 10, 10]);
    applyCommand(w, move(uids, 1100, 560));
    const slots = uids.map((u) => w.uidToSlot.get(u)!);
    const slow = Math.min(...[0, 1, 2, 3].map((k) => UNIT_STATS[k].speed));
    let worst = 0;
    for (let t = 0; t < 8 * 30; t++) {
      const px = slots.map((s) => w.x[s]), py = slots.map((s) => w.y[s]);
      runTicks(w, 1);
      // dots still on their way (not yet packing at their lane) that moved under a quarter of the pace
      const still = slots.filter((s, j) => w.march[s] > 0 && Math.hypot(w.x[s] - px[j], w.y[s] - py[j]) < slow / 4 / 30).length;
      // (from rest, dots take a few ticks to get going)
      if (t >= 3) worst = Math.max(worst, still);
    }
    expect(worst).toBeLessThanOrEqual(2);
  });

  it('a re-sent order keeps the schedule it has', () => {
    FORMATION.on = true;
    const w = field();
    const uids = blob(w, 300, 560, [20, 10, 10, 10]);
    applyCommand(w, move(uids, 1200, 600));
    const end = w.marchEnd[w.uidToSlot.get(uids[0])!];
    runTicks(w, 2 * 30);
    applyCommand(w, move(uids, 1200, 600));
    for (const u of uids) {
      const s = w.uidToSlot.get(u)!;
      if (w.march[s] > 0) expect(w.marchEnd[s]).toBe(end);
    }
    // a new point: a new schedule
    applyCommand(w, move(uids, 1200, 300));
    expect(w.marchEnd[w.uidToSlot.get(uids[0])!]).not.toBe(end);
  });

  it('a repeated order keeps the facing once the group has arrived', () => {
    FORMATION.on = true;
    const w = field();
    const uids = blob(w, 300, 560, [20, 10, 10, 10]);
    // re-sent every 2 s, as bots and the proxy do
    runTicks(w, 40 * 30, { think: (w) => (w.tick % 60 === 1 ? [move(uids, 1200, 600)] : []) });
    const d = depth(w);
    expect(d[Kind.Tank]).toBeGreaterThan(d[Kind.Dot] + 20);
    // 25, not 30: with the rows sorting out over FORMATION.form = 3 s (#505) the Spear row ends ~29 px back, not ~34
    expect(d[Kind.Dot]).toBeGreaterThan(d[Kind.Lancer] + 25);
  });

  it('clusters: units in chains within `near` group together; far ones apart', () => {
    const w = field();
    const a = blob(w, 300, 300, [10, 0, 0, 0]), b = blob(w, 1200, 800, [0, 0, 10, 0]);
    const slots = [...a, ...b].map((u) => w.uidToSlot.get(u)!);
    expect(clusters(w, slots, 100).map((g) => g.length)).toEqual([10, 10]);
    expect(clusters(w, slots, 0)).toEqual([slots]);
    expect(clusters(w, slots, 2000)).toHaveLength(1);
  });

  it('a wide selection marches as separate blocks: a piece far off is not waited for', () => {
    FORMATION.on = true;
    const w = field();
    // Swarmers 700 px from the point, Spears 500 px from it on the other side
    const sw = blob(w, 300, 560, [30, 0, 0, 0]), sp = blob(w, 1500, 600, [0, 0, 20, 0]);
    applyCommand(w, move([...sw, ...sp], 1000, 600));
    const sws = sw.map((u) => w.uidToSlot.get(u)!), sps = sp.map((u) => w.uidToSlot.get(u)!);
    // each block keeps its own pace: the Swarmers don't drop to the Spears' 32 px/s
    expect(w.march[sws[0]]).toBe(UNIT_STATS[Kind.Dot].speed);
    expect(w.march[sps[0]]).toBe(UNIT_STATS[Kind.Lancer].speed);
    // and the nearer block is due first, instead of slowing to arrive with the far one
    expect(w.marchEnd[sps[0]]).toBeLessThan(w.marchEnd[sws[0]]);
    const mean = (ss: number[]) => ss.reduce((t, s) => t + w.x[s], 0) / ss.length;
    const x0 = mean(sps);
    runTicks(w, 3 * 30);
    // the Spears cover close to their full pace for 3 s, not a crawl
    expect(x0 - mean(sps)).toBeGreaterThan(0.75 * 3 * UNIT_STATS[Kind.Lancer].speed);
  });

  it('a later plain order cancels the march pace', () => {
    FORMATION.on = true;
    const w = field();
    const uids = blob(w, 300, 560, [20, 10, 10, 10]);
    applyCommand(w, move(uids, 1200, 600));
    applyCommand(w, move(uids, 900, 900, { loose: true }));
    for (let i = 0; i < w.n; i++) expect(w.march[i]).toBe(0);
  });

  it('bot match: a world restored mid-march plays on exactly like the original', () => {
    FORMATION.on = true;
    const setup = botMatch(4, 2, 'small');
    const orig = createWorld(setup);
    // bots mostly send their dots onto nests, where the formation never applies: give one an order in the open.
    // At 50 s, not 40: with elbow room on (#511) this seat's army is still all Swarmers at 40 s, and one type never marches.
    const order = (w: World): Command[] => {
      if (w.tick !== 50 * 30) return [];
      const units: number[] = [];
      for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === 0 && w.kind[i] <= 3) units.push(w.uid[i]);
      return [move(units, w.width / 2, w.height / 2)];
    };
    let marched = 0;
    runTicks(orig, 55 * 30, { think: order, each: (w) => void (marched += w.march.some((v) => v > 0) ? 1 : 0) });
    expect(marched).toBeGreaterThan(0);
    const copy = restoreWorld(setup, decodeSnap(serializeWorld(orig)));
    expect(fullHash(copy)).toBe(fullHash(orig));
    runTicks(orig, 30 * 30);
    runTicks(copy, 30 * 30);
    expect(fullHash(copy)).toBe(fullHash(orig));
  });

  it('an order onto a nest marches in formation to short of it, then settles on the nest and takes it', () => {
    FORMATION.on = true;
    const w = field();
    w.factions[NEUTRAL].active = true;
    const n = nest(w, NEUTRAL, 1200, 600, { spawnAcc: -1e9 });
    const uids = blob(w, 300, 560, [30, 12, 12, 10]);
    expect(applyCommand(w, move(uids, n.x, n.y, { nest: n.id }))).toBeNull();
    // on lanes around a staging point short of the nest (Shields lead into its ring), but bots and
    // the proxy still read the order as onto it
    for (let i = 0; i < w.n; i++) {
      if (!w.alive[i] || w.owner[i] !== 0 || w.kind[i] > 3) continue;
      expect(w.ox[i] < n.x - 10).toBe(true);
      expect([orderX(w, i), orderY(w, i)]).toEqual([n.x, n.y]);
      expect(w.thenAr[i]).toBeGreaterThan(0);
    }
    let lead = 0;
    // re-sent every 2 s, as bots and the proxy do: once the front has started its settle, all go in
    runTicks(w, 60 * 30, {
      think: (w) => (w.tick % 60 === 1 ? [move(uids, n.x, n.y, { nest: n.id })] : []),
      each: (w) => void (w.tick === 15 * 30 && (lead = depth(w)[Kind.Swift] - depth(w)[Kind.Tank])),
    });
    expect(lead).toBeLessThan(40);
    expect(n.owner).toBe(0);
    for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === 0 && w.kind[i] <= 3 && Math.hypot(w.x[i] - n.x, w.y[i] - n.y) < 400) expect([w.ox[i], w.oy[i]]).toEqual([n.x, n.y]);
  });

  /** A main body of Shields and Spears at (300, 560) and 20 Swarmers split off 340 px to the side, both sent to (1200, 600) in one tick. */
  function flank(on: boolean): { main: number; split: number; w: World } {
    FORMATION.on = on;
    const w = field();
    const main = blob(w, 300, 560, [0, 12, 12, 0]);
    const split = blob(w, 300, 900, [20, 0, 0, 0]);
    const arrived = { main: 0, split: 0 };
    const centre = (uids: number[]) => {
      const set = new Set(uids);
      let x = 0, y = 0, c = 0;
      for (let i = 0; i < w.n; i++) if (w.alive[i] && set.has(w.uid[i])) (x += w.x[i]), (y += w.y[i]), c++;
      return Math.hypot(x / c - 1200, y / c - 600);
    };
    runTicks(w, 50 * 30, {
      think: (w) => (w.tick === 1 ? [move(main, 1200, 600), move(split, 1200, 600)] : []),
      each: () => {
        if (!arrived.main && centre(main) < 80) arrived.main = w.tick;
        if (!arrived.split && centre(split) < 80) arrived.split = w.tick;
      },
    });
    return { ...arrived, w };
  }

  it('a group split off in the same tick as a formation order paces itself to arrive with it', () => {
    const on = flank(true);
    expect(on.main).toBeGreaterThan(0);
    expect(Math.abs(on.split - on.main)).toBeLessThan(3 * 30);
    // without formations the Swarmers get there long before the rest
    const off = flank(false);
    expect(off.main - off.split).toBeGreaterThan(4 * 30);
  });

  it('a plain order with nobody marching near its point is not paced', () => {
    FORMATION.on = true;
    const w = field();
    const uids = blob(w, 300, 900, [20, 0, 0, 0]);
    applyCommand(w, move(uids, 1200, 600));
    for (let i = 0; i < w.n; i++) expect(w.march[i]).toBe(0);
  });

  /** field() with a map gate from near (200, 150) to (1650, 950); `held`: team 0 holds both ends, so its dots can take it. */
  function gated(held: boolean): World {
    const w = field();
    const g = fixedGate(w, { nest: 0, x: 200, y: 150 }, { nest: 1, x: 1650, y: 950 });
    if (held) g.hold = [0, 0];
    return w;
  }
  const lanes = (w: World) => {
    const pts = new Set<string>();
    for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === 0 && w.kind[i] <= 3 && w.ox[i] !== w.x[i]) pts.add(`${w.ox[i]},${w.oy[i]}`);
    return pts.size;
  };

  it('a gate on the map does not stop the formation when no dot takes it', () => {
    FORMATION.on = true;
    const w = gated(false);
    applyCommand(w, move(blob(w, 300, 560, [20, 10, 10, 10]), 1550, 900));
    expect(lanes(w)).toBeGreaterThan(3);
    expect(w.march.some((v) => v > 0)).toBe(true);
  });

  it('an order that sends dots through a gate is a plain one', () => {
    FORMATION.on = true;
    const w = gated(true);
    applyCommand(w, move(blob(w, 300, 560, [20, 10, 10, 10]), 1550, 900));
    let through = 0;
    for (let i = 0; i < w.n; i++) {
      if (!w.alive[i] || w.owner[i] !== 0 || w.kind[i] > 3 || w.ox[i] === w.x[i]) continue;
      expect(w.march[i]).toBe(0);
      if (w.via[i]) through++;
      // either into the gate or straight to the point: never a lane
      else expect([w.ox[i], w.oy[i]]).toEqual([1550, 900]);
    }
    expect(through).toBeGreaterThan(0);
  });
});

// Quick march (#526, the quickMarch rule, in Tactical): the formation marches at the mean pace of its
// non-Raider members, carrying the slower ones, and units ahead of the schedule don't wait.
describe('quick march (#526)', () => {
  /** Seconds until 90% of the group is within `near` of (x, y), with quick march on or off; and the kinds' depths then. */
  function cross(quick: boolean, counts: [number, number, number, number]) {
    const w = field();
    w.rules = { ...w.rules, quickMarch: quick };
    const uids = blob(w, 200, 560, counts);
    let at = -1, d: number[] = [], lead = 0, pace = 0;
    runTicks(w, 80 * 30, {
      think: (w) => (w.tick === 1 ? [move(uids, 1600, 600)] : []),
      each: (w) => {
        if (w.tick === 15 * 30) {
          lead = depth(w)[Kind.Swift] - depth(w)[Kind.Tank];
          for (let i = 0; i < w.n; i++) if (w.alive[i] && w.march[i]) pace = w.march[i];
        }
        let near = 0;
        for (let i = 0; i < w.n; i++) if (w.alive[i] && (w.x[i] - 1600) ** 2 + (w.y[i] - 600) ** 2 < 110 ** 2) near++;
        if (at < 0 && near >= 0.9 * uids.length) at = w.tick / 30;
        // units ahead don't wait, so the rows finish sorting out as the group arrives
        if (at > 0 && w.tick / 30 >= at + 6) {
          d = depth(w);
          return true;
        }
      },
    });
    return { at, d, lead, pace };
  }

  it('a mixed army crosses about a quarter faster, still together and in its rows', () => {
    const counts: [number, number, number, number] = [30, 12, 12, 10];
    const slow = cross(false, counts), quick = cross(true, counts);
    expect(slow.at).toBeGreaterThan(0);
    expect(quick.at).toBeGreaterThan(0);
    expect(quick.at).toBeLessThan(slow.at * 0.8);
    // the pace is the mean of the non-Raiders, above the Shields' own speed
    const s = UNIT_STATS;
    expect(quick.pace).toBeCloseTo((30 * s[Kind.Dot].speed + 12 * s[Kind.Tank].speed + 12 * s[Kind.Lancer].speed) / 54, 6);
    expect(slow.pace).toBe(s[Kind.Tank].speed);
    // together: Raiders haven't run off ahead of the carried Shields
    expect(Math.abs(quick.lead)).toBeLessThan(40);
    // rows in order once arrived
    expect(quick.d[Kind.Tank]).toBeGreaterThan(quick.d[Kind.Dot] + 10);
    expect(quick.d[Kind.Dot]).toBeGreaterThan(quick.d[Kind.Lancer] + 20);
  });

  it('a group with no slower kind gains only from not waiting', () => {
    // Swarmers and Raiders: the mean of the non-Raiders is the Swarmers' own speed, as before
    const slow = cross(false, [40, 0, 0, 10]), quick = cross(true, [40, 0, 0, 10]);
    expect(quick.pace).toBe(slow.pace);
    expect(quick.at).toBeLessThanOrEqual(slow.at);
  });

  it('in a fight a carried Shield moves at its own speed', () => {
    const w = field();
    w.rules = { ...w.rules, quickMarch: true };
    const uids = blob(w, 200, 560, [30, 12, 0, 0]);
    applyCommand(w, move(uids, 1600, 600));
    const shield = [...Array(w.n).keys()].find((i) => w.alive[i] && w.kind[i] === Kind.Tank)!;
    expect(w.march[shield]).toBeGreaterThan(UNIT_STATS[Kind.Tank].speed);
    // an enemy dot in sight: it fights at its own pace
    const e = spawnUnit(w, 1, Kind.Dot, w.x[shield] + 15, w.y[shield], w.x[shield] + 15, w.y[shield], 10);
    w.hp[e] = 1e6;
    runTicks(w, 20);
    expect(w.tgt[shield]).toBeGreaterThanOrEqual(0);
    expect(Math.hypot(w.vx[shield], w.vy[shield])).toBeLessThanOrEqual(UNIT_STATS[Kind.Tank].speed * 1.3 + 1e-6);
  });
});
