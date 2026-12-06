import { describe, expect, it } from 'vitest';
import { TICK_HZ } from '../../src/sim/constants';
import { sampleHistory } from '../../src/sim/step';
import { HISTORY_MAX, historyEvery } from '../../src/sim/world';
import { arena } from '../helpers';

describe('the end chart history (#317)', () => {
  it('stays bounded on an endless match, evenly spaced, ending at the latest sample', () => {
    const w = arena(1, 400, 400);
    // A sample's value is the second it was taken, so its spacing can be read off.
    const secs = HISTORY_MAX * 5 + 77;
    for (let s = 1; s <= secs; s++) {
      w.tick = s * TICK_HZ;
      w.unitCount[0] = s;
      w.unitCount[1] = 2 * s;
      sampleHistory(w);
    }
    const every = historyEvery(secs + 1);
    expect(every).toBe(8);
    for (const f of [0, 1]) {
      const h = w.history[f];
      expect(h.length).toBeLessThan(HISTORY_MAX);
      expect(h.length).toBeGreaterThanOrEqual(HISTORY_MAX / 2);
      for (let i = 1; i < h.length; i++) expect(h[i] - h[i - 1]).toBe(every * (f + 1));
      expect(h[h.length - 1]).toBe(Math.floor(secs / every) * every * (f + 1));
    }
    expect(w.history[2]).toEqual([]);
  });

  it('a normal match keeps one sample a second', () => {
    const w = arena(1, 400, 400);
    for (let s = 1; s < HISTORY_MAX; s++) {
      w.tick = s * TICK_HZ;
      sampleHistory(w);
    }
    expect(w.history[0].length).toBe(HISTORY_MAX - 1);
  });
});
