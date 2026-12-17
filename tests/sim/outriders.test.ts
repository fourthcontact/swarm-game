import { afterEach, describe, expect, it } from 'vitest';
import { Kind, NEUTRAL, OUTRIDERS } from '../../src/sim/constants';
import { createWorld } from '../../src/sim/setup';
import { decodeSnap, fullHash, restoreWorld, serializeWorld, snapshotWorld } from '../../src/sim/snapshot';
import { spawnUnit, type Nest, type World } from '../../src/sim/world';
import { arena, botMatch, nest, runTicks } from '../helpers';

// Outriders (#513): Raiders in a mixed group that is fighting peel off to an undefended nest.
const DEFAULTS = { ...OUTRIDERS };
afterEach(() => void Object.assign(OUTRIDERS, DEFAULTS));

/** Faction 0's group at (300, 300): `kinds` units, all on one order there; faction 1's Swarmers just ahead; an empty nest of `owner` at (520, 300). */
function scene(kinds: number[], owner = NEUTRAL): { w: World; raiders: number[]; n: Nest } {
  const w = arena(7, 900, 600);
  w.factions[NEUTRAL].active = true;
  const n = nest(w, owner, 520, 300, { spawnAcc: -1e9 });
  const raiders: number[] = [];
  kinds.forEach((k, j) => {
    const s = spawnUnit(w, 0, k, 290 + (j % 4) * 8, 280 + Math.floor(j / 4) * 8, 300, 300, 40);
    if (k === Kind.Swift) raiders.push(s);
  });
  // Tougher foes, so the fight lasts.
  for (let j = 0; j < 4; j++) w.hp[spawnUnit(w, 1, Kind.Dot, 340, 285 + j * 10, 340, 285 + j * 10, 1000)] = 40;
  return { w, raiders, n };
}

const mixed = [Kind.Dot, Kind.Dot, Kind.Dot, Kind.Dot, Kind.Tank, Kind.Swift, Kind.Swift, Kind.Swift];

describe('outriders (#513)', () => {
  it('is off by default: Raiders stay with their group, and nothing is saved', () => {
    const { w, raiders } = scene(mixed);
    runTicks(w, 60);
    for (const r of raiders) expect([w.outNest[r], w.ox[r], w.oy[r]]).toEqual([0, 300, 300]);
    expect(snapshotWorld(w).arrays.some(([k]) => k.startsWith('out'))).toBe(false);
  });

  it('Raiders of a mixed group that is fighting peel off to an empty nest, take it, and go back', () => {
    OUTRIDERS.on = true;
    const { w, raiders, n } = scene(mixed);
    runTicks(w, 30);
    for (const r of raiders) if (w.alive[r]) expect([w.outNest[r], w.ox[r], w.oy[r]]).toEqual([n.id + 1, n.x, n.y]);
    expect(snapshotWorld(w).arrays.some(([k]) => k === 'outNest')).toBe(true);
    // By uid: a Raider may die, and the captured nest's spawn may take its slot.
    const uids = raiders.map((r) => w.uid[r]);
    const live = () => raiders.filter((r, k) => w.alive[r] && w.uid[r] === uids[k]);
    let back = false;
    runTicks(w, 40 * 30, { each: (w) => (back = n.owner === 0 && live().every((r) => w.outNest[r] === 0)) });
    expect(back).toBe(true);
    expect(live().length).toBeGreaterThan(0);
    for (const r of live()) expect([w.outNest[r], w.ox[r], w.oy[r], w.arrive[r]]).toEqual([0, 300, 300, 40]);
  });

  it('a Raider-only order fights as usual', () => {
    OUTRIDERS.on = true;
    const { w, raiders } = scene([Kind.Swift, Kind.Swift, Kind.Swift, Kind.Swift]);
    runTicks(w, 60);
    for (const r of raiders) expect(w.outNest[r]).toBe(0);
  });

  it('leaves a defended nest alone, and a nest of its own side', () => {
    OUTRIDERS.on = true;
    const guarded = scene(mixed);
    spawnUnit(guarded.w, 1, Kind.Tank, 530, 300, 530, 300, 1000);
    runTicks(guarded.w, 60);
    for (const r of guarded.raiders) expect(guarded.w.outNest[r]).toBe(0);
    const own = scene(mixed, 0);
    runTicks(own.w, 60);
    for (const r of own.raiders) expect(own.w.outNest[r]).toBe(0);
  });

  it('the same order re-sent keeps them out; a new order brings them back', () => {
    OUTRIDERS.on = true;
    const { w, raiders, n } = scene(mixed);
    runTicks(w, 30);
    const out = raiders.filter((r) => w.alive[r] && w.outNest[r]);
    expect(out.length).toBeGreaterThan(0);
    // Re-sent as it was: set the order again, as a move command would.
    for (const r of out) (w.ox[r] = 300), (w.oy[r] = 300);
    runTicks(w, 1);
    for (const r of out) expect([w.outNest[r], w.ox[r]]).toEqual([n.id + 1, n.x]);
    for (const r of out) (w.ox[r] = 100), (w.oy[r] = 100);
    runTicks(w, 1);
    for (const r of out) expect([w.outNest[r], w.ox[r]]).toEqual([0, 100]);
  });

  it('bot match: bots\' Raiders peel off too, and a world restored mid-match plays on exactly like the original', () => {
    OUTRIDERS.on = true;
    const setup = botMatch(6, 4, 'medium');
    const orig = createWorld(setup);
    let peeled = 0;
    runTicks(orig, 4 * 60 * 30, { each: (w) => void (peeled += w.outNest.some((v, i) => v > 0 && w.alive[i] === 1) ? 1 : 0) });
    expect(peeled).toBeGreaterThan(0);
    const copy = restoreWorld(setup, decodeSnap(serializeWorld(orig)));
    expect(fullHash(copy)).toBe(fullHash(orig));
    runTicks(orig, 60 * 30);
    runTicks(copy, 60 * 30);
    expect(fullHash(copy)).toBe(fullHash(orig));
  });
});
