// Map gates (#408): fixed warp gate pairs placed with the map. Each start
// gets one, from open ground behind it (its back end) to open ground out
// toward the middle or a key nest (its front end). The pair is placed for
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
  /** the nest groups (see `groups`) too near one of its copies: it can be used only once they give way */
  blocked: number[];
}

/**
 * Which nests are copies of one another: the generator places each neutral
 * nest once per sector, P in a row (layout.ts `place`). A group can give way
 * to a gate end, every copy at once, so every start loses the same nest.
 * Starts, the middle and key nests never give way (-1).
 */
function groups(spec: MapSpec, f: Frame): number[] {
  const g = spec.nests.map(() => -1);
  // A fortress (#228) refilters the nests after placing them: their order no longer matches the frame's.
  if (spec.nests !== f.nests) return g;
  for (let i = f.caps; i < f.nests.length; i++) {
    const p = f.polar[i], first = i - p.sec;
    if (p.r === 0 || first < f.caps || first + f.P > f.nests.length) continue;
    let ok = true;
    for (let k = 0; k < f.P && ok; k++) {
      const q = f.polar[first + k], n = f.nests[first + k];
      ok = q.sec === k && q.r === p.r && n.player < 0 && !n.key;
    }
    if (ok) g[i] = first;
  }
  return g;
}

/**
 * The pairs, sector 0's first. Candidate spots lie on a polar grid in
 * sector 0. A spot counts only if every sector's copy is open ground (it
 * barely moves when pushed out of rock, so the copies stay alike) away from
 * the edge, and at least MAP_GATE.clear from every nest, unless that nest is
 * a neutral one that can give way (all its copies go). For each start: the
 * back end on a spot a short walk from it, nearer it than its teammates; the
 * front end on the spot nearest a key nest (else the middle) that is at least
 * MAP_GATE.apart of the map's long side away, walking. The front end may be
 * another sector's copy of a spot, turned the same way for every start: a
 * start's own wedge is often too short for that walk. Ends of different gates
 * keep MAP_GATE.spacing apart. A pair goes in only if every sector's copy
 * fits, so either every start has one or none. Nests give way only when a
 * start finds no pair on open ground.
 */
export function placeGates(spec: MapSpec, f: Frame): GateSpec[] {
  const t = new Terrain(spec.terrain, spec.width, spec.height);
  const { P, m } = f;
  const caps = spec.nests.slice(0, f.caps);
  const long = Math.max(spec.width, spec.height);
  const apart = MAP_GATE.apart * long;
  const edge = MAP_GATE.ring + 30;
  const clear2 = MAP_GATE.clear ** 2, space2 = MAP_GATE.spacing ** 2;
  const group = groups(spec, f);
  /** groups that gave way */
  const gone = new Set<number>();
  const spots: Spot[] = [];
  for (let r = 0.12; r <= 1.0; r += 0.04) {
    spot: for (let u = -0.48; u <= 0.48; u += 0.06) {
      const da = u * f.sector, at: [number, number][] = [], blocked = new Set<number>();
      for (let k = 0; k < P; k++) {
        const [x, y] = turn(f, r, da, k);
        // pushed out of rock to an end's clearance, and not far, so the copies stay alike
        const [fx, fy] = t.freePoint(x, y, MAP_GATE.ring * 0.6 + 2);
        if ((fx - x) ** 2 + (fy - y) ** 2 > 24 * 24) continue spot;
        if (fx < edge || fy < edge || fx > spec.width - edge || fy > spec.height - edge || t.clearance(fx, fy) < MAP_GATE.ring * 0.6) continue spot;
        for (let i = 0; i < spec.nests.length; i++) {
          const n = spec.nests[i];
          if ((n.x - fx) ** 2 + (n.y - fy) ** 2 >= clear2) continue;
          if (group[i] < 0) continue spot;
          blocked.add(group[i]);
        }
        at.push([fx, fy]);
      }
      // One nest's copies at most give way for an end.
      if (blocked.size <= 1) spots.push({ r, da, at, blocked: [...blocked] });
    }
  }
  const ends: [number, number][] = [];
  const spaced = (s: Spot) => s.at.every(([x, y]) => ends.every(([ex, ey]) => (ex - x) ** 2 + (ey - y) ** 2 >= space2));
  const open = (s: Spot) => s.blocked.every((b) => gone.has(b));
  const keys = spec.nests.filter((n) => n.key);
  const cx = spec.width / 2, cy = spec.height / 2;
  // nearer a key nest (any sector's), else the middle
  const toward = (s: Spot) => {
    const [x, y] = s.at[0];
    if (keys.length) return Math.min(...keys.map((n) => (n.x - x) ** 2 + (n.y - y) ** 2));
    return (x - cx) ** 2 + (y - cy) ** 2;
  };
  /** sector offsets for the front end: its own sector first, then the nearer ones */
  const turns = [0];
  for (let s = 1; s <= P >> 1; s++) turns.push(...(s === P - s ? [s] : [s, P - s]));
  /** The first back and front, the front turned by s sectors, whose every copy is far enough apart, walking, and clear of the others. */
  const pick = (backs: Spot[], fronts: Spot[]): { back: Spot; front: Spot; s: number } | null => {
    for (const back of backs) {
      for (const front of fronts) {
        for (const s of turns) {
          if (front === back && s === 0) continue;
          const all: [number, number][] = [];
          let k = 0;
          for (; k < P; k++) {
            const [ax, ay] = back.at[k], [bx, by] = front.at[(k + s) % P];
            if ((ax - bx) ** 2 + (ay - by) ** 2 < space2) break;
            // far enough on foot, but not cut off: an end in a sealed pocket would trap whoever came out there
            const walk = Math.min(t.pathDist(bx, by, ax, ay, 0), t.pathDist(ax, ay, bx, by, 0));
            if (!(walk >= apart && walk < Infinity)) break;
            all.push([ax, ay], [bx, by]);
          }
          if (k < P) continue;
          // nor do its copies crowd each other: closer than other gates may, as with many starts the copies near the middle ring it
          if (all.some(([x, y], i) => all.some(([x2, y2], i2) => i2 > i && (x - x2) ** 2 + (y - y2) ** 2 < clear2))) continue;
          return { back, front, s };
        }
      }
    }
    return null;
  };
  const out: GateSpec[] = [];
  for (let j = 0; j < m; j++) {
    const cap = caps[j];
    const walk = (s: Spot) => t.pathDist(s.at[0][0], s.at[0][1], cap.x, cap.y, 0);
    // a short walk behind the start, and nearer it than its teammates
    const mineFirst = (s: Spot) => {
      const [x, y] = s.at[0];
      const d = (cap.x - x) ** 2 + (cap.y - y) ** 2;
      for (let o = 0; o < m; o++) if (o !== j && (caps[o].x - x) ** 2 + (caps[o].y - y) ** 2 < d) return false;
      return true;
    };
    const want = 0.16 * long;
    // Open ground first; nests give way only if that finds nothing.
    for (const giving of [false, true]) {
      const usable = (s: Spot) => spaced(s) && (giving || open(s));
      const backs = spots
        .filter((s) => usable(s) && mineFirst(s) && walk(s) < Infinity)
        .map((s) => ({ s, k: Math.abs(walk(s) - want) }))
        .sort((p, q) => p.k - q.k || p.s.r - q.s.r || p.s.da - q.s.da)
        .slice(0, 6)
        .map((o) => o.s);
      const fronts = spots.filter(usable).sort((p, q) => toward(p) - toward(q) || p.r - q.r || p.da - q.da);
      const pair = pick(backs, fronts);
      if (!pair) continue;
      const { back, front, s } = pair;
      for (const b of [...back.blocked, ...front.blocked]) gone.add(b);
      for (let k = 0; k < P; k++) {
        const [ax, ay] = back.at[k], [bx, by] = front.at[(k + s) % P];
        ends.push([ax, ay], [bx, by]);
        out.push({ a: 0, b: 0, ax, ay, bx, by });
      }
      break;
    }
  }
  if (gone.size) spec.nests = spec.nests.filter((_, i) => !gone.has(group[i]));
  // Each end faces the nest nearest it, once the nests that gave way are gone.
  for (const g of out) (g.a = facing(spec, g.ax, g.ay)), (g.b = facing(spec, g.bx, g.by));
  return out;
}
