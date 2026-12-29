// Polar cell grids over player 0's sector (#342), whose angle wraps round
// into the next sector, and their cells as capsules in every sector.
import { PI } from '../../mathx';
import { floodMask, pushSectorCopies } from '../../util';
import type { Capsule } from '../../terrain';
import type { Frame } from '../frame';

/** Cell size (px) of the noise and warrens grids. */
export const FIELD_CELL = 22;

/** A polar grid of rock and open cells over player 0's sector (#98); its angle wraps round into the next sector. */
export interface FieldGrid {
  rows: number;
  cols: number;
  /** 1 = rock */
  rock: Uint8Array;
  /** the polar radius of row i */
  rAt: (i: number) => number;
  /** the polar angle of column j, from the sector's middle */
  aAt: (j: number) => number;
  /** the cell at polar (r, angle from base), or -1 off the grid; the angle wraps */
  cellAt: (r: number, a: number) => number;
  /**
   * How high each cell's ground is, 0 to 1 (#114): the noise itself, or for
   * caverns how much rock is close by. Valleys are low, ridges high.
   */
  height?: Float64Array;
}

/** What a polar grid reads of the frame (warrens lay theirs before there is a whole one). */
export type GridFrame = Pick<Frame, 'sector' | 'pos' | 'w' | 'h' | 'knee'>;

/**
 * An empty polar cell grid over player 0's sector, from the middle out to
 * polar radius `r1`, sized by the ellipse's long axis so no cell is wider
 * than `cell` px anywhere (#98). Beyond a frame's knee, where the ground runs
 * outward faster (#456), the rows are closer in polar terms to match.
 */
export function polarGrid(f: GridFrame, r0: number, r1: number, cell: number): FieldGrid {
  const { sector, pos, w, h, knee } = f;
  const [ex, ey] = pos(1, 0), [fx, fy] = pos(1, PI / 2);
  const uMax = knee ? knee.wide : Math.max(Math.abs(ex - w / 2), Math.abs(fy - h / 2), Math.abs(ey - h / 2), Math.abs(fx - w / 2));
  // Rows from r0 to the knee, then from there out.
  const inner = knee ? Math.ceil(((knee.r - r0) * knee.inner) / cell) : 0, mid = knee ? knee.r : r0;
  const rows = inner + Math.ceil(((r1 - mid) * (knee ? knee.outer : uMax)) / cell);
  const cols = Math.max(8, Math.round((sector * uMax) / cell));
  const rowAt = (r: number) => (inner && r < mid ? Math.floor(((r - r0) / (mid - r0)) * inner) : inner + Math.floor(((r - mid) / (r1 - mid)) * (rows - inner)));
  const rAt = (i: number) => (i < inner ? r0 + ((i + 0.5) * (mid - r0)) / inner : mid + ((i - inner + 0.5) * (r1 - mid)) / (rows - inner));
  const cellAt = (r: number, a: number) => {
    const i = rowAt(r);
    if (i < 0 || i >= rows) return -1;
    let t = a / sector + 0.5;
    t -= Math.floor(t);
    return i * cols + (Math.floor(t * cols) % cols);
  };
  return { rows, cols, rock: new Uint8Array(rows * cols), rAt, aAt: (j) => ((j + 0.5) / cols - 0.5) * sector, cellAt };
}

/** The open cells 4-connected to any of `seeds` (cell indices), wrapping round the angle. */
export function floodOpen(g: FieldGrid, seeds: number[]): Uint8Array {
  const { rows, cols, rock } = g;
  const open = (k: number) => !rock[k];
  return floodMask(cols, rows, seeds.filter(open), open, true);
}

/** Runs of up to 3 picked cells along each ring, as capsules (radius `rad`, in cells) in every sector. */
export function fieldCaps(g: FieldGrid, f: Frame, pick: (k: number) => boolean, rad = 0.78, cell = FIELD_CELL): Capsule[] {
  const { rows, cols, rAt, aAt } = g;
  const out: Capsule[] = [];
  for (let i = 0; i < rows; i++) {
    const r = rAt(i);
    for (let j = 0; j < cols; ) {
      if (!pick(i * cols + j)) {
        j++;
        continue;
      }
      let e = j;
      while (e + 1 < cols && e - j < 2 && pick(i * cols + e + 1)) e++;
      pushSectorCopies(f, r, aAt(j), r, aAt(e), rad * cell, out);
      j = e + 1;
    }
  }
  return out;
}
