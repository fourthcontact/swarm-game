// Map gates (#408): fixed warp gate pairs placed with the map. Each start gets
// one, from a nest near it (its back end) to a nest out toward the middle (its
// front end), placed in sector 0 and turned into every other sector, so every
// start has the same gate. A team enters from an end whose nest it holds; the
// other end can be anyone's (gates.ts). Holding the front nest matters: lose
// it and the enemy can come through into your back line.
import { NEST_RADIUS, WARP } from '../constants';
import { Terrain } from '../terrain';
import type { Frame } from './frame';
import type { GateSpec, MapSpec } from './params';

/** The nest index of sector-0 nest i's copy in sector k (place() pushes each nest's copies in turn). */
const copyOf = (f: Frame, i: number, k: number): number => (i < f.caps ? (i + k * f.m) % f.caps : i + k);

/** A gate end beside nest n, toward (tx, ty), pushed out of rock. */
function endBeside(t: Terrain, spec: MapSpec, n: number, tx: number, ty: number): [number, number] {
  const o = spec.nests[n];
  const dx = tx - o.x, dy = ty - o.y, d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
  const r = NEST_RADIUS[o.type] + WARP.ring + 14;
  return t.freePoint(o.x + (dx / d) * r, o.y + (dy / d) * r, 12);
}

/**
 * The pairs, sector 0's first. For each start: the back end on one of the
 * three free neutral nests nearest it; the front end on a key nest if the map has some,
 * else the neutral nest nearest the middle (not the centre nest, which every
 * sector shares), at least WARP.apart of walking from the back. A pair goes in
 * only if every sector's copy fits, so either every start has one or none.
 */
export function placeGates(spec: MapSpec, f: Frame): GateSpec[] {
  const t = new Terrain(spec.terrain, spec.width, spec.height);
  const { nests, polar } = f;
  const cx = spec.width / 2, cy = spec.height / 2;
  const used = new Set<number>();
  const own = nests.map((_, i) => i).filter((i) => i >= f.caps && nests[i].player < 0 && polar[i].sec === 0 && polar[i].r > 0);
  const out: GateSpec[] = [];
  for (let j = 0; j < f.m; j++) {
    const cap = nests[j];
    const home = (i: number) => t.pathDist(cap.x, cap.y, nests[i].x, nests[i].y, 0);
    const backs = own.filter((i) => !used.has(i)).sort((p, q) => home(p) - home(q) || p - q).slice(0, 3);
    const toMid = (i: number) => (nests[i].key ? -1e9 : 0) + (nests[i].x - cx) ** 2 + (nests[i].y - cy) ** 2;
    let done = false;
    for (const back of backs) {
      if (done) break;
      const fronts = own.filter((i) => i !== back && !used.has(i)).sort((p, q) => toMid(p) - toMid(q) || p - q);
      for (const front of fronts) {
      const pairs: GateSpec[] = [];
      for (let k = 0; k < f.P; k++) {
        const a = copyOf(f, back, k), b = copyOf(f, front, k);
        const [ax, ay] = endBeside(t, spec, a, nests[b].x, nests[b].y);
        const [bx, by] = endBeside(t, spec, b, nests[a].x, nests[a].y);
        if (!(t.pathDist(ax, ay, bx, by, 0) >= WARP.apart)) break;
        pairs.push({ a, b, ax, ay, bx, by });
      }
      if (pairs.length < f.P) continue;
      used.add(back).add(front);
      out.push(...pairs);
      done = true;
      break;
      }
    }
  }
  return out;
}
