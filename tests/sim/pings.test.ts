import { describe, expect, it } from 'vitest';
import { applyCommand, type Command } from '../../src/sim/commands';
import { Kind, OPENING_TICKS, TICK_HZ } from '../../src/sim/constants';
import { PING, PING_KINDS, pingWait, pingsFor } from '../../src/sim/pings';
import { sanitizeCommand } from '../../src/sim/sanitize';
import { fullHash, restoreWorld, snapshotWorld } from '../../src/sim/snapshot';
import { createWorld } from '../../src/sim/setup';
import { step } from '../../src/sim/step';
import { worldHash } from '../../src/sim/hash';
import { removeUnit, spawnUnit, World } from '../../src/sim/world';
import { arena, botMatch, nest, runTicks } from '../helpers';

/** Factions 0 and 1 on team 0, faction 2 on team 1. Past the opening. */
function teams(): World {
  const w = arena(1, 1200, 800);
  w.factions[2].active = true;
  w.setTeam(1, 0);
  w.setTeam(2, 1);
  // a nest each, far off and idle, so nobody is knocked out
  for (const f of [0, 1, 2]) nest(w, f, 100 + f * 400, 760, { spawnAcc: -1e9 });
  return w;
}

const ping = (p: number, k = 0, x = 100, y = 100, nest = -1, unit = 0): Command => ({ t: 'ping', p, k, x, y, nest, unit });

describe('map pings (#402)', () => {
  it('a ping lands where it was put, for its team only', () => {
    const w = teams();
    expect(applyCommand(w, ping(0, PING_KINDS.indexOf('attack'), 300, 200))).toBeNull();
    expect(w.pings).toHaveLength(1);
    expect(w.pings[0]).toMatchObject({ p: 0, k: 2, x: 300, y: 200, nest: -1, unit: 0, t0: 0 });
    expect(pingsFor(w, 0)).toHaveLength(1);
    expect(pingsFor(w, 1)).toHaveLength(1); // an ally
    expect(pingsFor(w, 2)).toHaveLength(0); // an enemy
    expect(pingsFor(w, -1)).toHaveLength(0);
  });

  it('expires: a plain ping sooner than a flag', () => {
    const w = teams();
    applyCommand(w, ping(0, 0));
    applyCommand(w, ping(0, 1));
    runTicks(w, PING.pingSecs * TICK_HZ);
    expect(w.pings.map((g) => g.k)).toEqual([1]);
    runTicks(w, (PING.flagSecs - PING.pingSecs) * TICK_HZ);
    expect(w.pings).toHaveLength(0);
  });

  it('limits spam: a burst, then one per interval', () => {
    const w = teams();
    for (let k = 0; k < PING.burst; k++) expect(applyCommand(w, ping(0, 0, 100 + k))).toBeNull();
    expect(applyCommand(w, ping(0))).toBe('needless');
    expect(pingWait(w, 0)).toBe(PING.every * TICK_HZ);
    // another player's budget is their own
    expect(applyCommand(w, ping(1))).toBeNull();
    runTicks(w, PING.every * TICK_HZ - 1);
    expect(applyCommand(w, ping(0))).toBe('needless');
    runTicks(w, 1);
    expect(applyCommand(w, ping(0))).toBeNull();
    expect(applyCommand(w, ping(0))).toBe('needless');
  });

  it('keeps at most PING.live flags per player: a new one replaces the oldest', () => {
    const w = teams();
    const ids: number[] = [];
    for (let k = 0; k < PING.live + 2; k++) {
      runTicks(w, PING.every * TICK_HZ);
      applyCommand(w, ping(0, 1, 100 + k * 10));
      ids.push(w.pings[w.pings.length - 1].id);
    }
    expect(w.pings.map((g) => g.id)).toEqual(ids.slice(-PING.live));
  });

  it('a flag on a nest sits on it and clears when the nest changes hands', () => {
    const w = teams();
    const n = nest(w, 2, 600, 400, { spawnAcc: -1e9 });
    applyCommand(w, ping(0, 2, 610, 390, n.id));
    expect(w.pings[0]).toMatchObject({ x: 600, y: 400, nest: n.id, nestOwner: 2 });
    runTicks(w, 5);
    expect(w.pings).toHaveLength(1);
    n.owner = 0;
    runTicks(w, 1);
    expect(w.pings).toHaveLength(0);
  });

  it('a flag on a unit follows it, and stays where it fell', () => {
    const w = teams();
    const s = spawnUnit(w, 2, Kind.Dot, 500, 500, 800, 500, 4);
    applyCommand(w, ping(0, 2, 0, 0, -1, w.uid[s]));
    expect(w.pings[0]).toMatchObject({ x: 500, y: 500 });
    runTicks(w, 20);
    expect(w.pings[0].x).toBeCloseTo(w.x[s]);
    expect(w.x[s]).toBeGreaterThan(510);
    const lastX = w.x[s];
    removeUnit(w, s);
    runTicks(w, 3);
    expect(w.pings[0].unit).toBe(0);
    expect(w.pings[0].x).toBeGreaterThanOrEqual(lastX);
  });

  it('a flag following a unit has no nest to clear with', () => {
    const w = teams();
    const n = nest(w, 2, 600, 400, { spawnAcc: -1e9 });
    const s = spawnUnit(w, 2, Kind.Dot, 100, 500, 100, 500, 4);
    applyCommand(w, ping(0, 2, 0, 0, n.id, w.uid[s]));
    expect(w.pings[0]).toMatchObject({ x: 100, y: 500, nest: -1, unit: w.uid[s] });
    n.owner = 0;
    runTicks(w, 1);
    expect(w.pings).toHaveLength(1);
  });

  it('a dead unit, or a uid nobody has, is not followed', () => {
    const w = teams();
    applyCommand(w, ping(0, 0, 50, 60, -1, 9999));
    expect(w.pings[0]).toMatchObject({ x: 50, y: 60, unit: 0 });
  });

  it('a player who is out keeps their flags and can still ping (#406)', () => {
    const w = teams();
    applyCommand(w, ping(0, 1));
    w.factions[0].eliminated = true;
    runTicks(w, 1);
    expect(w.pings).toHaveLength(1);
    expect(applyCommand(w, ping(0))).toBeNull();
  });

  it('sanitizes what comes off the wire', () => {
    const w = teams();
    expect(sanitizeCommand(w, { t: 'ping', p: 0, k: 99, x: 1, y: 1, nest: -1, unit: 0 })).toBeNull();
    expect(sanitizeCommand(w, { t: 'ping', p: 0, k: 1.5, x: 1, y: 1 })).toBeNull();
    expect(sanitizeCommand(w, { t: 'ping', p: 0, k: 1, x: NaN, y: 1 })).toBeNull();
    expect(sanitizeCommand(w, { t: 'ping', p: 0, k: 1, x: -50, y: 1e9, nest: 99, unit: -3 })).toEqual({ t: 'ping', p: 0, k: 1, x: 0, y: 800, nest: -1, unit: 0 });
  });

  it('is in the snapshot and fullHash, but not in worldHash (recordings keep their hashes)', () => {
    const setup = botMatch(7, 2, 'small');
    const w = createWorld(setup);
    runTicks(w, w.opening + 2);
    const before = worldHash(w), full = fullHash(w);
    step(w, [ping(0, 3, 200, 200)]);
    const ref = createWorld(setup);
    runTicks(ref, ref.opening + 2);
    step(ref, []);
    expect(worldHash(w)).toBe(worldHash(ref));
    expect(fullHash(w)).not.toBe(fullHash(ref));
    expect(before).not.toBe(worldHash(w)); // (the tick moved on)
    expect(full).not.toBe(fullHash(w));
    const back = restoreWorld(setup, snapshotWorld(w));
    expect(back.pings).toEqual(w.pings);
    expect(Array.from(back.pingTat)).toEqual(Array.from(w.pingTat));
    expect(fullHash(back)).toBe(fullHash(w));
  });

  it('pings during the opening do nothing', () => {
    const setup = botMatch(7, 2, 'small');
    const w = createWorld({ ...setup, opening: OPENING_TICKS });
    step(w, [ping(0)]);
    expect(w.pings).toHaveLength(0);
  });
});
