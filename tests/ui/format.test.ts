import { describe, expect, it } from 'vitest';
import { formatSecs, formatTime } from '../../src/ui/common/format';
import { TICK_HZ } from '../../src/sim/constants';

// The shared m:ss helpers (#323) that replaced the HUD's and campaign text's own copies.
describe('formatSecs / formatTime', () => {
  it('pads seconds and rolls minutes', () => {
    expect(formatSecs(0)).toBe('0:00');
    expect(formatSecs(9)).toBe('0:09');
    expect(formatSecs(60)).toBe('1:00');
    expect(formatSecs(605)).toBe('10:05');
  });
  it('rounds ticks down to the second', () => {
    expect(formatTime(TICK_HZ * 61 + TICK_HZ - 1)).toBe('1:01');
    expect(formatTime(TICK_HZ - 1)).toBe('0:00');
  });
});
