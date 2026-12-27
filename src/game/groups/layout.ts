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

/** A nest on screen: labels keep off its middle, where the clicks go. */
export interface Spot { x: number; y: number; r: number }

/** Where a label may hang: the group's middle on screen, and how far its dots reach above and below it. */
export interface Hook { x: number; y: number; up: number; down: number; home?: boolean }

/**
 * The sides a label tries, in order: below its group (0), above (1), then
 * below and half its width to the left (2) or right (3). For dots at home on
 * a nest above comes last: Quick defend's shield (#523) and the name tags sit there.
 */
const SIDES = [0, 1, 2, 3], AT_HOME = [0, 2, 3, 1];

/** Room between two labels, how far one hangs from its dots, and how many deep they stack before one gives up its place. */
const GAP = 3, HANG = 8, DEEP = 3;

/** The label in `out` that one at (x, y) would touch. */
const inWay = (x: number, y: number, s: Shape, out: readonly Placed[]): Placed | undefined =>
  out.find((o) => x < o.x + o.w + GAP && x + s.w + GAP > o.x && y < o.y + o.h + GAP && y + s.h + GAP > o.y);

/** Does a label at (x, y) cover a nest? */
export function covers(x: number, y: number, s: Shape, nests: readonly Spot[]): boolean {
  return nests.some((n) => {
    const dx = n.x - Math.min(Math.max(n.x, x), x + s.w), dy = n.y - Math.min(Math.max(n.y, y), y + s.h);
    return dx * dx + dy * dy < n.r * n.r;
  });
}

/**
 * Where a label hung from `at` goes, inside `view`: on side `was` while that
 * is clear (so it doesn't hop), else the first side clear of nests and of the
 * labels in `out`, else clear of labels, else stepped down past them. Null
 * when there's no room within reach.
 */
export function placeLabel(at: Hook, s: Shape, view: Bounds, nests: readonly Spot[], out: readonly Placed[], was = 0): { x: number; y: number; side: number } | null {
  const spot = (side: number) => {
    const x = at.x - s.w / 2 + (side === 2 ? -s.w / 2 : side === 3 ? s.w / 2 : 0);
    const y = side === 1 ? at.y - at.up - HANG - s.h : at.y + at.down + HANG;
    return { side, x: Math.min(Math.max(x, view.l), Math.max(view.l, view.r - s.w)), y: Math.min(Math.max(y, view.t), Math.max(view.t, view.b - s.h)) };
  };
  const tries = [was, ...(at.home ? AT_HOME : SIDES).filter((k) => k !== was)].map(spot).filter((p) => !inWay(p.x, p.y, s, out));
  const best = tries.find((p) => !covers(p.x, p.y, s, nests)) ?? tries[0];
  if (best) return best;
  const p = spot(0);
  for (let k = 0; k < DEEP; k++) {
    const o = inWay(p.x, p.y, s, out)!;
    p.y = o.y + o.h + GAP;
    if (p.y + s.h > view.b) return null;
    if (!inWay(p.x, p.y, s, out)) return p;
  }
  return null;
}
