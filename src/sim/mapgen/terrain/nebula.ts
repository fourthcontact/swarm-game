// Nebula (split out in #343): soft clouds that slow everything inside. Not on
// anyone's capital. Across routes (in caves, the wide openings, not the
// chokes), in a noise map's valleys, round a ring's void, between a spiral's arms.
import { PI, dcos, dsin } from '../../mathx';
import { capsuleDist, type Capsule } from '../../terrain';
import type { PolarCapsule } from '../frame';
import { clearOfCrystals, polarCap } from './context';
import { addField, apart, onRoute, type FieldCtx } from './fields';

/** A soft cloud of 2-3 puffs round (x, y), spread along (nx, ny); now and then a wide bank of 4-5. */
function cloud(fc: FieldCtx, x: number, y: number, nx: number, ny: number, rad: number): PolarCapsule[] {
  const { rng, f } = fc.t;
  const bank = rng.next() < 0.3;
  if (bank) rad *= 1.3;
  const out = [polarCap(f, { x1: x, y1: y, x2: x, y2: y, r: rad })];
  const extra = bank ? 3 + rng.int(2) : 1 + rng.int(2);
  for (let e = 0; e < extra; e++) {
    const s = (e % 2 ? -1 : 1) * rad * rng.range(0.5, 0.9) * (1 + (e >> 1) * 0.8), o = rng.range(-0.3, 0.3) * rad;
    const px = x + nx * s - ny * o, py = y + ny * s + nx * o;
    out.push(polarCap(f, { x1: px, y1: py, x2: px, y2: py, r: rad * rng.range(0.6, 0.9) }));
  }
  return out;
}

/**
 * How many clouds go down (drawn here, so call this before `riftPlacer`), and
 * how to place the k-th. generateTerrain alternates them with the rifts.
 */
export function nebulaPlacer(fc: FieldCtx): { count: number; place: (k: number) => void } {
  const { ground, room, t: tc } = fc;
  const { rng, tp, cp, f, spec, scale, capitals, ring, spiralGap, grid } = tc;
  const { sector, base, pos } = f;
  const valleys: number[] = [];
  if (grid?.height) {
    for (let k = 0; k < grid.rock.length; k++) {
      const r = grid.rAt(Math.floor(k / grid.cols));
      if (!grid.rock[k] && r > 0.3 && r < 0.9) valleys.push(k);
    }
    valleys.sort((p, q) => grid.height![p] - grid.height![q] || p - q);
    valleys.length = Math.max(1, Math.ceil(valleys.length * 0.15));
  }
  const nebulaOk = (c: Capsule) => capitals.every((n) => capsuleDist(c, n.x, n.y) > 90) && clearOfCrystals(spec, c, 8);
  const gen: Record<string, () => PolarCapsule[] | null> = {
    route: () => {
      const at = onRoute(fc);
      if (!at) return null;
      const [x, y, dx, dy] = at;
      if (cp && ground.clearance(x, y) < 45 * scale) return null;
      if (!apart(fc, x, y, 110)) return null;
      const rad = rng.range(36, 56) * scale, side = rng.range(-0.5, 0.5) * rad;
      return cloud(fc, x - dy * side, y + dx * side, -dy, dx, rad);
    },
    valley: () => {
      if (!valleys.length) return null;
      const k = valleys[rng.int(valleys.length)];
      const [x, y] = pos(grid!.rAt(Math.floor(k / grid!.cols)), base + grid!.aAt(k % grid!.cols));
      if (!apart(fc, x, y, 110)) return null;
      const t = rng.range(-PI, PI);
      return cloud(fc, x, y, dcos(t), dsin(t), rng.range(36, 56) * scale);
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
      return cloud(fc, x, y, (x2 - x) / L, (y2 - y) / L, rng.range(34, 50) * scale);
    },
  };
  const first = ring ? 'halo' : spiralGap ? 'arms' : grid?.height ? 'valley' : 'route';
  const count = tp.nebula <= 0 ? 0 : Math.min(8, Math.max(1, Math.round(tp.nebula * rng.range(0.7, 1.15) * room)));
  const place = (k: number) => {
    let ok = false;
    // The form's own spot first, then routes (and valleys on noise maps).
    const order = k === 0 ? [first, 'route'] : grid?.height && k % 2 === 0 ? ['valley', 'route'] : ['route', first];
    for (const g of order) {
      for (let tries = 0; tries < 24 && !ok; tries++) {
        const parts = gen[g]();
        ok = !!parts && addField(fc, parts, 'nebula', nebulaOk);
      }
      if (ok) break;
    }
    // Last resort: anywhere off the capitals.
    for (let tries = 0; tries < 20 && !ok; tries++) {
      const r = rng.range(0.3, 0.8), a = rng.range(-0.5, 0.5) * sector;
      const [x, y] = pos(r, base + a), t = rng.range(-PI, PI);
      if (!apart(fc, x, y, 50)) continue;
      ok = addField(fc, cloud(fc, x, y, dcos(t), dsin(t), rng.range(36, 60) * scale), 'nebula', nebulaOk);
    }
  };
  return { count, place };
}
