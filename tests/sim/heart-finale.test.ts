import { describe, expect, it } from 'vitest';
import { TICK_HZ } from '../../src/sim/constants';
import { createWorld } from '../../src/sim/setup';
import { finale, heartBeatenOn } from './finale';
import { runTicks } from '../helpers';

// Strength 10 is in heart-finale-strong.test.ts, so the two long matches run at once.
describe('the finale', () => {
  it('the heart wakes, pulses and sends Bloom swarms', () => {
    const w = createWorld(finale(3, 6).setup);
    const want = ['bloomSwarm', 'heartPulse', 'heartWindup'];
    const fx = new Set<string>();
    runTicks(w, 150 * TICK_HZ, { each: (w) => (w.fx.forEach((e) => fx.add(e.type)), want.every((e) => fx.has(e))) });
    expect([...fx]).toEqual(expect.arrayContaining(want));
  });

  it('the heart can be beaten at strength 0', () => {
    // seed 3 beat it last
    expect(heartBeatenOn(0, 3)).toBeGreaterThanOrEqual(0);
  }, 90_000);
});
