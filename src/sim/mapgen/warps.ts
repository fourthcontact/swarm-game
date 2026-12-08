// Map gates (#408): fixed warp gate pairs placed with the map. Each start
// gets one, from open ground behind it (its back end) to open ground out
// toward the middle or a key nest (its front end). The pair is placed in
// sector 0 and turned into every other sector, so every start has the same
// gate. The ends stand on their own, clear of the nests: each is a small
// place to take and hold (gates.ts), not part of a nest.
import { MAP_GATE } from '../constants';
import { Terrain } from '../terrain';
import type { Frame } from './frame';
import type { GateSpec, MapSpec } from './params';

/** A point in sector 0 at polar (r, da), turned into sector k. */
const turn = (f: Frame, r: number, da: number, k: number): [number, number] => f.pos(r, f.base + da + k * f.sector);

/** The nest nearest (x, y), ties to the lower index: the ground the end links to, where arrivals gather. */
function facing(spec: MapSpec, x: number, y: number): number {
  let best = 0, bd = Infinity;
  spec.nests.forEach((n, i) => {
    const d = (n.x - x) ** 2 + (n.y - y) ** 2;
    if (d < bd) (bd = d), (best = i);
  });
  return best;
}

interface Spot {
  r: number;
  da: number;
  /** where it lands in each sector */
  at: [number, number][];
}

/**
 * The pairs, sector 0's first. Candidate spots lie on a polar grid in
 * sector 0. A spot counts only if every sector's copy is open ground (it
 * barely moves when pushed out of rock, so the copies stay alike), at least
 * MAP_GATE.clear from every nest, and away from the edge. For each start:
 * the back end on a spot a short walk from it, nearer it than its
 * teammates; the front end on the spot nearest a key nest (else the middle)
 * that is at least MAP_GATE.apart of the map's long side away, walking, in
 * every sector. Ends of different gates keep MAP_GATE.spacing apart. A pair
 * goes in only if every sector's copy fits, so either every start has one or
 * none.
 */
export function placeGates(spec: MapSpec, f: Frame): GateSpec[] {
  const t = new Terrain(spec.terrain, spec.width, spec.height);
  const { nests } = f;
  const long = Math.max(spec.width, spec.height);
  const apart = MAP_GATE.apart * long;
  const edge = MAP_GATE.ring + 30;
  const clear2 = MAP_GATE.clear ** 2, space2 = MAP_GATE.spacing ** 2;
  const fits = (x: number, y: number) => {
    if (x < edge || y < edge || x > spec.width - edge || y > spec.height - edge) return false;
    if (t.clearance(x, y) < MAP_GATE.ring * 0.6) return false;
    return nests.every((n) => (n.x - x) ** 2 + (n.y - y) ** 2 >= clear2);
  };
  const spots: Spot[] = [];
  for (let r = 0.12; r <= 1.0; r += 0.04) {
    for (let u = -0.48; u <= 0.48; u += 0.06) {
      const da = u * f.sector, at: [number, number][] = [];
      for (let k = 0; k < f.P; k++) {
        const [x, y] = turn(f, r, da, k);
        const [fx, fy] = t.freePoint(x, y, 12);
        if ((fx - x) ** 2 + (fy - y) ** 2 > 64 || !fits(fx, fy)) break;
        at.push([fx, fy]);
      }
      if (at.length === f.P) spots.push({ r, da, at });
    }
  }
  const ends: [number, number][] = [];
  const spaced = (s: Spot) => s.at.every(([x, y]) => ends.every(([ex, ey]) => (ex - x) ** 2 + (ey - y) ** 2 >= space2));
  const keys = nests.filter((n) => n.key);
  const cx = spec.width / 2, cy = spec.height / 2;
  // nearer a key nest (any sector's), else the middle
  const toward = (s: Spot) => {
    const [x, y] = s.at[0];
    if (keys.length) return Math.min(...keys.map((n) => (n.x - x) ** 2 + (n.y - y) ** 2));
    return (x - cx) ** 2 + (y - cy) ** 2;
  };
  const out: GateSpec[] = [];
  for (let j = 0; j < f.m; j++) {
    const cap = nests[j];
    const walk = (s: Spot) => t.pathDist(s.at[0][0], s.at[0][1], cap.x, cap.y, 0);
    // a short walk behind the start, and nearer it than its teammates
    const mineFirst = (s: Spot) => {
      const [x, y] = s.at[0];
      const d = (cap.x - x) ** 2 + (cap.y - y) ** 2;
      for (let o = 0; o < f.m; o++) if (o !== j && (nests[o].x - x) ** 2 + (nests[o].y - y) ** 2 < d) return false;
      return true;
    };
    const want = 0.16 * long;
    const backs = spots
      .filter((s) => spaced(s) && mineFirst(s) && walk(s) < Infinity)
      .map((s) => ({ s, k: Math.abs(walk(s) - want) }))
      .sort((p, q) => p.k - q.k || p.s.r - q.s.r || p.s.da - q.s.da)
      .slice(0, 6)
      .map((o) => o.s);
    const fronts = spots.filter(spaced).sort((p, q) => toward(p) - toward(q) || p.r - q.r || p.da - q.da);
    let done = false;
    for (const back of backs) {
      for (const front of fronts) {
        if (front === back) continue;
        const pairs: GateSpec[] = [];
        for (let k = 0; k < f.P; k++) {
          const [ax, ay] = back.at[k], [bx, by] = front.at[k];
          if ((ax - bx) ** 2 + (ay - by) ** 2 < space2 || !(Math.min(t.pathDist(bx, by, ax, ay, 0), t.pathDist(ax, ay, bx, by, 0)) >= apart)) break;
          pairs.push({ a: facing(spec, ax, ay), b: facing(spec, bx, by), ax, ay, bx, by });
        }
        if (pairs.length < f.P) continue;
        // no two copies of the pair crowd each other either
        const all = pairs.flatMap((g): [number, number][] => [[g.ax, g.ay], [g.bx, g.by]]);
        if (all.some(([x, y], i) => all.some(([x2, y2], i2) => i2 > i && (x - x2) ** 2 + (y - y2) ** 2 < space2))) continue;
        ends.push(...all);
        out.push(...pairs);
        done = true;
        break;
      }
      if (done) break;
    }
  }
  return out;
}
