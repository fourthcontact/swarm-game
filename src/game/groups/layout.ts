/**
 * Group labels' shape and place (`?groups`, #456), in CSS px and free of the
 * DOM: the cells of a label, what a point on it hits, and where each label
 * goes so they don't cover each other. Cell widths are worked out here, not
 * measured, so a hit test costs no layout.
 */

/** A label's cell: one kind's dots, or all of them (`kind` -1). x is from the label's left. */
export interface Cell {
  kind: number;
  n: number;
  x: number;
  w: number;
}

export interface Shape {
  cells: Cell[];
  w: number;
  h: number;
}

interface Size { h: number; pad: number; icon: number; digit: number; end: number }
const DESKTOP: Size = { h: 24, pad: 7, icon: 13, digit: 8, end: 3 };
/** Smaller on a phone, where a tap takes the whole label and a screen is three labels wide. */
const PHONE: Size = { h: 24, pad: 4, icon: 11, digit: 7, end: 4 };

/**
 * A label for a group with these counts. On desktop a mixed group's leads
 * with its total, the cell for the whole group. A phone's has no total: every
 * cell is the whole group there.
 */
export function shapeOf(counts: readonly number[], phone: boolean): Shape {
  const s = phone ? PHONE : DESKTOP;
  const kinds = counts.map((n, kind) => ({ kind, n })).filter((c) => c.n > 0);
  const total = kinds.reduce((a, c) => a + c.n, 0);
  const cells: Cell[] = [];
  let x = s.end;
  const add = (kind: number, n: number) => {
    const w = s.pad * 2 + (kind >= 0 ? s.icon : 0) + s.digit * String(n).length;
    cells.push({ kind, n, x, w });
    x += w;
  };
  if (kinds.length > 1 && !phone) add(-1, total);
  for (const c of kinds) add(c.kind, c.n);
  return { cells, w: x + s.end, h: s.h };
}

/** A label on screen: its top left corner. */
export interface Placed extends Shape {
  id: number;
  x: number;
  y: number;
}

/** The label at (x, y), with `pad` px of slack around each: the nearest middle wins. */
export function labelAt<T extends Placed>(labels: readonly T[], x: number, y: number, pad = 0): T | null {
  let best: T | null = null, bd = Infinity;
  for (const l of labels) {
    if (x < l.x - pad || y < l.y - pad || x > l.x + l.w + pad || y > l.y + l.h + pad) continue;
    const d = (x - l.x - l.w / 2) ** 2 + (y - l.y - l.h / 2) ** 2;
    if (d < bd) (best = l), (bd = d);
  }
  return best;
}

/** Which kind a point `x` px into a label means: -1 for the whole group. */
export function kindAt(s: Shape, x: number): number {
  let k = s.cells[0].kind;
  for (const c of s.cells) if (x >= c.x) k = c.kind;
  return s.cells.length > 1 ? k : -1;
}

export interface Bounds { l: number; t: number; r: number; b: number }

/** Room between two labels, and how many labels deep they stack before one gives up its place. */
const GAP = 3, DEEP = 3;

/**
 * Where a label hung from (x, y), its top middle, goes: there, or stepped
 * down past the labels already in `out`, inside `view`. Null when there's no
 * room within reach.
 */
export function placeLabel(x: number, y: number, s: Shape, view: Bounds, out: readonly Placed[]): [number, number] | null {
  const lx = Math.min(Math.max(x - s.w / 2, view.l), Math.max(view.l, view.r - s.w));
  let ly = Math.min(Math.max(y, view.t), Math.max(view.t, view.b - s.h));
  for (let k = 0; k <= DEEP; k++) {
    const hit = out.find((o) => lx < o.x + o.w + GAP && lx + s.w + GAP > o.x && ly < o.y + o.h + GAP && ly + s.h + GAP > o.y);
    if (!hit) return [lx, ly];
    ly = hit.y + hit.h + GAP;
    if (ly + s.h > view.b) return null;
  }
  return null;
}
