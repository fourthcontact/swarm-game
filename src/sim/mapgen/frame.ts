// The frame every part of generation shares (#342): the map's size, its
// sectors and the polar mapping, the nests, and the polar shapes passed between parts.
import type { FieldGrid } from './grids/polar';
import type { MapForm, MapSize, NestSpec } from './params';

export interface Frame {
  w: number;
  h: number;
  P: number;
  sector: number;
  base: number;
  pos: (r: number, a: number) => [number, number];
  polarOf: (x: number, y: number) => [number, number];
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
