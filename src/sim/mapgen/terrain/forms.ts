// Walls (split out in #343): the form's own pieces (#98), then the classic
// layout's bulwark and ridges, then scattered outcrops.
import { BlockMask, Terrain, type Capsule } from '../../terrain';
import type { PolarCapsule } from '../frame';
import { seaOfRift } from '../grids/islands';
import { arc, clearOfCrystals, clearOfNests, inMap, rotate, type TerrainCtx } from './context';

/**
 * Put up every wall. Each candidate feature is added to all sectors at once,
 * then kept only if every nest is still reachable from every other. The walls
 * kept so far are rastered once, not per candidate (#314).
 */
export function placeWalls(ctx: TerrainCtx): void {
  const { rng, tp, cp, f, spec, scale, points, ring, river, spiralGap } = ctx;
  const { w, h, sector } = f;
  const blocked = new BlockMask(new Terrain({ walls: spec.walls, fields: [], crystals: [], cave: spec.cave }, w, h));
  const tryWalls = (parts: PolarCapsule[], gap: number, pad = 30): boolean => {
    const caps = parts.flatMap((pc) => rotate(f, pc));
    if (!caps.every((c) => inMap(f, c, pad) && clearOfNests(f, c, gap) && clearOfCrystals(spec, c, 16))) return false;
    if (!blocked.connected(points, caps)) return false;
    spec.walls = [...spec.walls, ...caps];
    blocked.add(caps);
    return true;
  };

  // ---- forms (#98) ----------------------------------------------------
  // Placed before the scattered terrain, which then has to keep them connected.
  /** Put down one form piece in every sector: walls must keep the map connected; fields just keep off the nests. */
  const formPiece = (parts: PolarCapsule[], kind: 'wall' | 'rift' | 'nebula', gap: number): boolean => {
    if (kind === 'wall') return tryWalls(parts, gap, 200);
    const caps = parts.flatMap((pc) => rotate(f, pc));
    if (!caps.every((c) => clearOfNests(f, c, gap) && clearOfCrystals(spec, c, 10))) return false;
    for (const c of caps) spec.fields.push({ ...c, kind });
    return true;
  };
  if (ring?.kind) {
    // A solid void in the middle that everyone has to go round.
    const { kind, V, rad } = ring;
    // One disc at the center (shared, so it's placed once), plus lobes so it isn't perfectly round.
    const c: Capsule = { x1: w / 2, y1: h / 2, x2: w / 2, y2: h / 2, r: rad };
    if (kind === 'wall') {
      if (clearOfNests(f, c, 30) && blocked.connected(points, [c])) {
        spec.walls = [...spec.walls, c];
        blocked.add([c]);
      }
    } else if (clearOfNests(f, c, 30)) spec.fields.push({ ...c, kind });
    formPiece([{ r1: V * 0.6, a1: rng.range(-0.3, 0.3) * sector, r2: V * 0.6, a2: rng.range(-0.3, 0.3) * sector, rad: rad * 0.55 }], kind, 30);
  } else if (river) {
    // Crossed at 2-3 fords: rock, or a meandering rift you can wade through
    // that pools at some of its bends.
    const { kind, segs, r0, r1, fords, angs } = river;
    for (let k = 0; k < segs; k++) {
      const ra = r0 + ((r1 - r0) * k) / segs, rb = r0 + ((r1 - r0) * (k + 1)) / segs;
      if (fords.has(k)) continue;
      formPiece([{ r1: ra, a1: angs[k], r2: rb, a2: angs[k + 1], rad: (kind === 'wall' ? 24 : rng.range(13, 18)) * scale }], kind, 24);
      if (kind === 'rift' && !fords.has(k + 1) && k + 1 < segs && rng.next() < 0.4) formPiece([{ r1: rb, a1: angs[k + 1], r2: rb, a2: angs[k + 1], rad: rng.range(22, 28) * scale }], 'rift', 24);
    }
  } else if (f.form === 'islands' && f.islands && !cp) {
    seaOfRift(spec, f, scale);
    // Rocks count the sea as blocked, so none lands on the only dry way to a nest (#456: with the
    // sectors true copies, a rock on one bridge is on every sector's).
    const sea = spec.fields.filter((c) => c.kind === 'rift');
    if (blocked.connected(points, sea)) blocked.add(sea);
  } else if (spiralGap && tp.walls > 0) {
    // Walls between the arms, with gaps.
    const segs = 6;
    for (let k = 0; k < segs; k++) {
      if (rng.next() < 0.3) continue;
      const [ra, aa] = spiralGap(k / segs), [rb, ab] = spiralGap((k + 0.8) / segs);
      formPiece([{ r1: ra, a1: aa, r2: rb, a2: ab, rad: rng.range(15, 20) * scale }], 'wall', 34);
    }
  }

  // Full caves are all walls already: only scattered outcrops go on top.
  const fullCave = cp?.mode === 'full' || cp?.mode === 'ca';
  // Forms bring their own structure: no bulwark or border ridges to blur it.
  if (tp.walls > 0 && !fullCave && f.form === 'classic') {
    // Center bulwark: an arc in each sector around the middle nest, with gaps
    // between sectors that become the chokepoints into the center.
    if (rng.next() < 0.55 + 0.35 * tp.walls) {
      for (let tries = 0; tries < 8; tries++) {
        const r = rng.range(0.26, 0.36);
        const span = rng.range(0.42, 0.62) * sector;
        const off = rng.range(-0.12, 0.12) * sector;
        if (tryWalls(arc(r, off - span / 2, off + span / 2, rng.range(14, 20) * scale, 3), 34)) break;
      }
    }
    // Ridges between neighboring sectors: flanks and lanes.
    const ridges = Math.round(tp.walls * rng.range(1, 2));
    for (let k = 0, tries = 0; k < ridges && tries < 30; tries++) {
      const a = (0.5 + rng.range(-0.1, 0.1)) * sector;
      const r1 = rng.range(0.45, 0.62);
      const r2 = r1 + rng.range(0.2, 0.36);
      const bend = rng.range(-0.08, 0.08) * sector;
      if (tryWalls([{ r1, a1: a, r2, a2: a + bend, rad: rng.range(16, 24) * scale }], 40)) k++;
    }
  }
  if (tp.walls > 0) {
    // Outcrops: scattered rocks, some elongated. In caves, fewer: cover inside chambers.
    const rocks = Math.round(tp.walls * rng.range(2.5, 4.5) * (fullCave ? 0.4 : cp?.mode === 'noise' ? 0.3 : f.form !== 'classic' ? 0.6 : 1));
    for (let k = 0, tries = 0; k < rocks && tries < 60; tries++) {
      const r = rng.range(0.3, 0.95);
      const a = rng.range(-0.5, 0.5) * sector;
      const long = rng.next() < 0.5;
      const len = long ? rng.range(0.05, 0.12) : 0;
      const da = long ? rng.range(-0.15, 0.15) * sector : 0;
      if (tryWalls([{ r1: r, a1: a, r2: r + len, a2: a + da, rad: rng.range(16, 32) * scale }], 34)) k++;
    }
  }
}
