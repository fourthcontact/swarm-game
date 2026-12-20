import { afterEach, describe, expect, it } from 'vitest';
import { JOBS, Kind, SPEAR_SIEGE } from '../../src/sim/constants';
import { JOB_DOOR, JOB_MARCH, marchNest } from '../../src/sim/jobs';
import { siegeDrain } from '../../src/sim/nests';
import { createWorld } from '../../src/sim/setup';
import { ruleset } from '../../src/sim/rules';
import { decodeSnap, fullHash, restoreWorld, serializeWorld, snapshotWorld } from '../../src/sim/snapshot';
import { spawnUnit, type Nest, type World } from '../../src/sim/world';
import { arena, botMatch, nest, runTicks } from '../helpers';

// Unit jobs (#529): Doorstop (Shields) and Fire on the march (Spears), in mixed groups only.
const DEFAULTS = { ...JOBS };
const SIEGE = { ...SPEAR_SIEGE };
afterEach(() => {
  Object.assign(JOBS, DEFAULTS);
  Object.assign(SPEAR_SIEGE, SIEGE);
});

const { Dot, Tank, Lancer, Swift } = Kind;

/**
 * Faction 0's group at (300, 300), all on one order at (ox, oy); faction 1's
 * tough Swarmers just ahead, so the fight lasts; faction 1's nest at (480, 300),
 * whose ring is about 150 px from the group. Faction 0 also holds a nest at
 * (300, 300) for the hold case.
 */
function door(kinds: number[], o: { jobs?: boolean; ox?: number; oy?: number; foes?: number } = {}): { w: World; shields: number[]; n: Nest; mine: Nest } {
  const w = arena(11, 900, 600);
  w.rules.jobs = o.jobs ?? true;
  const n = nest(w, 1, 480, 300, { spawnAcc: -1e9 });
  const mine = nest(w, 0, 200, 500, { spawnAcc: -1e9 });
  const ox = o.ox ?? 300, oy = o.oy ?? 300;
  const shields: number[] = [];
  kinds.forEach((k, j) => {
    const s = spawnUnit(w, 0, k, 280 + (j % 5) * 9, 280 + Math.floor(j / 5) * 9, ox, oy, 40);
    if (k === Tank) shields.push(s);
  });
  for (let j = 0; j < (o.foes ?? 4); j++) w.hp[spawnUnit(w, 1, Dot, 345, 285 + j * 10, 345, 285 + j * 10, 1000)] = 60;
  return { w, shields, n, mine };
}

const mixed = [Dot, Dot, Dot, Dot, Lancer, Lancer, Tank, Tank, Tank, Tank, Tank, Tank];
const onRing = (w: World, n: Nest) => (i: number) => w.outNest[i] === n.id + 1;

describe('Doorstop (#529)', () => {
  it('off by the rule: no Shield leaves and nothing is saved', () => {
    const { w, shields } = door(mixed, { jobs: false });
    runTicks(w, 60);
    for (const s of shields) expect([w.outNest[s], w.job[s], w.ox[s]]).toEqual([0, 0, 300]);
    expect(snapshotWorld(w).arrays.some(([k]) => k === 'job' || k === 'outNest')).toBe(false);
  });

  it('spare Shields of a mixed group fighting near an enemy nest stand on its ring, and it stops spawning', () => {
    const { w, shields, n } = door(mixed);
    let contested = false;
    runTicks(w, 8 * 30, { each: (w) => void (contested ||= n.contested) });
    const out = shields.filter(onRing(w, n));
    expect(out.length).toBe(JOBS.doorMax);
    for (const s of out) expect([w.ox[s], w.oy[s], w.job[s] >= JOB_DOOR]).toEqual([n.x, n.y, true]);
    expect(contested).toBe(true);
    // The front row's first three stay in the line.
    expect(shields.filter((s) => !w.outNest[s]).length).toBe(3);
  });

  it('keeps the front row: with three Shields, none leaves', () => {
    const { w, shields } = door([Dot, Dot, Dot, Dot, Lancer, Tank, Tank, Tank]);
    runTicks(w, 120);
    for (const s of shields) expect(w.outNest[s]).toBe(0);
  });

  it('needs a second type doing the killing: Shields alone, or with Raiders only, stay', () => {
    for (const kinds of [[Tank, Tank, Tank, Tank, Tank, Tank], [Swift, Swift, Tank, Tank, Tank, Tank, Tank, Tank]]) {
      const { w, shields } = door(kinds);
      runTicks(w, 120);
      for (const s of shields) expect(w.outNest[s]).toBe(0);
    }
  });

  it('an order onto your own nest is a hold: no Doorstop', () => {
    const { w, shields } = door(mixed, { ox: 200, oy: 500 });
    runTicks(w, 120);
    for (const s of shields) expect(w.job[s]).toBe(0);
  });

  it('not onto the nest the group is sent to: its Shields go there anyway', () => {
    const { w, shields } = door(mixed, { ox: 480, oy: 300 });
    runTicks(w, 120);
    for (const s of shields) expect(w.job[s]).toBe(0);
  });

  it('the Shields rejoin once the fight is over', () => {
    const { w, shields, n } = door(mixed);
    runTicks(w, 6 * 30);
    const out = shields.filter(onRing(w, n));
    expect(out.length).toBeGreaterThan(0);
    // The foes fall: the group stops fighting, and the Shields go back to their order.
    for (let i = 0; i < w.n; i++) if (w.owner[i] === 1) w.hp[i] = 0.01;
    runTicks(w, 6 * 30);
    for (const s of out) if (w.alive[s]) expect([w.outNest[s], w.job[s], w.ox[s], w.oy[s], w.arrive[s]]).toEqual([0, 0, 300, 300, 40]);
  });

  it('a new order ends it; the same order re-sent keeps it', () => {
    const { w, shields, n } = door(mixed);
    runTicks(w, 6 * 30);
    const [s, t] = shields.filter(onRing(w, n));
    // Re-sent: the same point.
    w.ox[s] = 300;
    w.oy[s] = 300;
    // New: elsewhere.
    w.ox[t] = 100;
    w.oy[t] = 100;
    runTicks(w, 1);
    expect([w.outNest[s], w.ox[s]]).toEqual([n.id + 1, n.x]);
    expect([w.outNest[t], w.job[t], w.ox[t]]).toEqual([0, 0, 100]);
  });

  it("bot match: bots' units take both jobs, and a world restored mid-match plays on exactly like the original", () => {
    const setup = { ...botMatch(6, 4, 'medium'), rules: { ...ruleset('tactical'), jobs: true } };
    const orig = createWorld(setup);
    let doors = 0, marches = 0;
    runTicks(orig, 5 * 60 * 30, {
      each: (w) => {
        for (let i = 0; i < w.n; i++) {
          if (!w.alive[i]) continue;
          if (w.job[i] === JOB_MARCH) marches++;
          else if (w.job[i] && w.kind[i] === Tank) doors++;
        }
      },
    });
    expect(doors).toBeGreaterThan(0);
    expect(marches).toBeGreaterThan(0);
    const copy = restoreWorld(setup, decodeSnap(serializeWorld(orig)));
    expect(fullHash(copy)).toBe(fullHash(orig));
    runTicks(orig, 60 * 30);
    runTicks(copy, 60 * 30);
    expect(fullHash(copy)).toBe(fullHash(orig));
  });
});

/**
 * Faction 0's Spear marching along y = 112 from x = 330 to (570, 112), past
 * faction 1's nest at (400, 200): 88 px from its centre at the nearest, past
 * plain siege reach (52 + 26 = 78) but within the march reach (98). `mates` go
 * with it on the same order.
 */
function march(mates: number[], o: { jobs?: boolean; ox?: number; oy?: number } = {}): { w: World; spear: number; n: Nest } {
  SPEAR_SIEGE.drain = 0.04;
  const w = arena(5, 800, 400);
  w.rules.jobs = o.jobs ?? true;
  const n = nest(w, 1, 400, 200, { spawnAcc: -1e9 });
  nest(w, 0, 700, 112, { spawnAcc: -1e9 });
  const ox = o.ox ?? 570, oy = o.oy ?? 112;
  const spear = spawnUnit(w, 0, Lancer, 330, 112, ox, oy, 10);
  mates.forEach((k, j) => spawnUnit(w, 0, k, 322 - j * 8, 100, ox, oy, 10));
  return { w, spear, n };
}

describe('Fire on the march (#529)', () => {
  it('a marching Spear of a mixed group fires on a nest just past its range, at part of the drain', () => {
    const { w, spear, n } = march([Dot, Dot]);
    // The nest recovers once the Spear has passed, so watch the lowest control.
    let fired = 0, low = 1;
    runTicks(w, 8 * 30, { each: (w) => void ((fired += marchNest(w, spear) >= 0 ? 1 : 0), (low = Math.min(low, n.control))) });
    expect(fired).toBeGreaterThan(0);
    expect(low).toBeLessThan(1);
    // Never more than a share of what standing siege drains in the same ticks.
    expect(1 - low).toBeLessThanOrEqual(fired * siegeDrain(n) * JOBS.marchDrain + 1e-9);
  });

  it('never slows the Spear', () => {
    const on = march([Dot, Dot]), off = march([Dot, Dot], { jobs: false });
    runTicks(on.w, 5 * 30);
    runTicks(off.w, 5 * 30);
    expect([on.w.x[on.spear], on.w.y[on.spear]]).toEqual([off.w.x[off.spear], off.w.y[off.spear]]);
    expect(off.n.control).toBe(1);
  });

  it('a Spear-only group keeps plain siege: out of plain range, nothing', () => {
    const { w, spear, n } = march([Lancer]);
    runTicks(w, 8 * 30, { each: (w) => void expect(w.job[spear]).not.toBe(JOB_MARCH) });
    expect(n.control).toBe(1);
  });

  it('a Spear sent onto its own nest is holding: no job', () => {
    const { w, spear, n } = march([Dot, Dot], { ox: 700, oy: 112 });
    runTicks(w, 8 * 30);
    expect(w.job[spear]).toBe(0);
    expect(n.control).toBe(1);
  });
});
