import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/sim/rng';
import { UnionFind, floodGrid, floodMask, pushSectorCopies, weightedIndex } from '../../src/sim/util';
import type { Capsule } from '../../src/sim/terrain';

/** An Rng whose draws are the given values, in order. */
const fixed = (...draws: number[]) => ({ next: () => draws.shift()! }) as unknown as Rng;

describe('weightedIndex (#325)', () => {
  it('walks the weights in order from one draw', () => {
    expect(weightedIndex(fixed(0), [1, 2, 3], -1)).toBe(0);
    expect(weightedIndex(fixed(0.2), [1, 2, 3], -1)).toBe(1);
    expect(weightedIndex(fixed(0.99), [1, 2, 3], -1)).toBe(2);
    expect(weightedIndex(fixed(0.5), [0, 5, 0], -1)).toBe(1);
  });

  it('returns the fallback when the walk runs off the end', () => {
    expect(weightedIndex(fixed(0.5), [0, 0], 7)).toBe(7);
    expect(weightedIndex(fixed(0.5), [], 3)).toBe(3);
  });

  it('draws exactly once', () => {
    const a = new Rng(9), b = new Rng(9);
    weightedIndex(a, [1, 1, 1], 0);
    b.next();
    expect(a.next()).toBe(b.next());
  });
});

describe('UnionFind (#325)', () => {
  it('joins sets and reports joins once', () => {
    const u = new UnionFind(5);
    expect(u.union(0, 1)).toBe(true);
    expect(u.union(2, 3)).toBe(true);
    expect(u.union(1, 0)).toBe(false);
    expect(u.find(0)).toBe(u.find(1));
    expect(u.find(1)).not.toBe(u.find(2));
    expect(u.union(1, 3)).toBe(true);
    expect(u.find(0)).toBe(u.find(2));
    expect(u.find(4)).toBe(4);
  });

  it("puts a's root under b's", () => {
    const u = new UnionFind(3);
    u.union(0, 1);
    expect(u.find(0)).toBe(1);
  });
});

describe('floodGrid (#325)', () => {
  // 5 × 3, '#' is closed:
  //  . . # . .
  //  . . # . .
  //  # # # . .
  const map = '..#....#..###..';
  const open = (k: number) => map[k] === '.';

  it('fills the 4-connected open region', () => {
    const m = floodMask(5, 3, [0], open);
    expect([...m].map((v, k) => (v ? k : -1)).filter((k) => k >= 0)).toEqual([0, 1, 5, 6]);
  });

  it('wraps columns when asked', () => {
    const m = floodMask(5, 3, [0], open, true);
    expect([...m].map((v, k) => (v ? k : -1)).filter((k) => k >= 0)).toEqual([0, 1, 3, 4, 5, 6, 8, 9, 13, 14]);
  });

  it('reuses seen across fills, so the queue holds each fill only', () => {
    const seen = new Uint8Array(15), queue = new Int32Array(15);
    expect(floodGrid(5, 3, [0], open, false, seen, queue)).toBe(4);
    expect(floodGrid(5, 3, [1], open, false, seen, queue)).toBe(0);
    const n = floodGrid(5, 3, [3], open, false, seen, queue);
    expect([...queue.subarray(0, n)].sort((a, b) => a - b)).toEqual([3, 4, 8, 9, 13, 14]);
  });
});

describe('pushSectorCopies (#325)', () => {
  it('pushes one capsule per sector, sector 0 first', () => {
    const f = { P: 3, sector: 2, base: 1, pos: (r: number, a: number): [number, number] => [r, a] };
    const out: Capsule[] = [];
    pushSectorCopies(f, 10, 0.5, 20, 0.25, 4, out);
    expect(out).toEqual([
      { x1: 10, y1: 1.5, x2: 20, y2: 1.25, r: 4 },
      { x1: 10, y1: 3.5, x2: 20, y2: 3.25, r: 4 },
      { x1: 10, y1: 5.5, x2: 20, y2: 5.25, r: 4 },
    ]);
  });
});
