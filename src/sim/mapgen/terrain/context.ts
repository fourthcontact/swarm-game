// What every terrain part shares (#343): the frame, the one rng, the spec
// being built, the forms' plans and the ground grid, and the small checks
// the parts all use. Built once at the top of generateTerrain.
import { NEST_RADIUS } from '../../constants';
import { PI, TAU } from '../../mathx';
import { Rng } from '../../rng';
import { pushSectorCopies } from '../../util';
import { capsuleDist, type Capsule, type Terrain, type TerrainSpec } from '../../terrain';
import type { CrystalPlace, Frame, PolarCapsule } from '../frame';
import { fieldGrid } from '../grids/field';
import type { FieldGrid } from '../grids/polar';
import { bigMap, type CaveParams, type NestSpec, type TerrainParams } from '../params';

/** ring: the void in the middle, and the polar radius just outside it */
export interface RingPlan {
  kind: 'wall' | 'rift' | 'nebula' | null;
  V: number;
  rad: number;
  rim: number;
}

/** river: bands along every sector border from near the middle out past the edge, crossed at fords */
export interface RiverPlan {
  kind: 'wall' | 'rift';
  segs: number;
  r0: number;
  r1: number;
  fords: Set<number>;
  angs: number[];
  /** the fords' midpoints by how central they are: the first gets a crystal, the next a rift pool */
  ford: { r: number; a: number }[];
}

export interface TerrainCtx {
  rng: Rng;
  tp: TerrainParams;
  cp: CaveParams | null;
  f: Frame;
  spec: TerrainSpec;
  scale: number;
  /** a crystal's radius */
  R: number;
  capitals: NestSpec[];
  /** every nest, as points the walls and rifts must keep connected */
  points: [number, number][];
  ring: RingPlan | null;
  river: RiverPlan | null;
  /** spiral: the line between two arms, where its walls go */
  spiralGap: ((t: number) => [number, number]) | null;
  /** noise and warrens maps: the ground grid, with its valleys and ridges */
  grid: FieldGrid | null;
  /** sector 0's crystals, filled by placeCrystals */
  crystalPolar: CrystalPlace[];
  /** the cave's rock, once it is carved */
  caveT: Terrain | null;
}

/**
 * The context, with the forms' plans drawn first: the crystals and fields go
 * where the form's pieces leave room (#114). Draw order: ring, river, then the
 * noise grid's seed.
 */
export function terrainContext(rng: Rng, tp: TerrainParams, cp: CaveParams | null, f: Frame, spec: TerrainSpec): TerrainCtx {
  const { sector, nests } = f;
  const scale = f.size === 'small' ? 0.9 : bigMap(f.size) ? 1.15 : 1;
  const material = (): 'wall' | 'rift' | 'nebula' | null => (tp.walls > 0 ? 'wall' : tp.rifts > 0 ? 'rift' : tp.nebula > 0 ? 'nebula' : null);
  const R = 30 * scale;

  const ring = f.form === 'ring' ? (() => {
    const kind = material();
    const V = rng.range(0.24, 0.3);
    const rad = V * f.unit * (kind === 'nebula' ? 1.3 : 1);
    return { kind, V, rad, rim: (kind ? rad : 0.3 * f.unit) / f.unit + (R + 34) / f.unit };
  })() : null;
  const river = f.form === 'river' ? (() => {
    const kind: 'wall' | 'rift' = tp.walls > 0 && (tp.rifts <= 0 || rng.next() < 0.5) ? 'wall' : 'rift';
    const segs = 8, r0 = 0.2, r1 = 1.14;
    const fords = new Set<number>();
    const nf = 2 + rng.int(2);
    while (fords.size < nf) fords.add(1 + rng.int(segs - 1));
    // Rock runs fairly straight; a rift meanders.
    const amp = kind === 'wall' ? 0.04 : 0.07;
    const angs = Array.from({ length: segs + 1 }, () => (0.5 + rng.range(-amp, amp)) * sector);
    const at = (k: number) => ({ r: r0 + ((r1 - r0) * (k + 0.5)) / segs, a: (angs[k] + angs[k + 1]) / 2 });
    const ford = [...fords].sort((p, q) => Math.abs(at(p).r - 0.55) - Math.abs(at(q).r - 0.55) || p - q).map(at);
    return { kind, segs, r0, r1, fords, angs, ford };
  })() : null;
  const spiralGap = f.arm ? (t: number): [number, number] => [0.3 + 0.66 * t, f.arm!.dir * f.arm!.twist * (0.5 - (0.3 + 0.66 * t - 0.24) / 0.76) + 0.5 * sector] : null;
  const grid = cp?.mode === 'ca' ? f.caverns : cp?.mode === 'noise' ? fieldGrid(new Rng(rng.int(0x7fffffff)), cp, f) : null;

  return {
    rng, tp, cp, f, spec, scale, R,
    capitals: nests.slice(0, f.caps),
    points: nests.map((n): [number, number] => [n.x, n.y]),
    ring, river, spiralGap, grid,
    crystalPolar: [],
    caveT: null,
  };
}

/** How high the ground is at polar (r, a): -1 off the grid or in rock. */
export function heightAt(ctx: TerrainCtx, r: number, a: number): number {
  const { grid } = ctx;
  const k = grid?.height ? grid.cellAt(r, a) : -1;
  return k < 0 || grid!.rock[k] ? -1 : grid!.height![k];
}

/** Copy a sector-local feature into every sector. */
export function rotate(f: Frame, pc: PolarCapsule): Capsule[] {
  const out: Capsule[] = [];
  pushSectorCopies(f, pc.r1, pc.a1, pc.r2, pc.a2, pc.rad, out);
  return out;
}

/** A px capsule in sector 0 (or just over its border), in polar terms for `rotate`. */
export function polarCap(f: Frame, c: Capsule): PolarCapsule {
  const [r1, a1] = f.polarOf(c.x1, c.y1);
  let [r2, a2] = f.polarOf(c.x2, c.y2);
  if (a2 - a1 > PI) a2 -= TAU;
  else if (a1 - a2 > PI) a2 += TAU;
  return { r1, a1, r2, a2, rad: c.r };
}

export function inMap(f: Frame, c: Capsule, pad: number): boolean {
  return Math.min(c.x1, c.x2) - c.r > -pad && Math.max(c.x1, c.x2) + c.r < f.w + pad &&
    Math.min(c.y1, c.y2) - c.r > -pad && Math.max(c.y1, c.y2) + c.r < f.h + pad;
}

/** Clearance from every nest edge. */
export function clearOfNests(f: Frame, c: Capsule, gap: number): boolean {
  return f.nests.every((n) => capsuleDist(c, n.x, n.y) > NEST_RADIUS[n.type] + gap);
}

export function clearOfCrystals(spec: TerrainSpec, c: Capsule, gap: number): boolean {
  return spec.crystals.every((o) => capsuleDist(c, o.x, o.y) > o.r + gap);
}

/** Open cave ground at least `gap` from rock (always true on open maps). */
export function inOpen(ctx: TerrainCtx, x: number, y: number, gap: number): boolean {
  return !ctx.caveT || ctx.caveT.rockDist(x, y) > gap;
}

/** `segs` polar capsules along radius r from angle a0 to a1. */
export function arc(r: number, a0: number, a1: number, rad: number, segs: number): PolarCapsule[] {
  const out: PolarCapsule[] = [];
  for (let s = 0; s < segs; s++) {
    out.push({ r1: r, a1: a0 + ((a1 - a0) * s) / segs, r2: r, a2: a0 + ((a1 - a0) * (s + 1)) / segs, rad });
  }
  return out;
}
