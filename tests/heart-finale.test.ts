import { describe, expect, it } from 'vitest';
import { TICK_HZ } from '../src/sim/constants';
import { worldHash } from '../src/sim/hash';
import { createWorld } from '../src/sim/setup';
import { finale, heartBeatenOn } from './finale';
import { runTicks } from './helpers';

// Strength 10 is in heart-finale-strong.test.ts, so the two long matches run at once.
describe('the finale', () => {
  it('replays identically with the heart awake', () => {
    const play = () => {
      const w = createWorld(finale(3, 6).setup);
      const fx = new Set<string>();
      runTicks(w, 150 * TICK_HZ, { each: (w) => void w.fx.forEach((e) => fx.add(e.type)) });
      return { h: worldHash(w), fx: [...fx].sort() };
    };
    const a = play();
    expect(a.fx).toEqual(expect.arrayContaining(['heartWindup', 'heartPulse', 'bloomSwarm']));
    expect(play()).toEqual(a);
  });

  it('the heart can be beaten at strength 0', () => {
    // the seed it was beaten on
    expect(heartBeatenOn(0)).toBeGreaterThanOrEqual(0);
  }, 90_000);
});
