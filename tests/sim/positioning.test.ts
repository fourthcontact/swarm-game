import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OFF as ALL_OFF } from '../../src/app/dev/positioning';
import { Kind, POSITIONING } from '../../src/sim/constants';
import { spawnUnit, type World } from '../../src/sim/world';
import { arena, runTicks } from '../helpers';

// Positioning rules (#467). Each test starts with every rule off and turns one on.
const DEFAULTS = { ...POSITIONING };
beforeEach(() => void Object.assign(POSITIONING, ALL_OFF));
afterEach(() => void Object.assign(POSITIONING, DEFAULTS));

/** A unit that holds its spot. */
function put(w: World, f: number, k: number, x: number, y: number): number {
  return spawnUnit(w, f, k, x, y, x, y, 1000);
}

describe('positioning (#467)', () => {
  it('a Shield taunts only shooters within tauntRange of it', () => {
    const pick = () => {
      const w = arena(1, 400, 300);
      const spear = put(w, 0, Kind.Lancer, 100, 150);
      const dot = put(w, 1, Kind.Dot, 140, 150);
      const shield = put(w, 1, Kind.Tank, 100, 205);
      runTicks(w, 1);
      return { t: w.tgt[spear], dot, shield };
    };
    const far = pick();
    expect(far.t).toBe(far.shield); // global taunt: 55 px counts as ~25
    POSITIONING.tauntRange = 40;
    const near = pick();
    expect(near.t).toBe(near.dot);
  });

  it('the counter lean picks a countered target over a slightly nearer one', () => {
    const pick = () => {
      const w = arena(2, 400, 300);
      const me = put(w, 0, Kind.Dot, 100, 150);
      const raider = put(w, 1, Kind.Swift, 115, 150);
      const spear = put(w, 1, Kind.Lancer, 100, 169);
      runTicks(w, 1);
      return { t: w.tgt[me], raider, spear };
    };
    const plain = pick();
    expect(plain.t).toBe(plain.raider);
    POSITIONING.counter = 0.5;
    const lean = pick();
    expect(lean.t).toBe(lean.spear);
  });

  it('the counter lean still takes a resisted target when it is the only one in range', () => {
    POSITIONING.counter = 1;
    POSITIONING.tauntRange = 40; // so taunt doesn't shrink the Shield's score back under the ceiling
    const w = arena(3, 400, 300);
    const me = put(w, 0, Kind.Dot, 100, 150);
    // Near the edge of notice range, and scored at 1/0.6² of its distance.
    const shield = put(w, 1, Kind.Tank, 100 + 45, 150);
    runTicks(w, 1);
    expect(w.tgt[me]).toBe(shield);
  });

  it('Spears deal spearCloseDmg of their damage inside spearClose', () => {
    const loss = (gap: number) => {
      const w = arena(4, 400, 300);
      put(w, 0, Kind.Lancer, 100, 150);
      const t = put(w, 1, Kind.Tank, 100 + gap, 150);
      const hp = w.hp[t];
      runTicks(w, 1);
      return hp - w.hp[t];
    };
    const close = loss(20), far = loss(45);
    expect(close).toBeCloseTo(far, 9);
    POSITIONING.spearCloseDmg = 0.5;
    expect(loss(20)).toBeCloseTo(close * 0.5, 9);
    expect(loss(45)).toBeCloseTo(far, 9);
  });
});
