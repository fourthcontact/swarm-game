import { describe, expect, it } from 'vitest';
import { Proxy, type ProxyOptions } from '../../src/proxy/proxy';
import type { Command } from '../../src/sim/commands';
import { Kind, NEUTRAL, TICK_HZ } from '../../src/sim/constants';
import { worldHash } from '../../src/sim/hash';
import { createWorld, type MatchSetup } from '../../src/sim/setup';
import { step } from '../../src/sim/step';
import type { World } from '../../src/sim/world';
import { arena, nest } from '../helpers';
import { units } from './heartArena';
import { largestGroup } from '../../scripts/probes/proxy-match';

const fnv = (s: string, h = 0x811c9dc5) => {
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h;
};

/** `secs` of a match where each listed seat is a proxy; returns the world and a hash of every command issued. */
function play(setup: MatchSetup, seats: [number, ProxyOptions][], secs: number): { w: World; cmds: number; orders: Command[] } {
  const w = createWorld(setup);
  const proxies = seats.map(([f, o]) => new Proxy(f, o));
  let h = 0x811c9dc5;
  const orders: Command[] = [];
  while (w.tick < secs * TICK_HZ && !w.over) {
    const cmds = proxies.flatMap((p) => p.think(w));
    for (const c of cmds) (h = fnv(JSON.stringify(c), h)), orders.push(c);
    step(w, cmds);
    w.fx = [];
    w.deaths = [];
  }
  return { w, cmds: h, orders };
}

const vsBot = (seed: number): MatchSetup => ({
  seed,
  size: 'medium',
  players: [
    { faction: 0, team: 0, human: true },
    { faction: 1, team: 1, human: false, bot: { difficulty: 3, personality: 'turtler' } },
  ],
});
const mirror = (seed: number, size: MatchSetup['size'] = 'small'): MatchSetup => ({
  seed,
  size,
  players: [
    { faction: 0, team: 0, human: true },
    { faction: 1, team: 1, human: true },
  ],
});

// The default proxy is what campaign rewards and scripts/balance/ are calibrated
// against, so the plan knobs (#457) must leave it exactly as it was. These hashes
// were taken before the knobs existed; a change here changes every proxy result.
describe('the default proxy is unchanged by the plan knobs (#457)', () => {
  it('against a Brutal bot', () => {
    const { w, cmds } = play(vsBot(33), [[0, { skill: 1 }]], 300);
    // Retaken when Brutal bots took up the blob plan (#487): the bot changed, not the proxy.
    expect([w.tick, worldHash(w), cmds]).toEqual([5085, 3535335622, 2179377162]);
  });
  it('against itself, one side at skill 0.5', () => {
    const { w, cmds } = play(mirror(32), [[0, { skill: 1 }], [1, { skill: 0.5 }]], 300);
    expect([w.tick, worldHash(w), cmds]).toEqual([7395, 3060957355, 1543913657]);
  });
  it('against itself on a medium map', () => {
    const { w, cmds } = play(mirror(34, 'medium'), [[0, {}], [1, {}]], 300);
    expect([w.tick, worldHash(w), cmds]).toEqual([3450, 1948030081, 3822247010]);
  });
});

/** `secs` of the proxy's orders on a hand-built field, with nothing else giving orders. */
function orders(w: World, o: ProxyOptions, secs = 6): Extract<Command, { t: 'move' }>[] {
  const p = new Proxy(0, o);
  const out: Command[] = [];
  step(w, []); // so the spatial grid holds the units
  for (let t = 0; t < secs * TICK_HZ; t++) {
    const cmds = p.think(w);
    out.push(...cmds);
    step(w, cmds);
  }
  return out.filter((c): c is Extract<Command, { t: 'move' }> => c.t === 'move');
}

describe('proxy plans (#457)', () => {
  /** Our nest on the left, two open neutrals to its right, and a blob of 40. */
  const fork = () => {
    const w = arena(1, 1400, 900);
    w.endless = true; // no one is eliminated: faction 1 has nothing here
    nest(w, 0, 200, 450, { capital: true, spawnAcc: -1e9 }); // no spawns: the blob stays 40
    nest(w, NEUTRAL, 520, 200);
    nest(w, NEUTRAL, 520, 700);
    units(w, 0, Kind.Dot, 40, 230, 440);
    return w;
  };
  const goals = (ms: Extract<Command, { t: 'move' }>[]) => new Set(ms.map((m) => m.nest));

  it('one blob by default: every move goes to the same nest first', () => {
    const first = orders(fork(), {}, 2);
    expect(goals(first).size).toBe(1);
  });

  it('split: a second group, about the given share of the army, takes another nest', () => {
    const ms = orders(fork(), { knobs: { split: 0.5 } }, 2);
    expect(goals(ms)).toEqual(new Set([1, 2]));
    const to = (id: number) => new Set(ms.filter((m) => m.nest === id).flatMap((m) => m.units));
    const [a, b] = [to(1), to(2)];
    for (const u of a) expect(b.has(u)).toBe(false);
    expect(Math.min(a.size, b.size)).toBeGreaterThanOrEqual(12);
  });

  /** Our nest and blob, an enemy army too big to push, and the enemy's nest far from that army. */
  const raidable = () => {
    const w = arena(2, 1600, 900);
    w.endless = true;
    // A capital that never spawns, so the army (and the detachment's share of it) stays put.
    nest(w, 0, 200, 450, { capital: true, spawnAcc: -1e9 });
    nest(w, 1, 1300, 150);
    // Open neutrals on our side, so the enemy is far from a domination win.
    for (const [x, y] of [[200, 120], [200, 780], [600, 120], [600, 780]]) nest(w, NEUTRAL, x, y);
    units(w, 0, Kind.Dot, 30, 230, 440);
    units(w, 0, Kind.Swift, 8, 230, 500);
    // The enemy army waits in the open, away from its nest: more than ours, so the blob won't push.
    units(w, 1, Kind.Dot, 60, 1300, 720);
    return w;
  };

  it('no raids by default: the blob, outweighed, never heads for an enemy nest', () => {
    const ms = orders(raidable(), {});
    expect(ms.filter((m) => m.nest === 1)).toEqual([]);
  });

  it('raid: a detachment, Raiders first, goes for the enemy nest the enemy army left', () => {
    const w = raidable();
    const ms = orders(w, { knobs: { raid: 0.2 } });
    const raids = ms.filter((m) => m.nest === 1);
    expect(raids.length).toBeGreaterThan(0);
    expect(new Set(raids.map((m) => m.nest))).toEqual(new Set([1]));
    const sent = new Set(raids.flatMap((m) => m.units));
    expect(sent.size).toBe(Math.round(38 * 0.2));
    const kind = new Map<number, number>();
    for (let i = 0; i < w.n; i++) kind.set(w.uid[i], w.kind[i]);
    for (const u of sent) expect(kind.get(u)).toBe(Kind.Swift);
  });

  it('raid: when the enemy army comes back to the raided nest, the detachment rejoins the blob', () => {
    const w = raidable();
    const p = new Proxy(0, { knobs: { raid: 0.2 } });
    const moves: Extract<Command, { t: 'move' }>[] = [];
    const run = (secs: number) => {
      for (let t = 0; t < secs * TICK_HZ; t++) {
        const cmds = p.think(w);
        for (const c of cmds) if (c.t === 'move') moves.push(c);
        step(w, cmds);
      }
    };
    step(w, []);
    run(3);
    const raid = moves.find((m) => m.nest === 1)!;
    expect(raid).toBeDefined();
    // The enemy army walks home to the raided nest: too much for the raid.
    for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === 1) (w.x[i] = 1300 + (i % 8) * 6), (w.y[i] = 190 + Math.floor(i / 8) % 8 * 6);
    const at = moves.length;
    run(3);
    const back = moves.slice(at).find((m) => m.nest !== 1 && raid.units.every((u) => m.units.includes(u)));
    expect(back).toBeDefined();
  });

  it('hesitate: the blob waits for that many more dots before it takes a neutral nest', () => {
    const neutral = (ms: Extract<Command, { t: 'move' }>[]) => ms.filter((m) => m.nest === 1 || m.nest === 2);
    // A neutral with no guards needs 3 dots (margin × 0 + 3); with hesitate, 3 more than hesitate.
    expect(neutral(orders(fork(), { knobs: { hesitate: 37 } }, 2)).length).toBeGreaterThan(0);
    expect(neutral(orders(fork(), { knobs: { hesitate: 38 } }, 2))).toEqual([]);
    // Grown by enough dots, it goes.
    const w = fork();
    units(w, 0, Kind.Dot, 10, 230, 470);
    expect(neutral(orders(w, { knobs: { hesitate: 38 } }, 2)).length).toBeGreaterThan(0);
  });
});

// plan-probe's detachment size (#457): units in touching 40 px cells are one detachment.
describe('largestGroup', () => {
  it('counts the biggest clump of a faction, not its whole army or other factions', () => {
    const w = arena(3, 1200, 800);
    units(w, 0, Kind.Dot, 30, 100, 100);
    units(w, 0, Kind.Dot, 50, 700, 500);
    units(w, 1, Kind.Dot, 90, 720, 520);
    expect(largestGroup(w, 0)).toBe(50);
    expect(largestGroup(w, 1)).toBe(90);
  });
});
