import { describe, expect, it } from 'vitest';
import { Proxy, knobsFor, EXPERT, WARD_BLOB } from '../../src/proxy/proxy';
import type { Command } from '../../src/sim/commands';
import { Kind, NEUTRAL, TICK_HZ } from '../../src/sim/constants';
import { worldHash } from '../../src/sim/hash';
import { createWorld, type MatchSetup } from '../../src/sim/setup';
import { step } from '../../src/sim/step';
import type { World } from '../../src/sim/world';
import { nest } from '../helpers';
import { arena, units } from './heartArena';

const setup = (): MatchSetup => ({
  seed: 1, // a typical map: the proxy, not the layout, is under test
  size: 'small',
  players: [
    { faction: 0, team: 0, human: true },
    { faction: 1, team: 1, human: false, bot: { difficulty: 1, personality: 'expander' } },
  ],
});

/** A minute of the proxy against a Normal bot. */
function minute(skill = 1) {
  const w = createWorld(setup());
  const p = new Proxy(0, { skill });
  const kinds = new Set<string>();
  let second = -1;
  while (w.tick < 60 * TICK_HZ && !w.over) {
    const cmds = p.think(w);
    for (const c of cmds) {
      kinds.add(c.t);
      expect(c.p).toBe(0);
      if ('units' in c) expect(c.units.length).toBeGreaterThan(0);
    }
    step(w, cmds);
    if (second < 0 && w.nests.filter((n) => n.owner === 0).length >= 2) second = w.tick;
  }
  return { w, kinds, second };
}

describe('human proxy (#29, #37)', () => {
  it('decides once per period even when ticks are skipped or repeated (a net client catching up)', () => {
    // how often the once-a-second power decision runs, calling think every `stride` ticks (`twice`: two calls each time)
    const powers = (stride: number, twice = false) => {
      const w = createWorld(setup());
      let calls = 0;
      class Counting extends Proxy {
        protected override powers(...a: Parameters<Proxy['powers']>): void {
          calls++;
          super.powers(...a);
        }
      }
      const p = new Counting(0, { skill: 1 });
      while (w.tick < 10 * TICK_HZ) {
        p.think(w);
        if (twice) p.think(w);
        for (let k = 0; k < stride; k++) step(w, []);
      }
      return calls;
    };
    const every = powers(1);
    expect(every).toBe(10); // ticks 0, 30, ..., 270: every stride below passes each of them
    expect(powers(1, true)).toBe(every);
    expect(powers(7)).toBe(every);
    expect(powers(8, true)).toBe(every);
  });

  // Hard bots open the same way: botgame.test.ts (#28).
  it('expands like the recordings: a second nest inside the first 30 s, more by a minute', () => {
    const { w, kinds, second } = minute();
    expect(second).toBeGreaterThan(0);
    expect(second).toBeLessThan(30 * TICK_HZ);
    expect(w.nests.filter((n) => n.owner === 0).length).toBeGreaterThanOrEqual(3);
    expect(kinds.has('move')).toBe(true);
    expect(kinds.has('rally')).toBe(true);
  });

  it('is deterministic', () => {
    expect(worldHash(minute().w)).toBe(worldHash(minute().w));
  });

  it('skill 1 is the expert; lower skill is slower and more timid', () => {
    expect(knobsFor(1)).toEqual(EXPERT);
    const low = knobsFor(0);
    expect(low.react).toBeGreaterThan(EXPERT.react);
    expect(low.margin).toBeGreaterThan(EXPERT.margin);
    expect(low.straggle).toBeGreaterThan(0);
  });
});

// The proxy against the Bloom's heart (#252): wards first, with its nests
// rallying there, but never a ward too well held for its blob.
describe("the proxy and the heart's wards (#252)", () => {
  /** Six seconds of the proxy's commands. */
  const proxyOrders = (w: World) => {
    const proxy = new Proxy(0, { skill: 1 });
    const out: Command[] = [];
    // One step first, so the spatial grid holds the units.
    step(w, []);
    for (let t = 0; t < 6 * TICK_HZ; t++) {
      const cmds = proxy.think(w);
      out.push(...cmds);
      step(w, cmds);
    }
    return out;
  };
  const wardOrders = (w: World) => {
    const out = proxyOrders(w);
    const wards = new Set(w.heart!.nests);
    return { moves: out.filter((c) => c.t === 'move' && wards.has(c.nest)), rallies: out.filter((c) => c.t === 'rally') };
  };
  it('the proxy marches on the nearest ward and rallies its nests there', () => {
    const w = arena();
    units(w, 0, Kind.Dot, WARD_BLOB + 5, 160, 160);
    const { moves, rallies } = wardOrders(w);
    expect(moves.length).toBeGreaterThan(0);
    const first = moves[0] as Extract<Command, { t: 'move' }>;
    expect(first.nest).toBe(0);
    expect(rallies.some((c) => c.t === 'rally' && c.x === w.nests[0].x && c.y === w.nests[0].y)).toBe(true);
  });
  it('the proxy marches on the ward nearest on foot, not as the crow flies', () => {
    // A wall from the top edge down past the west ward: walking to it from the
    // north-west means going round the bottom, past the east ward's distance.
    const wall = [{ x1: 330, y1: 0, x2: 330, y2: 820, r: 12 }, { x1: 330, y1: 820, x2: 470, y2: 820, r: 12 }, { x1: 470, y1: 820, x2: 470, y2: 380, r: 12 }];
    const w = arena('heart', 0, { walls: wall, fields: [], crystals: [] });
    units(w, 0, Kind.Dot, WARD_BLOB + 5, 160, 160);
    const crow = (id: number) => Math.hypot(w.nests[id].x - 170, w.nests[id].y - 180);
    expect(crow(0)).toBeLessThan(crow(1));
    const first = wardOrders(w).moves[0] as Extract<Command, { t: 'move' }>;
    expect(first.nest).toBe(1);
  });
  it('the proxy stays on a ward it is fighting for while it still outweighs it', () => {
    const w = arena();
    const id = w.heart!.nests[0];
    // Garrison enough that a fresh 60 wouldn't start (60 < def × margin + 3), but does outweigh it.
    units(w, NEUTRAL, Kind.Dot, 52, w.nests[id].x - 14, w.nests[id].y - 30);
    units(w, NEUTRAL, Kind.Tank, 60, w.nests[1].x - 14, w.nests[1].y - 30);
    units(w, 0, Kind.Dot, 60, 160, 160);
    step(w, []);
    const fresh = new Proxy(0, { skill: 1 });
    expect(fresh.nearestWard(w, 170, 180, 60)).toBe(null);
    // The same blob, already committed to that ward.
    expect(fresh.nearestWard(w, 170, 180, 60, id)).toBe(w.nests[id]);
  });
  it("the proxy leaves a ward it can't take", () => {
    const w = arena();
    for (const id of w.heart!.nests) units(w, NEUTRAL, Kind.Tank, 40, w.nests[id].x - 14, w.nests[id].y - 30);
    units(w, 0, Kind.Dot, WARD_BLOB + 5, 160, 160);
    expect(wardOrders(w).moves).toEqual([]);
  });
  // #274: at 45 a big starting army dove at a ward before it expanded, and
  // in the army probe a bigger army won less often. Under WARD_BLOB it takes
  // the open nest beside it first; past it, it marches on the nearest ward.
  it('the proxy expands before it marches on the wards, until its blob passes WARD_BLOB', () => {
    const firstGoal = (n: number) => {
      const w = arena();
      // A plain neutral nest (not a ward: the heart has already picked them) near the proxy.
      nest(w, NEUTRAL, 330, 160);
      units(w, 0, Kind.Dot, n, 160, 160);
      const first = proxyOrders(w).find((c) => c.t === 'move') as Extract<Command, { t: 'move' }>;
      return first.nest;
    };
    expect(firstGoal(WARD_BLOB - 15)).toBe(4);
    expect(firstGoal(WARD_BLOB + 5)).toBe(0);
  });
});
