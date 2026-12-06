import { describe, expect, it } from 'vitest';
import { heartBeatenOn } from './finale';

// Apart from heart-finale.test.ts so the two long matches run at once.
describe('the finale', () => {
  it('the heart can be beaten at strength 10', () => {
    // the seed it was beaten on
    expect(heartBeatenOn(10)).toBeGreaterThanOrEqual(0);
  }, 90_000);
});
