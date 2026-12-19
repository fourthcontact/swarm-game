import { afterEach, describe, expect, it } from 'vitest';
import { applyPositioning, OFF as ALL_OFF, PROPOSED } from '../../src/app/dev/positioning';
import { POSITIONING } from '../../src/sim/constants';

// The ?positioning playtest flag (#467).
const OFF = { ...POSITIONING }; // the defaults
afterEach(() => void Object.assign(POSITIONING, OFF));

describe('?positioning (#467)', () => {
  it('the defaults are the approved set, with taunt off', () => {
    expect(POSITIONING).toEqual({ ...ALL_OFF, ...PROPOSED });
  });

  it('=off turns every rule off', () => {
    applyPositioning('off');
    expect(POSITIONING).toEqual(ALL_OFF);
  });

  it('no flag leaves the rules as they are', () => {
    expect(applyPositioning(null)).toBeNull();
    expect(POSITIONING).toEqual(OFF);
  });

  it('the bare flag turns on the proposed set and leaves taunt off', () => {
    applyPositioning('');
    expect(POSITIONING).toEqual({ ...OFF, ...PROPOSED });
    expect(POSITIONING.tauntRange).toBe(0);
  });

  it('a value sets each rule, and skips what it cannot read', () => {
    applyPositioning('counter:0.3,taunt:40,spear:x,close:25,bogus:1');
    expect(POSITIONING).toEqual({ ...OFF, counter: 0.3, tauntRange: 40, spearClose: 25 });
  });
});
