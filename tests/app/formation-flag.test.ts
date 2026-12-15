import { afterEach, describe, expect, it } from 'vitest';
import { applyFormation } from '../../src/app/dev/formation';
import { DoubleTap, looseKey } from '../../src/input/loose';
import { FORMATION } from '../../src/sim/constants';

// The ?formation playtest flag and the loose-order inputs (#505).
const OFF = { ...FORMATION };
afterEach(() => void Object.assign(FORMATION, OFF));

describe('?formation (#505)', () => {
  it('on by default; no flag leaves it so', () => {
    expect(FORMATION.on).toBe(true);
    expect(applyFormation(null)).toBeNull();
    expect(FORMATION).toEqual(OFF);
  });

  it('=off turns formations off', () => {
    applyFormation('off');
    expect(FORMATION).toEqual({ ...OFF, on: false });
  });

  it('a value sets each knob, and skips what it cannot read', () => {
    applyFormation('ahead:25,behind:40,width:x,bogus:3,lane:6');
    expect(FORMATION).toEqual({ ...OFF, on: true, shieldAhead: 25, spearBehind: 40, perLane: 6 });
  });
});

describe('loose orders (#505)', () => {
  it('Ctrl, Alt or Cmd with the right-click', () => {
    const k = { altKey: false, ctrlKey: false, metaKey: false };
    expect(looseKey(k)).toBe(false);
    expect(looseKey({ ...k, ctrlKey: true })).toBe(true);
    expect(looseKey({ ...k, altKey: true })).toBe(true);
    expect(looseKey({ ...k, metaKey: true })).toBe(true);
  });

  it('a second order tap on the same spot, soon after; a third starts over', () => {
    const d = new DoubleTap();
    expect(d.hit(1000, 50, 50)).toBe(false);
    expect(d.hit(1200, 55, 52)).toBe(true);
    expect(d.hit(1300, 55, 52)).toBe(false);
    expect(d.hit(2000, 55, 52)).toBe(false);
    expect(d.hit(2500, 55, 52)).toBe(false); // too slow
    expect(d.hit(2600, 120, 52)).toBe(false); // too far
  });
});
