// Map gates (#408): fixed warp gate pairs placed with the map. Each start
// gets one, from open ground behind it (its back end) to open ground out
// toward the middle or a key nest (its front end). The pair is placed for
// sector 0 and turned into every other sector, so every start has the same
// gate. The ends stand on their own, clear of the nests: each is a small
// place to take and hold (gates.ts), not part of a nest.
import { MAP_GATE } from '../constants';
import { Rng } from '../rng';
import { Terrain } from '../terrain';
import type { Frame } from './frame';
import type { GateSpec, MapSpec } from './params';

/** Whether a seed's map gets gates at all: MAP_GATE.none of them don't, on a stream of their own, so the rest of the map is the same either way. */
export const gatesRolled = (seed: number): boolean => new Rng(seed ^ 0x6a7e51).next() >= MAP_GATE.none;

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
 * How many copies each pair may get, best first: one per sector where that
 * keeps the map at MAP_GATE.most gates or under, else copies that still turn
 * into each other evenly (a divisor of the sectors), most first, so the map
 * keeps what symmetry it can. Fewer copies are tried when more find no room.
 */
export function gateCopies(P: number): number[] {
  if (P <= MAP_GATE.most) return [P];
  const out: number[] = [];
  for (let q = MAP_GATE.most; q >= 1; q--) if (P % q === 0) out.push(q);
  return out;
}

/** Which seats of a team get a gate when it can't be all of them: spread through the team. */
const seats = (m: number, n: number) => Array.from({ length: Math.min(m, n) }, (_, i) => (n >= m ? i : Math.round(((i + 0.5) * m) / n - 0.5)));

/**
 * The pairs, at most MAP_GATE.most in all. Candidate spots lie on a polar
 * grid. A spot counts only if every copy is open ground (it barely moves when
 * pushed out of rock, so the copies stay alike) away from the edge, and at
 * least MAP_GATE.clear from every nest, unless that nest is a neutral one
 * that can give way (all its copies go). The two ends of a pair are at least
 * MAP_GATE.apart of the map's long side apart, walking, and not cut off from
 * each other. Ends of different gates keep MAP_GATE.spacing apart. Nests give
 * way only when open ground finds no pair.
 *
 * With a copy per sector, each start (or a spread of a team's seats) gets
 * one: the back end a short walk from it, nearer it than its teammates; the
 * front end on the spot nearest a key nest (else the middle). The front may
 * be another sector's copy, turned the same way for every start: a start's
 * own wedge is often too short for the walk.
 *
 * With fewer copies than sectors (many starts), a gate can't belong to a
 * start, so it stands on neutral ground: each pair goes where the starts'
 * walks to their nearest gate end come out most even, away from every start.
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
  let gone = new Set<number>();
  let out: GateSpec[] = [];
  for (const q of gateCopies(P)) {
    gone = new Set<number>();
    out = place(q, gone);
    if (out.length) break;
  }
  if (gone.size) spec.nests = spec.nests.filter((_, i) => !gone.has(group[i]));
  // Each end faces the nest nearest it, once the nests that gave way are gone.
  for (const g of out) (g.a = facing(spec, g.ax, g.ay)), (g.b = facing(spec, g.bx, g.by));
  return out;

  /** The pairs with q copies each, turned by P / q sectors. */
  function place(q: number, gone: Set<number>): GateSpec[] {
    const step = P / q;
    const spots: Spot[] = [];
    // The grid spans the sectors between one copy and the next.
    for (let r = 0.12; r <= 1.0; r += 0.04) {
      spot: for (let u = -0.48; u <= step - 0.52; u += 0.06) {
        const da = u * f.sector, at: [number, number][] = [], blocked = new Set<number>();
        for (let c = 0; c < q; c++) {
          const [x, y] = turn(f, r, da, c * step);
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
    /** Whether every copy of back and front, the front turned by s copies, is far enough apart, walking, and clear of the others. */
    const fits = (back: Spot, front: Spot, s: number) => {
      if (front === back && s === 0) return false;
      const all: [number, number][] = [];
      for (let c = 0; c < q; c++) {
        const [ax, ay] = back.at[c], [bx, by] = front.at[(c + s) % q];
        if ((ax - bx) ** 2 + (ay - by) ** 2 < space2) return false;
        // far enough on foot, but not cut off: an end in a sealed pocket would trap whoever came out there
        const walk = Math.min(t.pathDist(bx, by, ax, ay, 0), t.pathDist(ax, ay, bx, by, 0));
        if (!(walk >= apart && walk < Infinity)) return false;
        all.push([ax, ay], [bx, by]);
      }
      // nor do its copies crowd each other: closer than other gates may, as with many starts the copies near the middle ring it
      return !all.some(([x, y], i) => all.some(([x2, y2], i2) => i2 > i && (x - x2) ** 2 + (y - y2) ** 2 < clear2));
    };
    const out: GateSpec[] = [];
    const add = (back: Spot, front: Spot, s: number) => {
      for (const b of [...back.blocked, ...front.blocked]) gone.add(b);
      for (let c = 0; c < q; c++) {
        const [ax, ay] = back.at[c], [bx, by] = front.at[(c + s) % q];
        ends.push([ax, ay], [bx, by]);
        out.push({ a: 0, b: 0, ax, ay, bx, by });
      }
    };
    /** pairs with q copies each, so the map has at most MAP_GATE.most gates */
    const pairs = Math.max(1, Math.floor(MAP_GATE.most / q));

    if (q === P) {
      const keys = spec.nests.filter((n) => n.key);
      const cx = spec.width / 2, cy = spec.height / 2;
      // nearer a key nest (any sector's), else the middle
      const toward = (s: Spot) => {
        const [x, y] = s.at[0];
        if (keys.length) return Math.min(...keys.map((n) => (n.x - x) ** 2 + (n.y - y) ** 2));
        return (x - cx) ** 2 + (y - cy) ** 2;
      };
      /** copy offsets for the front end: its own sector first, then the nearer ones */
      const turns = [0];
      for (let s = 1; s <= q >> 1; s++) turns.push(...(s === q - s ? [s] : [s, q - s]));
      for (const j of seats(m, pairs)) {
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
        seek: for (const giving of [false, true]) {
          const usable = (s: Spot) => spaced(s) && (giving || open(s));
          const backs = spots
            .filter((s) => usable(s) && mineFirst(s) && walk(s) < Infinity)
            .map((s) => ({ s, k: Math.abs(walk(s) - want) }))
            .sort((a, b) => a.k - b.k || a.s.r - b.s.r || a.s.da - b.s.da)
            .slice(0, 6)
            .map((o) => o.s);
          const fronts = spots.filter(usable).sort((a, b) => toward(a) - toward(b) || a.r - b.r || a.da - b.da);
          for (const back of backs) {
            for (const front of fronts) {
              for (const s of turns) {
                if (!fits(back, front, s)) continue;
                add(back, front, s);
                break seek;
              }
            }
          }
        }
      }
      return out;
    }

    // Neutral ground: each start's walk to each spot's nearest copy.
    const reach = new Map<Spot, number[]>();
    for (const s of spots) reach.set(s, caps.map((c) => Math.min(...s.at.map(([x, y]) => t.pathDist(x, y, c.x, c.y, 0)))));
    /** each start's walk to its nearest gate end so far */
    let near = caps.map(() => Infinity);
    for (let n = 0; n < pairs; n++) {
      seek: for (const giving of [false, true]) {
        // on its own: not on top of any start's base, and reachable from all
        const cands = spots.filter((s) => spaced(s) && (giving || open(s)) && Math.min(...reach.get(s)!) >= 0.1 * long && Math.max(...reach.get(s)!) < Infinity);
        const scored: { i: number; j: number; score: number }[] = [];
        for (let i = 0; i < cands.length; i++) {
          const ra = reach.get(cands[i])!;
          for (let j = i + 1; j < cands.length; j++) {
            // never far enough apart on foot if not as the crow flies
            const [[ax, ay]] = cands[i].at, [[bx, by]] = cands[j].at;
            if ((ax - bx) ** 2 + (ay - by) ** 2 < apart * apart) continue;
            const rb = reach.get(cands[j])!;
            let lo = Infinity, hi = 0, sum = 0;
            for (let k = 0; k < caps.length; k++) {
              const d = Math.min(near[k], ra[k], rb[k]);
              lo = Math.min(lo, d);
              hi = Math.max(hi, d);
              sum += d;
            }
            // as even as can be, then not too far from anyone
            scored.push({ i, j, score: hi / lo + (0.3 * sum) / caps.length / long });
          }
        }
        scored.sort((a, b) => a.score - b.score || a.i - b.i || a.j - b.j);
        for (const { i, j } of scored.slice(0, 1500)) {
          if (!fits(cands[i], cands[j], 0)) continue;
          add(cands[i], cands[j], 0);
          const ra = reach.get(cands[i])!, rb = reach.get(cands[j])!;
          near = near.map((d, k) => Math.min(d, ra[k], rb[k]));
          break seek;
        }
      }
    }
    return out;
  }
}
