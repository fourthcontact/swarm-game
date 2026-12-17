import { afterEach, describe, expect, it } from 'vitest';
import { ELBOW, Kind } from '../../src/sim/constants';
import { snapshotWorld } from '../../src/sim/snapshot';
import { spawnUnit, type World } from '../../src/sim/world';
import { arena, runTicks } from '../helpers';

// Elbow room (#511): a cap on short-range attackers per target.
const DEFAULTS = { ...ELBOW, cap: [...ELBOW.cap] };
afterEach(() => void Object.assign(ELBOW, { ...DEFAULTS, cap: [...DEFAULTS.cap] }));

/** A unit that holds its spot. */
function put(w: World, f: number, k: number, x: number, y: number): number {
  return spawnUnit(w, f, k, x, y, x, y, 1000);
}

/** One target ringed by `count` shooters of `kind`; the most shooters on it in any one of the first ticks. */
function ring(target: number, kind: number, count: number, r: number): { most: number; w: World } {
  const w = arena(5, 600, 600);
  const t = put(w, 1, target, 300, 300);
  for (let k = 0; k < count; k++) {
    const a = (k / count) * Math.PI * 2;
    put(w, 0, kind, 300 + Math.cos(a) * r, 300 + Math.sin(a) * r);
  }
  // Hold the target up so it lives through the measure.
  w.hp[t] = 1e6;
  let most = 0;
  runTicks(w, 6, {
    each: (w) => {
      let on = 0;
      for (let b = 0; b < w.beamCount; b++) if (w.beams[b * 2 + 1] === t) on++;
      most = Math.max(most, on);
    },
  });
  return { most, w };
}

describe('elbow room (#511)', () => {
  it('is on by default', () => expect(ELBOW.on).toBe(true));

  it('off, every Swarmer in reach fires, and nothing is saved', () => {
    ELBOW.on = false;
    const { most, w } = ring(Kind.Tank, Kind.Dot, 14, 16);
    expect(most).toBe(14);
    expect(w.crowd.every((c) => c === 0)).toBe(true);
    expect(snapshotWorld(w).arrays.some(([k]) => k === 'crowd')).toBe(false);
  });

  it('caps short-range attackers by target kind', () => {
    expect(ring(Kind.Tank, Kind.Dot, 14, 16).most).toBe(6);
    expect(ring(Kind.Dot, Kind.Dot, 14, 16).most).toBe(4);
    expect(ring(Kind.Dot, Kind.Swift, 14, 14).most).toBe(4);
  });

  it('leaves Spears out of the cap', () => {
    expect(ring(Kind.Tank, Kind.Lancer, 10, 45).most).toBe(10);
  });

  it('keeps last tick\'s counts in the world, so snapshots carry them', () => {
    const { w } = ring(Kind.Tank, Kind.Dot, 14, 16);
    expect(w.crowd[0]).toBe(6);
    expect(snapshotWorld(w).arrays.some(([k]) => k === 'crowd')).toBe(true);
  });
});
