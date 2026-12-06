// What nebula and rift share (#343): the walking routes between nests, the
// spacing check, the room each sector holds, and adding a field to every sector.
import { NEST_RADIUS } from '../../constants';
import { BlockMask, capsuleDist, type Capsule, type FieldSpec, type Terrain } from '../../terrain';
import type { PolarCapsule } from '../frame';
import { inMap, inOpen, rotate, type TerrainCtx } from './context';

export interface FieldCtx {
  t: TerrainCtx;
  /** the walls and cave, for walks and clearance */
  ground: Terrain;
  /** sector 0's walking lines between nests, minus the ends by the nests: flat x, y pairs */
  routes: number[][];
  /** how many fields there were before scattering began (a form's own pieces) */
  fixed: number;
  /** how much open ground each sector holds, about 1 for a medium 3p map's standard sector */
  room: number;
  /** the walls plus every rift so far as rock, for the rift check; rifts are added as they're kept (#314) */
  dryMask: BlockMask | null;
  dryRifts: number;
}

export function fieldContext(t: TerrainCtx, ground: Terrain): FieldCtx {
  const { f, spec } = t;
  const { w, h, P, nests } = f;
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
  // How much ground each sector holds, so a big map gets more than a small one
  // (about 2 clouds and 2 rifts per standard sector on a medium 3p map). Rock
  // takes its share, softened: a cave's open ground is where the eye goes.
  let open = 0, cells = 0;
  for (let y = 20; y < h; y += 40) for (let x = 20; x < w; x += 40, cells++) if (inOpen(t, x, y, 0)) open++;
  const room = ((w * h) / P / 300000) * Math.sqrt(open / cells);
  return { t, ground, routes, fixed: spec.fields.length, room, dryMask: null, dryRifts: 0 };
}

/** A point well along a route and the way the route runs there (and the route and index, for `seam`). */
export function onRoute(fc: FieldCtx): [number, number, number, number, number[], number] | null {
  const { routes, t: { rng } } = fc;
  if (!routes.length) return null;
  const p = routes[rng.int(routes.length)], n = p.length / 2;
  const k = Math.floor(n * rng.range(0.25, 0.75));
  const k0 = Math.max(0, k - 3), k1 = Math.min(n - 1, k + 3);
  const dx = p[k1 * 2] - p[k0 * 2], dy = p[k1 * 2 + 1] - p[k0 * 2 + 1];
  const L = Math.sqrt(dx * dx + dy * dy);
  return L < 1 ? null : [p[k * 2], p[k * 2 + 1], dx / L, dy / L, p, k];
}

/** Far enough from the other fields that they read as separate features (a form's own pieces, like a river, need less). */
export function apart(fc: FieldCtx, x: number, y: number, gap: number): boolean {
  return fc.t.spec.fields.every((o, i) => capsuleDist(o, x, y) > o.r + (i < fc.fixed ? 24 : gap));
}

/** Add a field in every sector if each copy is on the map and passes `check`. */
export function addField(fc: FieldCtx, parts: PolarCapsule[], kind: FieldSpec['kind'], check: (c: Capsule) => boolean): boolean {
  const { t, ground } = fc;
  const { f, spec, points } = t;
  const caps = parts.flatMap((pc) => rotate(f, pc));
  if (!caps.length || !caps.every((c) => inMap(f, c, 0) && check(c))) return false;
  // In caves, nebula sits in open ground.
  if (kind === 'nebula' && !caps.every((c) => inOpen(t, c.x1, c.y1, 0) && inOpen(t, c.x2, c.y2, 0))) return false;
  // Rifts never stand in the way alone: the nests and crystals still connect with every rift treated as rock.
  if (kind === 'rift') {
    const rifts = spec.fields.filter((o) => o.kind === 'rift');
    fc.dryMask ??= new BlockMask(ground);
    fc.dryMask.add(rifts.slice(fc.dryRifts));
    fc.dryRifts = rifts.length;
    const dry = [...points, ...spec.crystals.map((o): [number, number] => [o.x, o.y])];
    if (!fc.dryMask.connected(dry, caps)) return false;
  }
  for (const c of caps) spec.fields.push({ ...c, kind });
  return true;
}
