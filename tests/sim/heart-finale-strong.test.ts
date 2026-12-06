import { describe, expect, it } from 'vitest';
import { heartBeatenOn } from './finale';

// Apart from heart-finale.test.ts so the two long matches run at once.
describe('the finale', () => {
  it('the heart can be beaten at strength 10', () => {
    // seed 2 beat it last
    expect(heartBeatenOn(10, 2)).toBeGreaterThanOrEqual(0);
  }, 90_000);
});
