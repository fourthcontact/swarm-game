import { describe, expect, it } from 'vitest';
import { createWorld } from '../../src/sim/setup';
import { step } from '../../src/sim/step';
import { worldHash } from '../../src/sim/hash';
import { queryRadius } from '../../src/sim/spatial';
import { TICK_HZ } from '../../src/sim/constants';
import { botMatch } from '../helpers';

function run(seed: number, ticks: number) {
  const w = createWorld(botMatch(seed));
  for (let t = 0; t < ticks; t++) step(w, []);
  return w;
}

describe('determinism', () => {
  it('same seed + inputs give identical state', () => {
    const a = run(1234, 90 * TICK_HZ);
    const b = run(1234, 90 * TICK_HZ);
    expect(worldHash(a)).toBe(worldHash(b));
    expect(a.count).toBeGreaterThan(0);
  });

  it('different seeds diverge', () => {
    expect(worldHash(run(1, 300))).not.toBe(worldHash(run(2, 300)));
  });
});

describe('spatial grid', () => {
  it('queryRadius matches brute force', () => {
    const w = createWorld(botMatch(7));
    for (let t = 0; t < 200; t++) step(w, []);
    w.grid.build(w);
    const out: number[] = [];
    for (const [x, y, r] of [[300, 300, 80], [950, 600, 150], [10, 10, 40]] as const) {
      queryRadius(w, x, y, r, out);
      const brute: number[] = [];
      for (let i = 0; i < w.n; i++) {
        if (w.alive[i] && (w.x[i] - x) ** 2 + (w.y[i] - y) ** 2 <= r * r) brute.push(i);
      }
      expect([...out].sort((p, q) => p - q)).toEqual(brute);
    }
  });
});
