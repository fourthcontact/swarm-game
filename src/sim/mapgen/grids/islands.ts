// The islands form's ground (#342): its cells as capsules, and on an open map
// the sea of rift round them, crossed by bridges.
import { NEST_RADIUS } from '../../constants';
import { UnionFind } from '../../util';
import { capsuleDist, type Capsule, type TerrainSpec } from '../../terrain';
import { islandDist, type Frame, type Island } from '../frame';
import { fieldCaps, polarGrid } from './polar';

/** The islands' ground as capsules in every sector: the cells within their radius (#98). */
export function islandCaps(f: Frame, cell: number): Capsule[] {
  const isl = f.islands!;
  const g = polarGrid(f, 0, Math.max(...isl.map((o) => o.r + o.R)) + 0.05, cell);
  return fieldCaps(g, f, (k) => isl.some((o) => islandDist(o, g.rAt(Math.floor(k / g.cols)), g.aAt(k % g.cols), f.sector) < o.R), 0.72, cell);
}

/**
 * The islands form on an open map (#98): a sea of rift round the islands,
 * crossed by clear bridges. The bridges join each sector's islands in a tree
 * (shortest first), plus the shortest one across the border to the next
 * sector, so every island is reachable without wading. The sea is laid on a
 * polar grid out past the map's corners, as rift capsules in every sector.
 */
export function seaOfRift(spec: TerrainSpec, f: Frame, scale: number): void {
  const { P, sector, base, pos, nests, w, h } = f;
  const isl = f.islands!;
  // Bridges, as px capsules in every sector.
  const at = (o: Island, shift = 0) => pos(o.r, base + o.a + shift);
  const edges: { i: number; j: number; cross: boolean; d: number }[] = [];
  for (let i = 0; i < isl.length; i++) {
    for (let j = 0; j < isl.length; j++) {
      for (const cross of [false, true]) {
        if ((!cross && j <= i) || (cross && (isl[i].r === 0 || isl[j].r === 0))) continue;
        const [x1, y1] = at(isl[i]), [x2, y2] = at(isl[j], cross ? sector : 0);
        edges.push({ i, j, cross, d: Math.sqrt((x1 - x2) ** 2 + (y1 - y2) ** 2) });
      }
    }
  }
  edges.sort((a, b) => a.d - b.d);
  const sets = new UnionFind(isl.length);
  const chosen: typeof edges = [];
  for (const e of edges) {
    if (e.cross || !sets.union(e.i, e.j)) continue;
    chosen.push(e);
  }
  const cross = edges.find((e) => e.cross);
  if (cross) chosen.push(cross);
  const half = 22 * scale;
  const bridges: Capsule[] = [];
  for (const e of chosen) {
    for (let k = 0; k < P; k++) {
      const [x1, y1] = at(isl[e.i], k * sector), [x2, y2] = at(isl[e.j], (k + (e.cross ? 1 : 0)) * sector);
      bridges.push({ x1, y1, x2, y2, r: half });
    }
  }
  // Landings (#212): a dry strip from each sector border's edge, where wild swarms
  // come in, to the nearest island, so they reach the map without wading the sea.
  // Wider than a bridge: a whole swarm lands on it.
  const near = isl.reduce((b, o) => (islandDist(o, 1.05, sector / 2, sector) - o.R < islandDist(b, 1.05, sector / 2, sector) - b.R ? o : b));
  for (let k = 0; k < P; k++) {
    const a = base + (k + 0.5) * sector;
    const [x1, y1] = pos(1.3, a), [ex, ey] = pos(1.05, a);
    const [p, q] = [at(near, k * sector), at(near, (k + 1) * sector)];
    const [x2, y2] = (p[0] - ex) ** 2 + (p[1] - ey) ** 2 <= (q[0] - ex) ** 2 + (q[1] - ey) ** 2 ? p : q;
    bridges.push({ x1, y1, x2, y2, r: Math.max(half, 48) });
  }
  // The sea: every cell off the islands, the bridges, the nests and the crystals.
  const cell = 30;
  const g = polarGrid(f, 0, 1.8, cell);
  const { rows, cols, rAt, aAt, rock: wet } = g;
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const r = rAt(i), a = aAt(j);
      if (isl.some((o) => islandDist(o, r, a, sector) < o.R)) continue;
      const [x0, y0] = pos(r, base + a);
      if (x0 < -cell || y0 < -cell || x0 > w + cell || y0 > h + cell) continue;
      // Every sector's copy: a wide map stretches each its own way, so one can sit nearer its nest than another (#456).
      let dry = false;
      for (let k = 0; k < P && !dry; k++) {
        const [x, y] = pos(r, base + a + k * sector);
        // A whole sea capsule off each bridge, so the bridge keeps its width (and never pinches shut).
        dry =
          bridges.some((c) => capsuleDist(c, x, y) < c.r + 0.72 * cell) ||
          nests.some((n) => (n.x - x) ** 2 + (n.y - y) ** 2 < (NEST_RADIUS[n.type] + 40) ** 2) ||
          spec.crystals.some((o) => (o.x - x) ** 2 + (o.y - y) ** 2 < (o.r + 30) ** 2);
      }
      if (dry) continue;
      wet[i * cols + j] = 1;
    }
  }
  for (const c of fieldCaps(g, f, (k) => wet[k] === 1, 0.72, cell)) spec.fields.push({ ...c, kind: 'rift' });
}
