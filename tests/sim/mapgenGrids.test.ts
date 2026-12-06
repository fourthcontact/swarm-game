import { describe, expect, it } from 'vitest';
import { TAU, dcos, dsin } from '../../src/sim/mathx';
import { islandDist, type Frame } from '../../src/sim/mapgen/frame';
import { fieldCaps, floodOpen, polarGrid } from '../../src/sim/mapgen/grids/polar';
import { basePerSector, minPerSector } from '../../src/sim/mapgen/params';

// The helpers the mapgen split (#342) put in their own modules, on a round
// 1000 px map with 4 sectors.
const P = 4, sector = TAU / P, base = Math.PI;
const pos = (r: number, a: number): [number, number] => [500 + dcos(a) * r * 400, 500 + dsin(a) * r * 400];
const frame = { w: 1000, h: 1000, P, sector, base, pos } as Frame;

describe('mapgen grids (#342)', () => {
  it('polarGrid maps each cell centre back to its own cell, wrapping the angle', () => {
    const g = polarGrid(frame, 0.1, 1, 20);
    // Rows are at most 20 px deep; columns round to the nearest count, so about 20 px wide.
    expect((0.9 * 400) / g.rows).toBeLessThanOrEqual(20);
    expect((sector * 400) / g.cols).toBeLessThanOrEqual(20 * 1.1);
    expect(g.cols).toBeGreaterThanOrEqual(8);
    for (let i = 0; i < g.rows; i++) {
      for (let j = 0; j < g.cols; j++) {
        expect(g.cellAt(g.rAt(i), g.aAt(j))).toBe(i * g.cols + j);
        // A full sector on is the same cell: the next sector is this grid turned.
        expect(g.cellAt(g.rAt(i), g.aAt(j) + sector)).toBe(i * g.cols + j);
      }
    }
    expect(g.cellAt(0.05, 0)).toBe(-1);
    expect(g.cellAt(1.01, 0)).toBe(-1);
  });

  it('floodOpen reaches round the angle seam but not through rock', () => {
    const g = polarGrid(frame, 0, 1, 40);
    const { rows, cols, rock } = g;
    // A rock ring at row 2 splits the inside from the outside.
    for (let j = 0; j < cols; j++) rock[2 * cols + j] = 1;
    const open = floodOpen(g, [0]);
    expect(open[cols - 1]).toBe(1);
    expect(open[1 * cols + Math.floor(cols / 2)]).toBe(1);
    expect(open[3 * cols]).toBe(0);
    expect(open[(rows - 1) * cols]).toBe(0);
  });

  it('fieldCaps joins up to 3 cells a capsule, copied into every sector', () => {
    const g = polarGrid(frame, 0, 1, 40);
    // One ring of 7 picked cells: runs of 3, 3 and 1.
    const caps = fieldCaps(g, frame, (k) => k < 7, 0.5, 40);
    expect(caps.length).toBe(3 * P);
    expect(caps.every((c) => c.r === 20)).toBe(true);
  });

  it('islandDist measures to the nearest of an island and its copies next door', () => {
    expect(islandDist({ r: 0, a: 0, R: 0.2 }, 0.6, 1, sector)).toBe(0.6);
    const isl = { r: 0.5, a: 0.4 * sector, R: 0.2 };
    expect(islandDist(isl, 0.5, 0.4 * sector, sector)).toBe(0);
    // Its copy in the previous sector sits at -0.6 sectors: nearer than the island itself.
    expect(islandDist(isl, 0.5, -0.5 * sector, sector)).toBeCloseTo(0.1 * sector * 0.5, 9);
  });

  it('a Giant sector keeps its full house of nests with fewer players (#389)', () => {
    expect(basePerSector('large', 2)).toBe(5);
    expect(basePerSector('giant', 12)).toBe(5);
    expect(basePerSector('giant', 6)).toBe(10);
    expect(minPerSector('giant', 10)).toBe(8);
    expect(minPerSector('medium', 4)).toBe(0);
  });
});
