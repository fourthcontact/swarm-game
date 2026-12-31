// The standing wall segments by place (#456). Every dot asks each tick whether
// a wall stops it or stands between it and its target, and with eight players
// walling there are 200 segments: checking each dot against every one was half
// of a tick. Derived from w.wallSegs, which updateWalls rebuilds each tick, so
// it is off the hash and the snapshot. It only skips segments too far away to
// matter: callers must give the answer they'd give over the whole list.
import { UNIT_STATS, WALLS } from './constants';
import { sizeOf } from './rules';
import { SEG } from './wallRoute';
import type { World } from './world';

/** px along a cell: a tick's step stays in one, a shot spans a few */
const CELL = 64;
/** the biggest unit's radius */
const WIDEST = Math.max(...UNIT_STATS.map((u) => u.size)) / 2;
const NOTHING: readonly number[] = [];

export interface WallGrid {
  cols: number;
  rows: number;
  /** per cell: where in w.wallSegs its segments start, rising */
  cells: (number[] | undefined)[];
  /** the cells in use, to clear */
  used: number[];
}

const grids = new WeakMap<World, WallGrid>();

const clampTo = (v: number, n: number): number => (v < 0 ? 0 : v >= n ? n - 1 : v);
const cellX = (g: WallGrid, x: number): number => clampTo(Math.floor(x / CELL), g.cols);
const cellY = (g: WallGrid, y: number): number => clampTo(Math.floor(y / CELL), g.rows);

/** updateWalls has rebuilt w.wallSegs: file them again. */
export function fileWalls(w: World): WallGrid {
  let g = grids.get(w);
  if (!g) grids.set(w, (g = { cols: Math.ceil(w.width / CELL), rows: Math.ceil(w.height / CELL), cells: [], used: [] }));
  for (const c of g.used) g.cells[c]!.length = 0;
  g.used.length = 0;
  const segs = w.wallSegs;
  // A segment is in every cell a unit it could stop may stand in, with room for rounding.
  const pad = WALLS.thick * sizeOf(w, 'wall') + WIDEST + 8;
  for (let k = 0; k < segs.length; k += SEG) {
    const x0 = cellX(g, Math.min(segs[k], segs[k + 2]) - pad), x1 = cellX(g, Math.max(segs[k], segs[k + 2]) + pad);
    const y0 = cellY(g, Math.min(segs[k + 1], segs[k + 3]) - pad), y1 = cellY(g, Math.max(segs[k + 1], segs[k + 3]) + pad);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const c = y * g.cols + x, list = (g.cells[c] ??= []);
        if (!list.length) g.used.push(c);
        list.push(k);
      }
    }
  }
  return g;
}

const gridOf = (w: World): WallGrid => grids.get(w) ?? fileWalls(w);

/** The segments that may touch a step between two points, rising, or null for "check them all" (it crosses cells). */
export function wallsAtStep(w: World, x0: number, y0: number, x1: number, y1: number): readonly number[] | null {
  const g = gridOf(w), cx = cellX(g, x0), cy = cellY(g, y0);
  if (cx !== cellX(g, x1) || cy !== cellY(g, y1)) return null;
  return g.cells[cy * g.cols + cx] ?? NOTHING;
}

/** The segments that may come into the box of two points, in no useful order and maybe twice; good until the next call. */
export function wallsInBox(w: World, x0: number, y0: number, x1: number, y1: number): readonly number[] {
  const g = gridOf(w);
  const cx0 = cellX(g, Math.min(x0, x1)), cx1 = cellX(g, Math.max(x0, x1)), cy0 = cellY(g, Math.min(y0, y1)), cy1 = cellY(g, Math.max(y0, y1));
  if (cx0 === cx1 && cy0 === cy1) return g.cells[cy0 * g.cols + cx0] ?? NOTHING;
  found.length = 0;
  for (let y = cy0; y <= cy1; y++) {
    for (let x = cx0; x <= cx1; x++) {
      const list = g.cells[y * g.cols + x];
      if (list) for (let q = 0; q < list.length; q++) found.push(list[q]);
    }
  }
  return found;
}
const found: number[] = [];
