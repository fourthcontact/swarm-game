// The grid of standing wall segments (#456) may only leave out segments too far
// away to matter: whatever a unit's step or shot could touch is in its answer.
import { describe, expect, it } from 'vitest';
import { UNIT_STATS, WALLS } from '../../src/sim/constants';
import { Rng } from '../../src/sim/rng';
import { segSegDist2 } from '../../src/sim/terrain/geom';
import { fileWalls, wallsAtStep, wallsInBox } from '../../src/sim/wallGrid';
import { SEG } from '../../src/sim/wallRoute';
import { arena } from '../helpers';

describe('wall grid', () => {
  it('gives every segment within a unit of a step, and every one a shot crosses', () => {
    const w = arena(5, 1000, 600), rng = new Rng(9);
    const widest = Math.max(...UNIT_STATS.map((u) => u.size)) / 2 + WALLS.thick + 2;
    let near = 0;
    for (let round = 0; round < 20; round++) {
      // filed again each round: nothing of the last one may stay
      w.wallSegs.length = 0;
      for (let k = 0; k < 120; k++) {
        const x = rng.next() * 1000, y = rng.next() * 600, seg = new Array<number>(SEG).fill(0);
        (seg[0] = x), (seg[1] = y), (seg[2] = x + rng.next() * 60 - 30), (seg[3] = y + rng.next() * 60 - 30);
        w.wallSegs.push(...seg);
      }
      fileWalls(w);
      const s = w.wallSegs, all = Array.from({ length: 120 }, (_, k) => k * SEG);
      const within = (x0: number, y0: number, x1: number, y1: number, r: number) => all.filter((k) => segSegDist2(x0, y0, x1, y1, s[k], s[k + 1], s[k + 2], s[k + 3]) <= r * r);
      for (let q = 0; q < 200; q++) {
        const x = rng.next() * 1000, y = rng.next() * 600, sx = x + rng.next() * 6 - 3, sy = y + rng.next() * 6 - 3;
        const step = wallsAtStep(w, x, y, sx, sy);
        if (step) {
          for (const k of within(x, y, sx, sy, widest)) (expect(step).toContain(k), near++);
          expect(step).toEqual([...step].sort((a, b) => a - b));
        }
        const tx = x + rng.next() * 400 - 200, ty = y + rng.next() * 400 - 200, box = [...wallsInBox(w, x, y, tx, ty)];
        for (const k of within(x, y, tx, ty, 1)) (expect(box).toContain(k), near++);
      }
    }
    expect(near).toBeGreaterThan(1000);
  });
});
