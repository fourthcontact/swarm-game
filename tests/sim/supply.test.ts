import { describe, expect, it } from 'vitest';
import { ESCALATION, Kind, SUPPLY, TICK_HZ } from '../../src/sim/constants';
import { supplyCap } from '../../src/sim/nests';
import { step } from '../../src/sim/step';
import { spawnUnit, type World } from '../../src/sim/world';
import { arena, nest } from '../helpers';

const field = () => arena(5, 1200, 800);

/** Park n dots of faction f in a far corner, out of everyone's way. */
function park(w: World, f: number, n: number, x: number, y: number) {
  for (let k = 0; k < n; k++) spawnUnit(w, f, Kind.Dot, x + (k % 10) * 6, y + Math.floor(k / 10) * 6, x, y, 40);
}

describe('supply', () => {
  it('cap = base + per nest + per upgrade level, and escalation lifts it', () => {
    const w = field();
    // No nests: the base alone.
    expect(supplyCap(w, 0)).toBe(SUPPLY.base);
    // Each nest adds the same, and each upgrade level a smaller amount on top.
    nest(w, 0, 200, 200);
    const one = supplyCap(w, 0);
    const b = nest(w, 0, 400, 200);
    const two = supplyCap(w, 0);
    expect(one).toBeGreaterThan(SUPPLY.base);
    expect(two - one).toBe(one - SUPPLY.base);
    b.level = 2;
    const up = supplyCap(w, 0);
    b.level = 3;
    expect(up).toBeGreaterThan(two);
    expect(up - two).toBeLessThan(two - one);
    expect(supplyCap(w, 0) - up).toBe(up - two);
    expect(supplyCap(w, 1)).toBe(SUPPLY.base);
    // Escalation lifts what the nests add, not the base.
    const before = supplyCap(w, 0);
    w.tick = ESCALATION.start + ESCALATION.ramp;
    expect(supplyCap(w, 0)).toBeGreaterThan(before);
    expect(supplyCap(w, 1)).toBe(SUPPLY.base);
  });

  it('nests past the first few add less supply', () => {
    const w = field();
    const gains: number[] = [];
    for (let k = 0; k < SUPPLY.fullNests + 4; k++) {
      const was = supplyCap(w, 0);
      nest(w, 0, 100 + k * 90, 300);
      gains.push(supplyCap(w, 0) - was);
    }
    // The first fullNests each add the same; every one after adds less, but still something.
    const full = gains.slice(0, SUPPLY.fullNests), late = gains.slice(SUPPLY.fullNests);
    expect(new Set(full).size).toBe(1);
    for (const g of late) {
      expect(g).toBeLessThan(full[0]);
      expect(g).toBeGreaterThan(0);
    }
  });

  it('upkeep: a nearly capped army produces slower than a small one', () => {
    const grow = (start: number) => {
      const w = field();
      nest(w, 0, 200, 400);
      nest(w, 0, 500, 400);
      nest(w, 1, 1100, 400);
      park(w, 0, start, 60, 60);
      park(w, 1, 4, 1100, 700);
      for (let t = 0; t < 10 * TICK_HZ; t++) step(w, []);
      return w.unitCount[0] - start;
    };
    expect(grow(SUPPLY.base + 2 * SUPPLY.perNest - 20)).toBeLessThan(grow(4));
  });

  it('nests stop producing at the cap, and a new nest restarts them', () => {
    const w = field();
    nest(w, 0, 200, 400);
    nest(w, 1, 1100, 400);
    const cap = supplyCap(w, 0);
    park(w, 0, cap, 60, 60);
    park(w, 1, 4, 1100, 700);
    for (let t = 0; t < 20 * TICK_HZ; t++) step(w, []);
    expect(w.unitCount[0]).toBe(cap);
    // A second nest raises the cap: production resumes.
    nest(w, 0, 500, 400);
    for (let t = 0; t < 20 * TICK_HZ; t++) step(w, []);
    expect(w.unitCount[0]).toBeGreaterThan(cap);
    expect(w.unitCount[0]).toBeLessThanOrEqual(supplyCap(w, 0));
  });

  it('losing nests over the cap pauses production but kills nothing', () => {
    const w = field();
    nest(w, 0, 200, 400);
    const lost = nest(w, 0, 500, 400);
    nest(w, 1, 1100, 400);
    park(w, 0, supplyCap(w, 0), 60, 60);
    park(w, 1, 4, 1100, 700);
    lost.owner = -1;
    lost.control = 0;
    const before = w.unitCount[0];
    expect(before).toBeGreaterThan(supplyCap(w, 0));
    for (let t = 0; t < 15 * TICK_HZ; t++) step(w, []);
    expect(w.unitCount[0]).toBe(before);
  });
});
