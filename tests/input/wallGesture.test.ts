import { describe, expect, it } from 'vitest';
import { drawsWall } from '../../src/input/wallGesture';

// Walls are drawn with the left button only (#534): K or the Wall button arms,
// then a left drag draws. Unarmed, every drag stays a box select.

describe('wall drawing gesture (#534)', () => {
  it('an unarmed left drag is a box select, never a wall', () => {
    expect(drawsWall(false, false, 'mouse', 0, 0)).toBe(false);
    expect(drawsWall(false, false, 'touch', 0, 1)).toBe(false);
    expect(drawsWall(false, false, 'pen', 0, 0)).toBe(false);
  });

  it('armed, a left drag, a pen drag or one finger draws', () => {
    expect(drawsWall(true, false, 'mouse', 0, 0)).toBe(true);
    expect(drawsWall(true, false, 'pen', 0, 0)).toBe(true);
    expect(drawsWall(true, false, 'touch', 0, 1)).toBe(true);
  });

  it('the right and middle buttons never draw, armed or not', () => {
    for (const armed of [false, true]) {
      expect(drawsWall(armed, false, 'mouse', 2, 0)).toBe(false);
      expect(drawsWall(armed, false, 'mouse', 1, 0)).toBe(false);
    }
  });

  it('a box already under way stays a box, and two fingers pinch', () => {
    expect(drawsWall(true, true, 'mouse', 0, 0)).toBe(false);
    expect(drawsWall(true, false, 'touch', 0, 2)).toBe(false);
  });
});
