// The campaign finale, for the heart-finale suites. Its matches take seconds
// each, so they're split across files that vitest runs at once (CI speed).
import { nodeSetup } from '../../src/campaign/battle';
import { newRun, type RunState } from '../../src/campaign/run';
import { TICK_HZ } from '../../src/sim/constants';
import { createWorld, type MatchSetup } from '../../src/sim/setup';
import { Proxy } from '../../src/proxy/proxy';
import { runTicks } from '../helpers';

/** The finale of a fresh run, with `strength` nodes swallowed and every brood at 16. */
export function finale(seed: number, strength: number): { run: RunState; setup: MatchSetup } {
  const run = newRun(`finale-${seed}`, 0, 'swarm', 0);
  run.swallowed = run.nodes.filter((n) => n.kind !== 'start' && n.kind !== 'finale').slice(0, strength).map((n) => n.id);
  for (const b of run.broods) b.size = 16;
  return { run, setup: nodeSetup(run, run.heart, run.broods.map((b) => b.id)) };
}

/**
 * A sanity check, not tuning (#68): the first of 16 seeds on which the human
 * proxy, in the real finale (rivals and warlords and all), kills the heart, or
 * undefined. Strong hearts are rarely beaten (about 3 seeds in 20 at strength
 * 10), hence the long seed list. `first` is tried first: the seed it was last
 * beaten on, so a passing run plays one match, not every losing seed before it (#355).
 */
export function heartBeatenOn(strength: number, first = 0): number | undefined {
  return [first, ...Array.from({ length: 16 }, (_, k) => k).filter((k) => k !== first)].find((seed) => {
    const { run, setup } = finale(seed, strength);
    const w = createWorld(setup);
    const proxy = new Proxy(run.color, { skill: 1 });
    runTicks(w, 15 * 60 * TICK_HZ - w.tick, { think: (w) => proxy.think(w) });
    return w.winReason === 'heart' && w.winnerTeam === w.teamOf[run.color];
  });
}
