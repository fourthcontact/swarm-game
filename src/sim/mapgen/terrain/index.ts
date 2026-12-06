// Terrain for a generated map (#342): walls, crystals, nebula, rift and the
// forms' features. Split up further in #343.
import { NEST_RADIUS } from '../../constants';
import { PI, TAU, datan2, dcos, dsin } from '../../mathx';
import { Rng } from '../../rng';
import { pushSectorCopies } from '../../util';
import { BlockMask, Terrain, capsuleDist, emptyTerrain, type Capsule, type FieldSpec, type TerrainSpec } from '../../terrain';
import { fairestCave } from '../caves';
import { islandDist, type CrystalPlace, type Frame, type PolarCapsule } from '../frame';
import { fieldGrid } from '../grids/field';
import { seaOfRift } from '../grids/islands';
import { bigMap, type CaveParams, type NestSpec, type TerrainParams } from '../params';

/**
 * How high the ground is at a point of a noise or warrens map (0 low to 1
 * high; -1 in rock or off the grid), for tests and dev tools (#114). Kept
 * beside the spec, not in it, so it never goes out with a match.
 */
export const groundHeight = new WeakMap<TerrainSpec, (x: number, y: number) => number>();

export function generateTerrain(rng: Rng, tp: TerrainParams, cp: CaveParams | null, f: Frame): TerrainSpec {
  const spec = emptyTerrain();
  if (tp.walls <= 0 && tp.nebula <= 0 && tp.rifts <= 0 && tp.crystals <= 0 && !cp) return spec;
  const { w, h, P, sector, base, pos, polarOf, nests } = f;
  const scale = f.size === 'small' ? 0.9 : bigMap(f.size) ? 1.15 : 1;

  /** Copy a sector-local feature into every sector. */
  const rotate = (pc: PolarCapsule): Capsule[] => {
    const out: Capsule[] = [];
    pushSectorCopies(f, pc.r1, pc.a1, pc.r2, pc.a2, pc.rad, out);
    return out;
  };
  /** A px capsule in sector 0 (or just over its border), in polar terms for `rotate`. */
  const polarCap = (c: Capsule): PolarCapsule => {
    const [r1, a1] = polarOf(c.x1, c.y1);
    let [r2, a2] = polarOf(c.x2, c.y2);
    if (a2 - a1 > PI) a2 -= TAU;
    else if (a1 - a2 > PI) a2 += TAU;
    return { r1, a1, r2, a2, rad: c.r };
  };
  const inMap = (c: Capsule, pad: number) =>
    Math.min(c.x1, c.x2) - c.r > -pad && Math.max(c.x1, c.x2) + c.r < w + pad &&
    Math.min(c.y1, c.y2) - c.r > -pad && Math.max(c.y1, c.y2) + c.r < h + pad;
  /** Clearance from every nest edge. */
  const clearOfNests = (c: Capsule, gap: number) =>
    nests.every((n) => capsuleDist(c, n.x, n.y) > NEST_RADIUS[n.type] + gap);
  const capitals = nests.slice(0, P);
  const clearOfCrystals = (c: Capsule, gap: number) => spec.crystals.every((o) => capsuleDist(c, o.x, o.y) > o.r + gap);
  const points = nests.map((n): [number, number] => [n.x, n.y]);
  const material = (): 'wall' | 'rift' | 'nebula' | null => (tp.walls > 0 ? 'wall' : tp.rifts > 0 ? 'rift' : tp.nebula > 0 ? 'nebula' : null);
  const R = 30 * scale;

  // ---- form plans (#114) ---------------------------------------------
  // Drawn first: the crystals and fields go where the form's pieces leave room.
  /** ring: the void in the middle, and the polar radius just outside it */
  const ring = f.form === 'ring' ? (() => {
    const kind = material();
    const V = rng.range(0.24, 0.3);
    const rad = V * f.unit * (kind === 'nebula' ? 1.3 : 1);
    return { kind, V, rad, rim: (kind ? rad : 0.3 * f.unit) / f.unit + (R + 34) / f.unit };
  })() : null;
  /** river: bands along every sector border from near the middle out past the edge, crossed at fords */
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
    // The fords by how central they are: the first gets a crystal, the next a rift pool.
    const ford = [...fords].sort((p, q) => Math.abs(at(p).r - 0.55) - Math.abs(at(q).r - 0.55) || p - q).map(at);
    return { kind, segs, r0, r1, fords, angs, ford };
  })() : null;
  /** spiral: the line between two arms, where its walls go */
  const spiralGap = f.arm ? (t: number): [number, number] => [0.3 + 0.66 * t, f.arm!.dir * f.arm!.twist * (0.5 - (0.3 + 0.66 * t - 0.24) / 0.76) + 0.5 * sector] : null;
  // Noise and warrens maps know their ground: valleys and ridges.
  const grid = cp?.mode === 'ca' ? f.caverns : cp?.mode === 'noise' ? fieldGrid(new Rng(rng.int(0x7fffffff)), cp, f) : null;
  /** how high the ground is at polar (r, a): -1 off the grid or in rock */
  const height = (r: number, a: number) => {
    const k = grid?.height ? grid.cellAt(r, a) : -1;
    return k < 0 || grid!.rock[k] ? -1 : grid!.height![k];
  };
  if (grid?.height) groundHeight.set(spec, (x, y) => height(...polarOf(x, y)));

  // ---- crystals (#114) -------------------------------------------------
  // Objectives: a contested one between neighbors (on the border, a ford, the
  // void's rim, the spiral's inner tip, a far chamber or island) and, on dense
  // maps, a safe one near home. Sparse maps have one, worth more.
  const crystalPolar: CrystalPlace[] = [];
  /**
   * `walk` is how far a start is from a spot, `open` whether a crystal fits
   * there. Caves carve round the crystals, and the rift sea leaves them dry,
   * so those maps place them first, by straight lines; open maps place them
   * once the walls are up, by real walks.
   */
  const placeCrystals = (walk: (x: number, y: number, n: NestSpec) => number, open: (x: number, y: number) => boolean) => {
    const want = Math.round(tp.crystals * (f.density > 0.6 || f.form === 'spiral' ? 2 : 1));
    // Open-center layouts put one more in the middle, shared by everyone.
    if (f.centerCrystal) spec.crystals.push({ x: w / 2, y: h / 2, r: 34 * scale });
    const own = nests.map((_, i) => i).filter((i) => f.polar[i].sec === 0 && nests[i].player < 0 && f.polar[i].r > 0);
    /** a spot beside a nest, in its chamber */
    const besideNest = (i: number): [number, number] => {
      const t = rng.range(-PI, PI), d = NEST_RADIUS[nests[i].type] + R + rng.range(52, 76);
      return polarOf(nests[i].x + dcos(t) * d, nests[i].y + dsin(t) * d);
    };
    const cap = nests[0];
    /** On an island's ground (any sector's copy of it) */
    const onIsland = (x: number, y: number) => {
      const [r, a] = polarOf(x, y);
      const sa = a - sector * Math.round(a / sector);
      return f.islands!.some((o) => islandDist(o, r, sa, sector) < o.R * 0.85);
    };
    const toMid = datan2(h / 2 - cap.y, w / 2 - cap.x);
    const chambers = cp?.mode === 'full' && f.form !== 'islands';
    const samplers: Record<'contested' | 'safe', () => [number, number]> = {
      contested: () => {
        if (river) {
          const o = river.ford[0];
          return [o.r + rng.range(-0.03, 0.03), o.a - (R + 30 + rng.range(0, 14)) / (o.r * f.unit)];
        }
        if (ring) return [ring.rim + rng.range(0, 0.05), (0.5 + rng.range(-0.08, 0.08)) * sector];
        if (f.arm) return [0.3 + rng.range(-0.03, 0.05), f.arm.dir * f.arm.twist * 0.42 + rng.range(-0.05, 0.05) * sector];
        if (f.islands && f.islands.length > 1) {
          // The island farthest from home.
          const far = f.islands.slice(1).filter((o) => o.r > 0).sort((p, q) => islandDist(f.islands![0], q.r, q.a, sector) - islandDist(f.islands![0], p.r, p.a, sector))[0];
          if (far) return [far.r + rng.range(-0.4, 0.4) * far.R, far.a + (rng.range(-0.4, 0.4) * far.R) / far.r];
        }
        if (chambers && own.length) {
          // A chamber near the border.
          const near = [...own].sort((p, q) => Math.abs(f.polar[q].a) - Math.abs(f.polar[p].a) || p - q);
          return besideNest(near[rng.int(Math.min(2, near.length))]);
        }
        return [rng.range(0.42, 0.66), (0.5 + rng.range(-0.06, 0.06)) * sector];
      },
      safe: () => {
        if (f.arm) return [0.92 + rng.range(-0.04, 0.02), -f.arm.dir * f.arm.twist * 0.4 + rng.range(-0.05, 0.05) * sector];
        if (f.islands && f.islands.length > 1) {
          const near = f.islands.slice(1).filter((o) => o.r > 0).sort((p, q) => islandDist(f.islands![0], p.r, p.a, sector) - islandDist(f.islands![0], q.r, q.a, sector))[0];
          if (near) return [near.r + rng.range(-0.4, 0.4) * near.R, near.a + (rng.range(-0.4, 0.4) * near.R) / near.r];
        }
        if (chambers && own.length) {
          const near = [...own].sort((p, q) => (nests[p].x - cap.x) ** 2 + (nests[p].y - cap.y) ** 2 - ((nests[q].x - cap.x) ** 2 + (nests[q].y - cap.y) ** 2) || p - q);
          return besideNest(near[rng.int(Math.min(2, near.length))]);
        }
        // Inward from the capital, a short walk away.
        const t = toMid + rng.range(-1.1, 1.1), d = rng.range(115, 175) * scale;
        return polarOf(cap.x + dcos(t) * d, cap.y + dsin(t) * d);
      },
    };
    /** Every copy clear of the nests, the map edge and the other crystals, and each start's nearest about as far off. */
    /** The copies of a crystal at (r, a), and how unevenly the starts then reach their nearest: null if they don't fit. */
    const fits = (r: number, a: number, gap: number, loose = false): { spots: Capsule[]; spread: number } | null => {
      const room = (x: number, y: number) =>
        x > R - 20 && x < w - R + 20 && y > R - 20 && y < h - R + 20 &&
        open(x, y) &&
        (!ring?.kind || (x - w / 2) ** 2 + (y - h / 2) ** 2 > (ring.rad + R + 24) ** 2) &&
        (loose || !f.islands || onIsland(x, y)) &&
        nests.every((n) => (n.x - x) ** 2 + (n.y - y) ** 2 > (R + NEST_RADIUS[n.type] + gap) ** 2) &&
        spec.crystals.every((o) => (o.x - x) ** 2 + (o.y - y) ** 2 > (R * 4) ** 2);
      const spots = rotate({ r1: r, a1: a, r2: r, a2: a, rad: R });
      if (!spots.every((c) => room(c.x1, c.y1))) return null;
      // The ellipse stretches each sector its own way: put every other copy
      // as far from its two nearest starts as sector 0's is from its own two,
      // where those two circles cross (nearest the turned copy).
      if (P > 2) {
        const c0 = spots[0];
        const d0 = capitals.map((n, i) => ({ i, d: Math.sqrt((n.x - c0.x1) ** 2 + (n.y - c0.y1) ** 2) })).sort((p, q) => p.d - q.d || p.i - q.i);
        const [u, v] = d0;
        for (let k = 1; k < P; k++) {
          const A = capitals[(u.i + k) % P], B = capitals[(v.i + k) % P], c = spots[k];
          const dx = B.x - A.x, dy = B.y - A.y, d = Math.sqrt(dx * dx + dy * dy);
          if (d > u.d + v.d || d < Math.abs(u.d - v.d) || d < 1) continue;
          const t = (u.d * u.d - v.d * v.d + d * d) / (2 * d), hh = Math.sqrt(Math.max(0, u.d * u.d - t * t));
          const mx = A.x + (dx * t) / d, my = A.y + (dy * t) / d;
          let best: [number, number] | null = null, bd = 200 * 200;
          for (const sgn of [-1, 1]) {
            const x = mx - (sgn * dy * hh) / d, y = my + (sgn * dx * hh) / d;
            const e = (x - c.x1) ** 2 + (y - c.y1) ** 2;
            if (e < bd && room(x, y)) [best, bd] = [[x, y], e];
          }
          if (best) [c.x1, c.y1, c.x2, c.y2] = [best[0], best[1], best[0], best[1]];
        }
      }
      const all = [...spec.crystals.map((o) => [o.x, o.y]), ...spots.map((c) => [c.x1, c.y1])];
      const d = capitals.map((n) => Math.min(...all.map(([x, y]) => walk(x, y, n))));
      return { spots, spread: Math.max(...d) / Math.min(...d) };
    };
    const roles: ('contested' | 'safe')[] = Array.from({ length: want }, (_, k) => (k === 1 ? 'safe' : 'contested'));
    // Islands share their ground, and a river's banks are narrow: there a crystal may sit closer to the nests.
    const gap = f.islands || river ? 24 : 50;
    for (const role of roles) {
      // A few spots that fit: of the fair ones, the highest ground (on noise
      // and warrens maps, ridges and pocket mouths); failing that the fairest.
      // If the role finds no room, anywhere on the border.
      type Spot = { r: number; a: number; spots: Capsule[]; spread: number; score: number };
      const found: Spot[] = [];
      for (let t = 0; t < 60 && found.length < 10; t++) {
        const plain = t >= 40;
        const [r, a] = plain ? [rng.range(0.42, 0.66), (0.5 + rng.range(-0.06, 0.06)) * sector] : samplers[role]();
        const fit = fits(r, a, plain ? 50 : gap, plain);
        if (fit) found.push({ r, a, ...fit, score: height(r, a) });
      }
      // None fair: look wider through the sector, and on a crowded map closer to the nests.
      for (let t = 0; t < 80 && !found.some((o) => o.spread <= 1.12); t++) {
        const r = rng.range(0.35, 0.8), a = rng.range(-0.5, 0.5) * sector;
        // (Off the islands too, as a last resort: the sea leaves a crystal dry ground.)
        const fit = fits(r, a, t < 40 ? gap : Math.min(gap, 25), t >= 40);
        if (fit) found.push({ r, a, ...fit, score: height(r, a) });
      }
      const fair = found.filter((o) => o.spread <= 1.12);
      const best = fair.length ? fair.reduce((p, q) => (q.score > p.score ? q : p)) : found.length ? found.reduce((p, q) => (q.spread < p.spread ? q : p)) : null;
      if (!best) continue;
      for (const c of best.spots) spec.crystals.push({ x: c.x1, y: c.y1, r: R });
      crystalPolar.push({ r: best.r, a: best.a, at: best.spots.map((c) => [c.x1, c.y1]) });
    }
    // Two a sector share the yield; one alone on a sparse map is worth more.
    const value = crystalPolar.length >= 2 ? 0.75 : f.density < 0.35 ? 1.5 : 1;
    if (value !== 1) for (const c of spec.crystals) if (c.x !== w / 2 || c.y !== h / 2) c.value = value;
  };
  const early = !!cp || f.form === 'islands';
  if (tp.crystals > 0 && early) placeCrystals((x, y, n) => Math.sqrt((x - n.x) ** 2 + (y - n.y) ** 2), () => true);

  // ---- caves ------------------------------------------------------------
  // Carved before the walls, so wall checks see the rock.
  if (cp) spec.cave = fairestCave(rng, cp, f, crystalPolar, spec.crystals[0]?.r ?? 0, scale, grid);
  const caveT = spec.cave ? new Terrain(spec, w, h) : null;
  /** open cave ground at least `gap` from rock (always true on open maps) */
  const inOpen = (x: number, y: number, gap: number) => !caveT || caveT.rockDist(x, y) > gap;
  // ---- walls ----------------------------------------------------------
  // Each candidate feature is added to all sectors at once, then kept only if
  // every nest is still reachable from every other. The walls kept so far
  // are rastered once, not per candidate (#314).
  const blocked = new BlockMask(new Terrain({ walls: spec.walls, fields: [], crystals: [], cave: spec.cave }, w, h));
  const tryWalls = (parts: PolarCapsule[], gap: number, pad = 30): boolean => {
    const caps = parts.flatMap(rotate);
    if (!caps.every((c) => inMap(c, pad) && clearOfNests(c, gap) && clearOfCrystals(c, 16))) return false;
    if (!blocked.connected(points, caps)) return false;
    spec.walls = [...spec.walls, ...caps];
    blocked.add(caps);
    return true;
  };
  const arc = (r: number, a0: number, a1: number, rad: number, segs: number): PolarCapsule[] => {
    const out: PolarCapsule[] = [];
    for (let s = 0; s < segs; s++) {
      out.push({ r1: r, a1: a0 + ((a1 - a0) * s) / segs, r2: r, a2: a0 + ((a1 - a0) * (s + 1)) / segs, rad });
    }
    return out;
  };

  // ---- forms (#98) ----------------------------------------------------
  // Placed before the scattered terrain, which then has to keep them connected.
  /** Put down one form piece in every sector: walls must keep the map connected; fields just keep off the nests. */
  const formPiece = (parts: PolarCapsule[], kind: 'wall' | 'rift' | 'nebula', gap: number): boolean => {
    if (kind === 'wall') return tryWalls(parts, gap, 200);
    const caps = parts.flatMap(rotate);
    if (!caps.every((c) => clearOfNests(c, gap) && clearOfCrystals(c, 10))) return false;
    for (const c of caps) spec.fields.push({ ...c, kind });
    return true;
  };
  if (ring?.kind) {
    // A solid void in the middle that everyone has to go round.
    const { kind, V, rad } = ring;
    // One disc at the center (shared, so it's placed once), plus lobes so it isn't perfectly round.
    const c: Capsule = { x1: w / 2, y1: h / 2, x2: w / 2, y2: h / 2, r: rad };
    if (kind === 'wall') {
      if (clearOfNests(c, 30) && blocked.connected(points, [c])) {
        spec.walls = [...spec.walls, c];
        blocked.add([c]);
      }
    } else if (clearOfNests(c, 30)) spec.fields.push({ ...c, kind });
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

  const ground = new Terrain({ walls: spec.walls, fields: [], crystals: [], cave: spec.cave }, w, h);
  if (tp.crystals > 0 && !early) {
    placeCrystals(
      (x, y, n) => ground.pathDist(x, y, n.x, n.y, 0),
      (x, y) => ground.clearance(x, y) > R + 16 && spec.fields.every((o) => o.kind !== 'rift' || capsuleDist(o, x, y) > o.r + R + 10),
    );
  }

  // ---- routes (#114) --------------------------------------------------
  // The walking lines from each of sector 0's nests to its two nearest, minus
  // the ends by the nests: where a field makes a choice, go round or through.
  const routes: number[][] = [];
  nests.forEach((a, i) => {
    if (f.polar[i].sec !== 0) return;
    const near = nests.map((b, j) => ({ j, d: (a.x - b.x) ** 2 + (a.y - b.y) ** 2 })).filter((o) => o.j !== i).sort((p, q) => p.d - q.d || p.j - q.j);
    for (const { j } of near.slice(0, 2)) {
      // Walked from the far end, so one flow field (toward `a`) serves both.
      const b = nests[j];
      const tr = ground.trace(b.x, b.y, a.x, a.y, 0);
      const ka = NEST_RADIUS[a.type] + 50, kb = NEST_RADIUS[b.type] + 50;
      const mid: number[] = [];
      for (let k = 0; k < tr.length; k += 2) {
        const x = tr[k], y = tr[k + 1];
        if ((x - a.x) ** 2 + (y - a.y) ** 2 > ka * ka && (x - b.x) ** 2 + (y - b.y) ** 2 > kb * kb) mid.push(x, y);
      }
      if (mid.length >= 8) routes.push(mid);
    }
  });
  /** A point well along a route and the way the route runs there (and the route and index, for `seam`). */
  const onRoute = (): [number, number, number, number, number[], number] | null => {
    if (!routes.length) return null;
    const p = routes[rng.int(routes.length)], n = p.length / 2;
    const k = Math.floor(n * rng.range(0.25, 0.75));
    const k0 = Math.max(0, k - 3), k1 = Math.min(n - 1, k + 3);
    const dx = p[k1 * 2] - p[k0 * 2], dy = p[k1 * 2 + 1] - p[k0 * 2 + 1];
    const L = Math.sqrt(dx * dx + dy * dy);
    return L < 1 ? null : [p[k * 2], p[k * 2 + 1], dx / L, dy / L, p, k];
  };
  /** Far enough from the other fields that they read as separate features (a form's own pieces, like a river, need less). */
  const fixed = spec.fields.length;
  const apart = (x: number, y: number, gap: number) => spec.fields.every((o, i) => capsuleDist(o, x, y) > o.r + (i < fixed ? 24 : gap));

  // ---- fields ---------------------------------------------------------
  /** The walls plus every rift so far as rock, for the rift check below; rifts are added as they're kept (#314). */
  let dryMask: BlockMask | null = null;
  let dryRifts = 0;
  const addField = (parts: PolarCapsule[], kind: FieldSpec['kind'], check: (c: Capsule) => boolean): boolean => {
    const caps = parts.flatMap(rotate);
    if (!caps.length || !caps.every((c) => inMap(c, 0) && check(c))) return false;
    // In caves, nebula sits in open ground.
    if (kind === 'nebula' && !caps.every((c) => inOpen(c.x1, c.y1, 0) && inOpen(c.x2, c.y2, 0))) return false;
      // Rifts never stand in the way alone: the nests and crystals still connect with every rift treated as rock.
    if (kind === 'rift') {
      const rifts = spec.fields.filter((o) => o.kind === 'rift');
      dryMask ??= new BlockMask(ground);
      dryMask.add(rifts.slice(dryRifts));
      dryRifts = rifts.length;
      const dry = [...points, ...spec.crystals.map((o): [number, number] => [o.x, o.y])];
      if (!dryMask.connected(dry, caps)) return false;
    }
    for (const c of caps) spec.fields.push({ ...c, kind });
    return true;
  };
  const nebulaOk = (c: Capsule) => capitals.every((n) => capsuleDist(c, n.x, n.y) > 90) && clearOfCrystals(c, 8);
  const riftOk = (c: Capsule) => nests.every((n) => capsuleDist(c, n.x, n.y) > NEST_RADIUS[n.type] + 40) && clearOfCrystals(c, 10);
  /** A hot zone (#58) may lap a crystal's hold ring, but never its core. */
  const hotOk = (c: Capsule) => nests.every((n) => capsuleDist(c, n.x, n.y) > NEST_RADIUS[n.type] + 40) && spec.crystals.every((o) => capsuleDist(c, o.x, o.y) > c.r + o.r * 0.5);
  /** A soft cloud of 2-3 puffs round (x, y), spread along (nx, ny); now and then a wide bank of 4-5. */
  const cloud = (x: number, y: number, nx: number, ny: number, rad: number): PolarCapsule[] => {
    const bank = rng.next() < 0.3;
    if (bank) rad *= 1.3;
    const out = [polarCap({ x1: x, y1: y, x2: x, y2: y, r: rad })];
    const extra = bank ? 3 + rng.int(2) : 1 + rng.int(2);
    for (let e = 0; e < extra; e++) {
      const s = (e % 2 ? -1 : 1) * rad * rng.range(0.5, 0.9) * (1 + (e >> 1) * 0.8), o = rng.range(-0.3, 0.3) * rad;
      const px = x + nx * s - ny * o, py = y + ny * s + nx * o;
      out.push(polarCap({ x1: px, y1: py, x2: px, y2: py, r: rad * rng.range(0.6, 0.9) }));
    }
    return out;
  };
  /** A rift across a route at (x, y) running (dx, dy): a curve, a broken line, a fork, or a pool. */
  const riftAcross = (x: number, y: number, dx: number, dy: number): Capsule[] => {
    const nx = -dy, ny = dx;
    // Caves clip a long line to stubs, so they lean to pools.
    const shape = rng.pick(spec.cave ? (['pool', 'pool', 'curve', 'fork'] as const) : (['curve', 'curve', 'broken', 'fork', 'pool'] as const));
    const out: Capsule[] = [];
    if (shape === 'pool') {
      // A few wide, overlapping blobs.
      const n = 2 + rng.int(3);
      for (let k = 0; k < n; k++) {
        const ox = x + rng.range(-26, 26) * scale, oy = y + rng.range(-26, 26) * scale;
        const t = rng.range(-PI, PI), l = rng.range(0, 24) * scale;
        out.push({ x1: ox, y1: oy, x2: ox + dcos(t) * l, y2: oy + dsin(t) * l, r: rng.range(17, 25) * scale });
      }
      return out;
    }
    // A bowed line across the route, off-center so one way round is shorter.
    const rad = rng.range(11, 16) * scale;
    const L = rng.range(100, 170) * scale, bow = rng.range(-0.35, 0.35) * L, shift = rng.range(-0.3, 0.3) * L;
    const segs = 5;
    const at = (s: number): [number, number] => {
      const u = (s / segs) * 2 - 1;
      const along = shift + (u * L) / 2, off = bow * (1 - u * u);
      return [x + nx * along + dx * off, y + ny * along + dy * off];
    };
    const gap = shape === 'broken' ? 1 + rng.int(segs - 2) : -1;
    for (let s = 0; s < segs; s++) {
      if (s === gap) continue;
      const [x1, y1] = at(s), [x2, y2] = at(s + 1);
      out.push({ x1, y1, x2, y2, r: rad });
    }
    if (shape === 'fork') {
      // A branch off one joint, back along the route a way.
      const [bx, by] = at(1 + rng.int(segs - 1));
      const side = rng.next() < 0.5 ? -1 : 1, spin = rng.next() < 0.5 ? -1 : 1;
      const l = L * rng.range(0.3, 0.45);
      const ex = side * dx + spin * 0.7 * nx, ey = side * dy + spin * 0.7 * ny, el = Math.sqrt(ex * ex + ey * ey);
      const [mx, my] = [bx + (ex / el) * l * 0.5, by + (ey / el) * l * 0.5];
      out.push({ x1: bx, y1: by, x2: mx, y2: my, r: rad * 0.9 });
      out.push({ x1: mx, y1: my, x2: mx + (dx * side * l) / 2, y2: my + (dy * side * l) / 2, r: rad * 0.8 });
    }
    // In caves, only the stretch in open ground.
    return out.filter((c) => inOpen(c.x1, c.y1, 0) && inOpen(c.x2, c.y2, 0));
  };

  // Nebula: soft clouds that slow everything inside. Not on anyone's capital.
  // Across routes (in caves, the wide openings, not the chokes), in a noise
  // map's valleys, round a ring's void, between a spiral's arms.
  const valleys: number[] = [];
  if (grid?.height) {
    for (let k = 0; k < grid.rock.length; k++) {
      const r = grid.rAt(Math.floor(k / grid.cols));
      if (!grid.rock[k] && r > 0.3 && r < 0.9) valleys.push(k);
    }
    valleys.sort((p, q) => grid.height![p] - grid.height![q] || p - q);
    valleys.length = Math.max(1, Math.ceil(valleys.length * 0.15));
  }
  const nebulaGen: Record<string, () => PolarCapsule[] | null> = {
    route: () => {
      const at = onRoute();
      if (!at) return null;
      const [x, y, dx, dy] = at;
      if (cp && ground.clearance(x, y) < 45 * scale) return null;
      if (!apart(x, y, 110)) return null;
      const rad = rng.range(36, 56) * scale, side = rng.range(-0.5, 0.5) * rad;
      return cloud(x - dy * side, y + dx * side, -dy, dx, rad);
    },
    valley: () => {
      if (!valleys.length) return null;
      const k = valleys[rng.int(valleys.length)];
      const [x, y] = pos(grid!.rAt(Math.floor(k / grid!.cols)), base + grid!.aAt(k % grid!.cols));
      if (!apart(x, y, 110)) return null;
      const t = rng.range(-PI, PI);
      return cloud(x, y, dcos(t), dsin(t), rng.range(36, 56) * scale);
    },
    halo: () => {
      if (!ring || ring.kind === 'nebula') return null;
      // A few puffs strung round the void's rim.
      const r = ring.rim * rng.range(0.92, 1.02), a0 = rng.range(-0.5, 0.5) * sector, step = 46 / (r * f.unit);
      const n = 2 + rng.int(2), rad = rng.range(30, 40) * scale;
      return Array.from({ length: n }, (_, k) => ({ r1: r, a1: a0 + k * step, r2: r, a2: a0 + k * step, rad: rad * (k % 2 ? 0.8 : 1) }));
    },
    arms: () => {
      if (!spiralGap) return null;
      const t = rng.range(0.15, 0.85);
      const [r, a] = spiralGap(t), [r2, a2] = spiralGap(t + 0.08);
      const [x, y] = pos(r, base + a), [x2, y2] = pos(r2, base + a2);
      const L = Math.sqrt((x2 - x) ** 2 + (y2 - y) ** 2) || 1;
      return cloud(x, y, (x2 - x) / L, (y2 - y) / L, rng.range(34, 50) * scale);
    },
  };
  const firstNebula = ring ? 'halo' : spiralGap ? 'arms' : grid?.height ? 'valley' : 'route';
  // How much ground each sector holds, so a big map gets more than a small one
  // (about 2 clouds and 2 rifts per standard sector on a medium 3p map). Rock
  // takes its share, softened: a cave's open ground is where the eye goes.
  let open = 0, cells = 0;
  for (let y = 20; y < h; y += 40) for (let x = 20; x < w; x += 40, cells++) if (inOpen(x, y, 0)) open++;
  const room = ((w * h) / P / 300000) * Math.sqrt(open / cells);
  const clouds = tp.nebula <= 0 ? 0 : Math.min(8, Math.max(1, Math.round(tp.nebula * rng.range(0.7, 1.15) * room)));
  const placeNebula = (k: number) => {
    let ok = false;
    // The form's own spot first, then routes (and valleys on noise maps).
    const order = k === 0 ? [firstNebula, 'route'] : grid?.height && k % 2 === 0 ? ['valley', 'route'] : ['route', firstNebula];
    for (const g of order) {
      for (let tries = 0; tries < 24 && !ok; tries++) {
        const parts = nebulaGen[g]();
        ok = !!parts && addField(parts, 'nebula', nebulaOk);
      }
      if (ok) break;
    }
    // Last resort: anywhere off the capitals.
    for (let tries = 0; tries < 20 && !ok; tries++) {
      const r = rng.range(0.3, 0.8), a = rng.range(-0.5, 0.5) * sector;
      const [x, y] = pos(r, base + a), t = rng.range(-PI, PI);
      if (!apart(x, y, 50)) continue;
      ok = addField(cloud(x, y, dcos(t), dsin(t), rng.range(36, 60) * scale), 'nebula', nebulaOk);
    }
  };

  // Rifts: damaging ground across the routes, in varied shapes: you wade
  // through or go round. A ring gets a broken arc round its void, a rock
  // river a pool on one of its fords. Never on a nest, never the only way.
  const riftGen: Record<string, () => PolarCapsule[] | null> = {
    route: () => {
      const at = onRoute();
      if (!at || !apart(at[0], at[1], 70)) return null;
      const caps = riftAcross(at[0], at[1], at[2], at[3]);
      return caps.length >= 2 || (caps.length === 1 && caps[0].r > 15) ? caps.map(polarCap) : null;
    },
    // A hot zone (#58): an arc or pool lapping a crystal's edge, so holding it means standing by the burn.
    crystal: () => {
      const own = spec.crystals.filter((o) => o.x !== w / 2 || o.y !== h / 2);
      if (!own.length) return null;
      const cr = own[rng.int(own.length)];
      const rad = rng.range(11, 15) * scale, R = cr.r + rad * 0.5 + 4, t0 = rng.range(-PI, PI);
      const caps: Capsule[] = [];
      if (rng.next() < 0.6) {
        const span = rng.range(1.05, 1.9), segs = 3;
        for (let s = 0; s < segs; s++) {
          const a = t0 + (span * s) / segs, b = t0 + (span * (s + 1)) / segs;
          caps.push({ x1: cr.x + dcos(a) * R, y1: cr.y + dsin(a) * R, x2: cr.x + dcos(b) * R, y2: cr.y + dsin(b) * R, r: rad });
        }
      } else {
        for (let k = 0; k < 2; k++) {
          const a = t0 + (k - 0.5) * 0.5, d = R + rad * 0.4;
          const px = cr.x + dcos(a) * d, py = cr.y + dsin(a) * d;
          caps.push({ x1: px, y1: py, x2: px, y2: py, r: rad * 1.3 });
        }
      }
      return caps.every((c) => inOpen(c.x1, c.y1, 0) && inOpen(c.x2, c.y2, 0)) ? caps.map(polarCap) : null;
    },
    // In caves, a stretch of tunnel runs hot: the short way burns, the long way round is dry.
    seam: () => {
      const at = onRoute();
      if (!spec.cave || !at || !apart(at[0], at[1], 70)) return null;
      const [, , , , p, k] = at, n = p.length / 2;
      const half = rng.range(80, 150) * scale, rad = rng.range(11, 15) * scale;
      const walk = (dir: number): [number, number][] => {
        const out: [number, number][] = [];
        let d = 0, last = 0;
        for (let j = k + dir; j >= 0 && j < n && d < half; j += dir) {
          d += Math.sqrt((p[j * 2] - p[(j - dir) * 2]) ** 2 + (p[j * 2 + 1] - p[(j - dir) * 2 + 1]) ** 2);
          if (d - last >= 28 || d >= half) {
            out.push([p[j * 2], p[j * 2 + 1]]);
            last = d;
          }
        }
        return out;
      };
      const pts = [...walk(-1).reverse(), [p[k * 2], p[k * 2 + 1]] as [number, number], ...walk(1)];
      if (pts.length < 3) return null;
      const caps = pts.slice(1).map(([x2, y2], i) => ({ x1: pts[i][0], y1: pts[i][1], x2, y2, r: rad }));
      return caps.every((c) => inOpen(c.x1, c.y1, 0) && inOpen(c.x2, c.y2, 0)) ? caps.map(polarCap) : null;
    },
    arc: () => {
      if (!ring || ring.kind === 'rift') return null;
      const r = ring.rim + rng.range(0.04, 0.1), a0 = rng.range(-0.5, 0.2) * sector, span = rng.range(0.25, 0.4) * sector;
      const parts = arc(r, a0, a0 + span, rng.range(9, 12) * scale, 4);
      parts.splice(1 + rng.int(2), 1);
      // Clear of the halo's puffs.
      return parts.every((p) => apart(...pos(p.r1, base + p.a1), 24) && apart(...pos(p.r2, base + p.a2), 24)) ? parts : null;
    },
    ford: () => {
      const o = river?.kind === 'wall' ? river.ford[1] : undefined;
      if (!o) return null;
      const [x, y] = pos(o.r, base + o.a);
      return Array.from({ length: 2 + rng.int(2) }, () => {
        const px = x + rng.range(-20, 20) * scale, py = y + rng.range(-20, 20) * scale;
        return polarCap({ x1: px, y1: py, x2: px, y2: py, r: rng.range(16, 22) * scale });
      });
    },
  };
  const firstRift = ring ? 'arc' : river?.kind === 'wall' ? 'ford' : 'route';
  // A rift sea or a rift river is the map's rift already.
  const rifts = (f.form === 'islands' && !cp) || river?.kind === 'rift' || tp.rifts <= 0 ? 0 : Math.min(6, Math.max(1, Math.round(tp.rifts * rng.range(0.8, 1.3) * room)));
  const placeRift = (k: number) => {
    let ok = false;
    const more = spec.cave && k % 2 === 0 ? ['seam', 'route'] : ['route'];
    // About one rift in four laps a crystal; on maps with few, maybe the last.
    const hot = k > 0 && (k % 4 === 3 || (rifts < 4 && k === rifts - 1 && rng.next() < 0.5));
    for (const g of k === 0 ? [firstRift, ...more] : hot ? ['crystal', ...more] : more) {
      for (let tries = 0; tries < 24 && !ok; tries++) {
        const parts = riftGen[g]();
        ok = !!parts && addField(parts, 'rift', g === 'crystal' ? hotOk : riftOk);
      }
      if (ok) break;
    }
    // Last resort, for the first: a bowed strip anywhere off the nests. The rest go across routes or not at all.
    for (let tries = 0; tries < 20 && !ok && k === 0; tries++) {
      const [x, y] = pos(rng.range(0.32, 0.75), base + rng.range(-0.45, 0.45) * sector), t = rng.range(-PI, PI);
      if (!apart(x, y, 50)) continue;
      const caps = riftAcross(x, y, dcos(t), dsin(t));
      ok = caps.length > 0 && addField(caps.map(polarCap), 'rift', riftOk);
    }
  };
  // In turns, so neither crowds the other out.
  for (let k = 0; k < Math.max(clouds, rifts); k++) {
    if (k < clouds) placeNebula(k);
    if (k < rifts) placeRift(k);
  }

  return spec;
}
