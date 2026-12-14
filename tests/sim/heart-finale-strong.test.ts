import { describe, expect, it } from 'vitest';
import { heartBeatenOn } from './finale';

// Apart from heart-finale.test.ts so the two long matches run at once.
describe('the finale', () => {
  it('the heart can be beaten at strength 10', () => {
    // seed 16 beat it last. The nest level drop (#460) left the win rate as it
    // was (13 of 48 seeds either way) but moved which seeds win.
    expect(heartBeatenOn(10, 16)).toBeGreaterThanOrEqual(0);
  }, 90_000);
});
