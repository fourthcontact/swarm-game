import { describe, expect, it } from 'vitest';
import { Proxy, type ProxyOptions } from '../../src/proxy/proxy';
import type { Command } from '../../src/sim/commands';
import { TICK_HZ } from '../../src/sim/constants';
import { worldHash } from '../../src/sim/hash';
import { createWorld, type MatchSetup } from '../../src/sim/setup';
import { step } from '../../src/sim/step';
import type { World } from '../../src/sim/world';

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
    expect([w.tick, worldHash(w), cmds]).toEqual([4170, 1159698614, 869159190]);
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
