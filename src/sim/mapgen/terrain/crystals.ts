// Crystals (#114, split out in #343). Objectives: a contested one between
// neighbors (on the border, a ford, the void's rim, the spiral's inner tip, a
// far chamber or island) and, on dense maps, a safe one near home. Sparse maps
// have one, worth more.
import { NEST_RADIUS } from '../../constants';
import { PI, datan2, dcos, dsin } from '../../mathx';
import type { Capsule } from '../../terrain';
import { islandDist, slotSpread } from '../frame';
import type { NestSpec } from '../params';
import { heightAt, rotate, type TerrainCtx } from './context';

/**
 * `walk` is how far a start is from a spot, `open` whether a crystal fits
 * there. Caves carve round the crystals, and the rift sea leaves them dry,
 * so those maps place them first, by straight lines; open maps place them
 * once the walls are up, by real walks.
 */
export function placeCrystals(ctx: TerrainCtx, walk: (x: number, y: number, n: NestSpec) => number, open: (x: number, y: number) => boolean): void {
  const { rng, tp, cp, f, spec, scale, R, capitals, ring, river, crystalPolar } = ctx;
  const { w, h, P, m, caps, sector, polarOf, nests } = f;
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
  /** The copies of a crystal at (r, a), and how unevenly the starts then reach their nearest: null if they don't fit. */
  const fits = (r: number, a: number, gap: number, loose = false): { spots: Capsule[]; spread: number } | null => {
    // Every copy clear of the nests, the map edge and the other crystals.
    const room = (x: number, y: number) =>
      x > R - 20 && x < w - R + 20 && y > R - 20 && y < h - R + 20 &&
      open(x, y) &&
      (!ring?.kind || (x - w / 2) ** 2 + (y - h / 2) ** 2 > (ring.rad + R + 24) ** 2) &&
      (loose || !f.islands || onIsland(x, y)) &&
      nests.every((n) => (n.x - x) ** 2 + (n.y - y) ** 2 > (R + NEST_RADIUS[n.type] + gap) ** 2) &&
      spec.crystals.every((o) => (o.x - x) ** 2 + (o.y - y) ** 2 > (R * 4) ** 2);
    const spots = rotate(f, { r1: r, a1: a, r2: r, a2: a, rad: R });
    if (!spots.every((c) => room(c.x1, c.y1))) return null;
    // The ellipse stretches each sector its own way: put every other copy
    // as far from its two nearest starts as sector 0's is from its own two,
    // where those two circles cross (nearest the turned copy).
    if (P > 2) {
      const c0 = spots[0];
      const d0 = capitals.map((n, i) => ({ i, d: Math.sqrt((n.x - c0.x1) ** 2 + (n.y - c0.y1) ** 2) })).sort((p, q) => p.d - q.d || p.i - q.i);
      const [u, v] = d0;
      for (let k = 1; k < P; k++) {
        const A = capitals[(u.i + k * m) % caps], B = capitals[(v.i + k * m) % caps], c = spots[k];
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
    return { spots, spread: slotSpread(d, m) };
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
      if (fit) found.push({ r, a, ...fit, score: heightAt(ctx, r, a) });
    }
    // None fair: look wider through the sector, and on a crowded map closer to the nests.
    for (let t = 0; t < 80 && !found.some((o) => o.spread <= 1.12); t++) {
      const r = rng.range(0.35, 0.8), a = rng.range(-0.5, 0.5) * sector;
      // (Off the islands too, as a last resort: the sea leaves a crystal dry ground.)
      const fit = fits(r, a, t < 40 ? gap : Math.min(gap, 25), t >= 40);
      if (fit) found.push({ r, a, ...fit, score: heightAt(ctx, r, a) });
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
}
