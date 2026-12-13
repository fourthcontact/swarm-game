import { describe, expect, it } from 'vitest';
import { applyCommand, groupArrive, type Command } from '../../src/sim/commands';
import { Kind, TICK_HZ, WARP } from '../../src/sim/constants';
import { gateOf, warpAfford, warpEnd, warpWait } from '../../src/sim/gates';
import { worldHash } from '../../src/sim/hash';
import { POWER_LOCK } from '../../src/sim/mods';
import { sanitizeCommand } from '../../src/sim/sanitize';
import { createWorld } from '../../src/sim/setup';
import { fullHash, restoreWorld, snapshotWorld } from '../../src/sim/snapshot';
import { spawnUnit, World } from '../../src/sim/world';
import { arena, botMatch, nest, runTicks } from '../helpers';

/**
 * Warp (#407). Factions 0 and 1 on team 0, faction 2 on team 1, on an open
 * 2400 x 800 field (walking is a straight line). Nests: 0 (faction 0) at the
 * left, 1 (faction 1, an ally) in the middle, 2 (faction 2) at the right.
 */
function field(): World {
  const w = arena(7, 2400, 800);
  w.factions[2].active = true;
  w.setTeam(1, 0);
  w.setTeam(2, 1);
  w.warpOn = true;
  nest(w, 0, 200, 400, { spawnAcc: -1e9 });
  nest(w, 1, 1400, 400, { spawnAcc: -1e9 });
  nest(w, 2, 2200, 400, { spawnAcc: -1e9 });
  for (const f of [0, 1, 2]) w.factions[f].energy = 100;
  return w;
}

/** Faction 0's gate from just right of nest 0 to just left of nest 1. */
const warp = (p = 0, x = 300, y = 400, tx = 1300, ty = 400): Command => ({ t: 'warp', p, x, y, tx, ty, units: [] });

/** n dots of `owner` around (x, y), ordered to stay there. Returns their uids. */
function dots(w: World, owner: number, n: number, x: number, y: number): number[] {
  const out: number[] = [];
  for (let k = 0; k < n; k++) {
    const s = spawnUnit(w, owner, Kind.Dot, x + (k % 10) * 3, y + Math.floor(k / 10) * 3, x, y, 30);
    out.push(w.uid[s]);
  }
  return out;
}

const move = (p: number, units: number[], x: number, y: number): Command => ({ t: 'move', p, units, x, y, nest: -1 });
const slot = (w: World, uid: number) => w.uidToSlot.get(uid)!;

describe('warp gates (#407)', () => {
  it('winds up, opens, closes and cools down', () => {
    const w = field();
    expect(applyCommand(w, warp())).toBeNull();
    const g = gateOf(w, 0)!;
    expect(g).toMatchObject({ p: 0, team: 0, na: 0, nb: 1, ax: 300, ay: 400, bx: 1300, by: 400, left: WARP.capacity });
    expect(w.factions[0].energy).toBe(100 - WARP.cost);
    expect(w.fx.map((e) => e.type)).toContain('warp');
    expect(warpWait(w, 0)).toBe(-1);
    // one gate at a time
    expect(applyCommand(w, warp())).toBe('needless');
    let opened = -1, closed = -1;
    runTicks(w, WARP.windup + WARP.open + 5, {
      each: (v) => {
        if (v.fx.some((e) => e.type === 'warpOpen')) opened = v.tick;
        if (v.fx.some((e) => e.type === 'warpClose')) closed = v.tick;
      },
    });
    expect(opened).toBe(WARP.windup);
    expect(closed).toBe(WARP.windup + WARP.open);
    expect(w.gates).toHaveLength(0);
    expect(warpWait(w, 0)).toBe(closed + WARP.cooldown - w.tick);
    expect(applyCommand(w, warp())).toBe('needless');
    runTicks(w, warpWait(w, 0));
    expect(warpWait(w, 0)).toBe(0);
    expect(applyCommand(w, warp())).toBeNull();
  });

  it('anchors each end to a nest the team holds, within a hop of it', () => {
    const w = field();
    // an ally's nest anchors too; the point is pulled in to within the hop
    expect(warpEnd(w, 0, 1400, 100)).toEqual({ nest: 1, x: 1400, y: 400 - WARP.hop });
    // an enemy's nest never does: the nearest the team holds is taken instead
    expect(warpEnd(w, 0, 2200, 400)!.nest).toBe(1);
    // nor one under Lockdown
    w.nests[1].lockedUntil = 100;
    expect(warpEnd(w, 0, 1400, 400)!.nest).toBe(0);
    expect(applyCommand(w, warp())).toBe('target');
  });

  it('refuses ends too close, one nest for both, no energy, and when off', () => {
    const w = field();
    nest(w, 0, 700, 400, { spawnAcc: -1e9 });
    expect(applyCommand(w, warp(0, 200, 400, 700, 400))).toBe('target'); // 500 px apart
    expect(applyCommand(w, warp(0, 150, 400, 250, 400))).toBe('target'); // one nest
    w.factions[0].energy = WARP.cost - 1;
    expect(applyCommand(w, warp())).toBe('cost');
    w.factions[0].energy = 100;
    w.warpOn = false;
    expect(applyCommand(w, warp())).toBe('locked');
    w.warpOn = true;
    w.factions[0].mods.lockedPowers = POWER_LOCK.warp;
    expect(applyCommand(w, warp())).toBe('locked');
    expect(w.gates).toHaveLength(0);
  });

  it('is on for Large and Giant generated maps only', () => {
    expect(createWorld(botMatch(1, 2, 'medium')).warpOn).toBe(false);
    expect(createWorld(botMatch(1, 2, 'large')).warpOn).toBe(true);
    expect(createWorld(botMatch(1, 2, 'giant')).warpOn).toBe(true);
    // the campaign's finale is its only Large battle: no Warp there yet (#445)
    expect(createWorld({ ...botMatch(1, 2, 'large'), heart: { strength: 1, rule: 'heart' } }).warpOn).toBe(false);
  });

  it("routes the team's orders through it only when that's shorter", () => {
    const w = field();
    const mine = dots(w, 0, 10, 250, 300);
    const ally = dots(w, 1, 10, 250, 500);
    applyCommand(w, warp());
    // far side: through the gate, an ally's dots too
    expect(applyCommand(w, move(0, mine, 1600, 400))).toBeNull();
    expect(applyCommand(w, move(1, ally, 1600, 400))).toBeNull();
    for (const u of [...mine, ...ally]) {
      const s = slot(w, u);
      expect(w.via[s]).toBe(1);
      expect([w.ox[s], w.oy[s]]).toEqual([300, 400]);
      expect([w.viaX[s], w.viaY[s]]).toEqual([1600, 400]);
    }
    // near side: walk
    applyCommand(w, move(0, mine, 700, 400));
    for (const u of mine) expect(w.via[slot(w, u)]).toBe(0);
    // they get there: through the gate, out at the exit, on to the order
    applyCommand(w, move(0, mine, 1600, 400));
    runTicks(w, WARP.windup + 3 * TICK_HZ);
    for (const u of mine) {
      const s = slot(w, u);
      expect(w.via[s]).toBe(0);
      expect(w.x[s]).toBeGreaterThan(1200);
      expect([w.ox[s], w.oy[s]]).toEqual([1600, 400]);
    }
  });

  it('decides per dot: dots already near the target walk, the far ones take the gate (review, #407)', () => {
    const w = field();
    const far = dots(w, 0, 10, 250, 300);
    const near = dots(w, 0, 10, 1550, 300);
    applyCommand(w, warp());
    applyCommand(w, move(0, [...far, ...near], 1600, 400));
    for (const u of far) expect(w.via[slot(w, u)]).toBe(1);
    for (const u of near) expect(w.via[slot(w, u)]).toBe(0);
  });

  it('under Blood price a gate costs dots, so a faction with too few cannot afford it (review, #407)', () => {
    const w = field();
    w.factions[0].mods.bloodPrice = true;
    w.factions[0].energy = 0;
    expect(warpAfford(w, 0)).toBe(false);
    dots(w, 0, 40, 250, 300);
    expect(warpAfford(w, 0)).toBe(true);
  });

  it('takes enemies only by an order onto its ring, and they ride free', () => {
    const w = field();
    applyCommand(w, warp());
    const foes = dots(w, 2, 5, 300, 600);
    // an enemy order that would be shorter through it walks
    applyCommand(w, move(2, foes, 1600, 400));
    for (const u of foes) expect(w.via[slot(w, u)]).toBe(0);
    // onto the ring: through, then they hold where they come out
    applyCommand(w, move(2, foes, 305, 405));
    for (const u of foes) expect(w.via[slot(w, u)]).toBe(1);
    runTicks(w, 7 * TICK_HZ);
    for (const u of foes) expect(w.x[slot(w, u)]).toBeGreaterThan(1200);
    expect(gateOf(w, 0)!.left).toBe(WARP.capacity);
  });

  it('works both ways: an order onto the far ring comes back, and the team routes back when that is shorter', () => {
    const w = field();
    applyCommand(w, warp());
    const back = dots(w, 0, 5, 1250, 600);
    const ring = dots(w, 2, 5, 1250, 200);
    // the team: to the left, through b then out at a
    applyCommand(w, move(0, back, 100, 400));
    // an enemy: onto ring b, out at a
    applyCommand(w, move(2, ring, 1295, 395));
    for (const u of back) {
      const s = slot(w, u);
      expect(w.via[s]).toBe(-1);
      expect([w.ox[s], w.oy[s]]).toEqual([1300, 400]);
    }
    for (const u of ring) expect(w.via[slot(w, u)]).toBe(-1);
    runTicks(w, WARP.windup + 5 * TICK_HZ);
    for (const u of [...back, ...ring]) expect(w.x[slot(w, u)]).toBeLessThan(500);
    for (const u of back) expect([w.ox[slot(w, u)], w.oy[slot(w, u)]]).toEqual([100, 400]);
    // the team's dots count against its capacity, either way; enemies ride free
    expect(gateOf(w, 0)!.left).toBe(WARP.capacity - back.length);
  });

  it('an end never sits on its nest: a point on the nest puts it beside the nest, facing the other end (#452)', () => {
    const w = field();
    const n = w.nests[1];
    for (const [x, y] of [[1400, 400], [1405, 398]]) {
      const e = warpEnd(w, 0, x, y, 300, 400)!;
      expect(e.nest).toBe(1);
      expect(Math.hypot(e.x - n.x, e.y - n.y)).toBeGreaterThanOrEqual(n.r + WARP.ring);
      // just beside it, toward the other end at x 300
      expect(e.x).toBeLessThan(n.x - n.r);
      expect(Math.hypot(e.x - n.x, e.y - n.y)).toBeLessThan(n.r + WARP.ring + 10);
    }
    // just off the body: pushed out along the same line
    const e = warpEnd(w, 0, 1400, 400 + n.r + 2, 300, 400)!;
    expect(e.x).toBeCloseTo(1400);
    expect(e.y - n.y).toBeGreaterThanOrEqual(n.r + WARP.ring);
    // a cast aimed at both nests' centres opens off both
    expect(applyCommand(w, warp(0, 200, 400, 1400, 400))).toBeNull();
    const g = gateOf(w, 0)!;
    expect(g.ax - 200).toBeGreaterThanOrEqual(w.nests[0].r + WARP.ring);
    expect(1400 - g.bx).toBeGreaterThanOrEqual(n.r + WARP.ring);
  });

  it('the dots given with the cast go in, come out packed on the side away from the exit nest, and gather there (#452)', () => {
    const w = field();
    const q = dots(w, 0, 30, 300, 600);
    expect(applyCommand(w, { ...warp(), units: q } as Command)).toBeNull();
    for (const u of q) expect(w.via[slot(w, u)]).toBe(1);
    // as they come out: one side of the exit, close together
    const first: number[][] = [];
    runTicks(w, WARP.windup + 8 * TICK_HZ, {
      each: (v) => {
        for (const u of q) {
          const s = slot(v, u);
          if (!v.via[s] && first.length < q.length && !first.some((p) => p[2] === u)) first.push([v.x[s], v.y[s], u]);
        }
      },
    });
    expect(first).toHaveLength(q.length);
    // the exit is at x 1300, its nest at 1400: they come out to the left, clear of the ring
    for (const [x, y] of first) {
      expect(x).toBeLessThan(1300 - WARP.ring);
      expect(Math.abs(y - 400)).toBeLessThan(25);
    }
    // and gather round one spot, as a group ordered there would
    const ar = groupArrive(q.length);
    const cx = q.reduce((a, u) => a + w.x[slot(w, u)], 0) / q.length, cy = q.reduce((a, u) => a + w.y[slot(w, u)], 0) / q.length;
    for (const u of q) {
      const s = slot(w, u);
      expect([w.ox[s], w.oy[s]]).toEqual([w.ox[slot(w, q[0])], w.oy[slot(w, q[0])]]);
      expect(Math.hypot(w.x[s] - cx, w.y[s] - cy)).toBeLessThan(ar + 6);
    }
    expect(Math.hypot(cx - 1300, cy - 400)).toBeGreaterThan(WARP.ring + ar * 0.5);
  });

  it("dots that come out aren't drawn back in: they land outside the far ring, and an order onto its ring holds them there", () => {
    const w = field();
    applyCommand(w, warp());
    const q = dots(w, 0, 20, 300, 600);
    applyCommand(w, move(0, q, 305, 405));
    runTicks(w, WARP.windup + 5 * TICK_HZ);
    const at = q.map((u) => [w.x[slot(w, u)], w.y[slot(w, u)]]);
    for (const u of q) {
      const s = slot(w, u);
      expect(w.via[s]).toBe(0);
      expect(Math.hypot(w.x[s] - 1300, w.y[s] - 400)).toBeGreaterThan(WARP.ring);
      // holding where they came out, not walking onto ring b
      expect(Math.hypot(w.ox[s] - 1300, w.oy[s] - 400)).toBeGreaterThan(WARP.ring);
    }
    // the gate stays open, and they stay on this side
    runTicks(w, 5 * TICK_HZ);
    expect(gateOf(w, 0)).not.toBeNull();
    q.forEach((u, k) => expect(Math.hypot(w.x[slot(w, u)] - at[k][0], w.y[slot(w, u)] - at[k][1])).toBeLessThan(10));
    // an order to a spot beside the ring routes nobody back
    applyCommand(w, move(0, q, 1300, 470));
    for (const u of q) expect(w.via[slot(w, u)]).toBe(0);
  });

  it(`carries ${WARP.capacity} of the team at ${WARP.rate} a second, then closes; the rest stay put`, () => {
    const w = field();
    const many = dots(w, 0, 100, 300, 300);
    applyCommand(w, warp());
    applyCommand(w, move(0, many, 1600, 400));
    // only what it can carry is routed; the rest walk
    expect(many.filter((u) => w.via[slot(w, u)] === 1)).toHaveLength(WARP.capacity);
    // walk them into the ring before it opens
    runTicks(w, WARP.windup - 1);
    const passed: number[] = [];
    let open = true;
    runTicks(w, 20 * TICK_HZ, {
      each: (v) => {
        if (!v.gates.length) open = false;
        else if (open) passed.push(v.fx.filter((e) => e.type === 'warpPass').reduce((a, e) => a + e.r, 0));
        return !open;
      },
    });
    // a steady stream, no more a tick than the rate allows
    expect(Math.max(...passed)).toBe(Math.ceil(WARP.rate / TICK_HZ));
    const first = passed.slice(0, TICK_HZ * 2).reduce((a, b) => a + b, 0);
    expect(first).toBeGreaterThanOrEqual(WARP.rate * 2 - 1);
    expect(first).toBeLessThanOrEqual(WARP.rate * 2 + 1);
    expect(passed.reduce((a, b) => a + b, 0)).toBe(WARP.capacity);
    expect(w.gates).toHaveLength(0);
    expect(w.via.some((v) => v !== 0)).toBe(false);
  });

  it('closes early: an anchor lost or locked down, or its caster out; queued dots walk on to their order (review, #407)', () => {
    const lose = field();
    const q = dots(lose, 0, 5, 300, 420);
    applyCommand(lose, warp());
    applyCommand(lose, move(0, q, 1600, 400));
    runTicks(lose, 5);
    lose.nests[1].owner = 2;
    runTicks(lose, 1);
    expect(lose.gates).toHaveLength(0);
    expect(warpWait(lose, 0)).toBe(WARP.cooldown);
    for (const u of q) {
      const s = slot(lose, u);
      expect(lose.via[s]).toBe(0);
      expect([lose.ox[s], lose.oy[s]]).toEqual([1600, 400]);
      expect(lose.arrive[s]).toBeGreaterThan(4);
    }

    const lock = field();
    applyCommand(lock, warp());
    lock.nests[0].lockedUntil = lock.tick + 100;
    runTicks(lock, 1);
    expect(lock.gates).toHaveLength(0);

    const out = field();
    applyCommand(out, warp());
    out.factions[0].eliminated = true;
    runTicks(out, 1);
    expect(out.gates).toHaveLength(0);
  });

  it('a dot ordered onto the ring waits at the entry when the gate closes, rather than walking to the far exit', () => {
    const w = field();
    applyCommand(w, warp());
    // queued during the wind-up, so none have passed when the anchor is lost
    const q = dots(w, 0, 5, 300, 600);
    applyCommand(w, move(0, q, 305, 405));
    runTicks(w, 5);
    w.nests[1].owner = 2;
    runTicks(w, 1);
    expect(w.gates).toHaveLength(0);
    for (const u of q) {
      const s = slot(w, u);
      expect(w.via[s]).toBe(0);
      expect([w.ox[s], w.oy[s]]).toEqual([300, 400]);
    }
  });

  it('snapshots mid-transit and plays on the same', () => {
    const w = createWorld({ ...botMatch(3, 2, 'large'), players: botMatch(3, 2, 'large').players.map((p) => ({ ...p, human: true, bot: undefined })) });
    w.setTeam(1, 0);
    const home = w.nests.find((n) => n.owner === 0)!;
    const far = w.nests.find((n) => n.owner === 1)!;
    w.factions[0].energy = 100;
    expect(applyCommand(w, { t: 'warp', p: 0, x: home.x, y: home.y, tx: far.x, ty: far.y, units: [] })).toBeNull();
    const mine: number[] = [];
    for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === 0) mine.push(w.uid[i]);
    applyCommand(w, { t: 'move', p: 0, units: mine, x: far.x + 60, y: far.y, nest: -1 });
    expect(mine.some((u) => w.via[slot(w, u)])).toBe(true);
    runTicks(w, WARP.windup + 10);
    const snap = snapshotWorld(w);
    const copy = restoreWorld({ ...botMatch(3, 2, 'large'), players: botMatch(3, 2, 'large').players.map((p) => ({ ...p, human: true, bot: undefined })) }, snap);
    expect(fullHash(copy)).toBe(fullHash(w));
    runTicks(w, 3 * TICK_HZ);
    runTicks(copy, 3 * TICK_HZ);
    expect(fullHash(copy)).toBe(fullHash(w));
    expect(worldHash(copy)).toBe(worldHash(w));
  });

  it("leaves worldHash alone while no gate is up", () => {
    const w = field();
    const h = worldHash(w);
    w.warpReady[3] = 999;
    w.gateSeq = 9;
    w.warpOn = false;
    expect(worldHash(w)).toBe(h);
    w.warpOn = true;
    applyCommand(w, warp());
    w.factions[0].energy = 100;
    expect(worldHash(w)).not.toBe(h);
  });

  it('sanitizes: finite points only, clamped to the map', () => {
    const w = field();
    expect(sanitizeCommand(w, { t: 'warp', p: 0, x: NaN, y: 1, tx: 2, ty: 3 })).toBeNull();
    expect(sanitizeCommand(w, { t: 'warp', p: 0, x: 1, y: 1, tx: 2 })).toBeNull();
    expect(sanitizeCommand(w, { t: 'warp', p: 0, x: -5, y: 1, tx: 9999, ty: 3 })).toEqual({ t: 'warp', p: 0, x: 0, y: 1, tx: 2400, ty: 3, units: [] });
  });
});
