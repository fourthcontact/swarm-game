// The frame every part of generation shares (#342): the map's size, its
// sectors and the polar mapping, the nests, and the polar shapes passed between parts.
import type { FieldGrid } from './grids/polar';
import type { MapForm, MapSize, NestSpec } from './params';

export interface Frame {
  w: number;
  h: number;
  /** sectors: one per player, or one per team (#409) */
  P: number;
  /** capitals per sector (#409: a team's players share its sector), and in all (nests[0..caps)) */
  m: number;
  caps: number;
  sector: number;
  base: number;
  pos: (r: number, a: number) => [number, number];
  polarOf: (x: number, y: number) => [number, number];
  /**
   * starts on a circle (#456): past polar radius `r` the ground runs outward faster. The most px per polar
   * unit inside it (`inner`) and beyond (`outer`), and the most px from the middle just past the starts
   * (`wide`, at radius 1.1); null on a plain ellipse
   */
  knee: { r: number; inner: number; outer: number; wide: number } | null;
  nests: NestSpec[];
  polar: Polar[];
  size: MapSize;
  /** no center nest: the middle is open, with a crystal when the map has any */
  centerCrystal: boolean;
  form: MapForm;
  /** spiral form: the arm the nests follow */
  arm: { dir: number; twist: number } | null;
  /** px per polar unit, roughly */
  unit: number;
  /** islands form: sector 0's islands (the home one first), in polar terms; R is their radius */
  islands: Island[] | null;
  /** warrens: the cavern grid the nests were placed in */
  caverns: FieldGrid | null;
  /** 0 = sparse, 1 = dense */
  density: number;
}

export interface Island {
  r: number;
  a: number;
  R: number;
}

/** Polar distance from (r, a) to an island, matching how nests are scattered round it (angles within one sector of it). */
export function islandDist(i: Island, r: number, a: number, sector: number): number {
  if (i.r === 0) return r;
  let best = Infinity;
  for (const k of [-1, 0, 1]) {
    const da = (a - i.a - k * sector) * Math.max(i.r, 0.25);
    best = Math.min(best, Math.sqrt((r - i.r) ** 2 + da * da));
  }
  return best;
}

export interface Polar {
  r: number;
  a: number;
  sec: number;
}

/** A crystal in player 0's sector, in polar terms, and where each start's copy actually went (`at[k]`, sector k). */
export interface CrystalPlace {
  r: number;
  a: number;
  at: [number, number][];
}

/** A feature in player 0's sector: capsules in polar (r, angle offset) coordinates. */
export interface PolarCapsule {
  r1: number;
  a1: number;
  r2: number;
  a2: number;
  rad: number;
}

/**
 * How unevenly a measure serves the capitals (#409): max over min across
 * capitals that the rotation maps onto each other (capital i and i + m), the
 * worst of the m slots. With one capital per sector, max over min of all.
 * Teammates in one sector stand in different places, so only their
 * counterparts on the other teams are compared.
 */
export function slotSpread(vals: readonly number[], m: number): number {
  let worst = 0;
  for (let j = 0; j < m; j++) {
    let lo = Infinity, hi = -Infinity;
    for (let i = j; i < vals.length; i += m) (lo = Math.min(lo, vals[i])), (hi = Math.max(hi, vals[i]));
    worst = Math.max(worst, hi / lo);
  }
  return worst;
}
