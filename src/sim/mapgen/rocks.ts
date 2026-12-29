/**
 * Varied rocks (the `varied` rule, #456): an open map's rocks are capsules, so they are
 * all pills. This turns a generated map into one where each pill is a crag, a
 * split rock, a boulder field, a ridge that bends and tapers… in the same place
 * and about the same size. It is still only capsules, so what is drawn is what
 * blocks.
 *
 * The rest of the generator is untouched (varied.ts runs this on what it
 * made). Every player's copy of a rock changes the same way.
 */
import { NEST_RADIUS } from '../constants';
import type { MapSpec } from '.';
import { TAU, dcos, dsin } from '../mathx';
import { Rng } from '../rng';
import { capsuleDist, Terrain, type Capsule } from '../terrain';
import { floodMask } from '../util';

/** A piece in its rock's own frame, px: along it, then across it. */
export type Piece = [x1: number, y1: number, x2: number, y2: number, r: number];

/** (not Math.hypot: engines round it differently, and every peer must make the same map) */
export const hyp = (x: number, y: number) => Math.sqrt(x * x + y * y);
export const len = (c: Capsule) => hyp(c.x2 - c.x1, c.y2 - c.y1);

/** A piece in the frame of capsule `c`: along it, `k` times as long; a round one takes its bearing from the middle of the map, (cx, cy). */
export function place(c: Capsule, [x1, y1, x2, y2, q]: Piece, cx: number, cy: number, k: number): Capsule {
  const l = len(c), mx = (c.x1 + c.x2) / 2, my = (c.y1 + c.y2) / 2;
  let ux = l > 1 ? c.x2 - c.x1 : mx - cx, uy = l > 1 ? c.y2 - c.y1 : my - cy;
  const u = hyp(ux, uy) || 1;
  ux /= u;
  uy /= u;
  return { x1: mx + ux * x1 * k - uy * y1, y1: my + uy * x1 * k + ux * y1, x2: mx + ux * x2 * k - uy * y2, y2: my + uy * x2 * k + ux * y2, r: q };
}

/** kept clear of a nest's edge and of a crystal's, px (forms.ts asks 34 and 16 of a whole rock) */
const NEST_GAP = 30, CRYSTAL_GAP = 14, POINT_GAP = 24;
const TRIES = 8;
/** a gap narrower than this isn't sure to be a way through, even on the finer path grid: it is closed, so what looks open is open */
const SLIT = 18;

/** A round-ish rock of radius `r`, one of five ways. */
function lump(g: Rng, r: number): Piece[] {
  const at = (a: number, d: number): [number, number] => [dcos(a) * d, dsin(a) * d];
  const out: Piece[] = [];
  const turn = g.range(0, TAU);
  switch (g.int(5)) {
    case 0: {
      // a crag: a core with spurs
      out.push([...at(turn, r * 0.1), ...at(turn + 2, r * 0.25), r * 0.68]);
      const n = 3 + g.int(2);
      for (let k = 0; k < n; k++) {
        const a = turn + ((k + g.range(-0.25, 0.25)) * TAU) / n, q = r * g.range(0.28, 0.5);
        out.push([...at(a, r * 0.4), ...at(a + g.range(-0.5, 0.5), r * g.range(0.9, 1.2) - q), q]);
      }
      break;
    }
    case 1: {
      // split in two, a crack between
      const side = at(turn + TAU / 4, r * 0.52), side2 = at(turn - TAU / 4, r * 0.6);
      const l = at(turn + 0.25, r * 0.55), l2 = at(turn - 0.2, r * 0.35);
      out.push([side[0] - l[0], side[1] - l[1], side[0] + l[0], side[1] + l[1], r * 0.4]);
      out.push([side2[0] - l2[0], side2[1] - l2[1], side2[0] + l2[0], side2[1] + l2[1], r * 0.32]);
      out.push([...side, ...at(turn + 1, r * 0.95), r * 0.24]);
      break;
    }
    case 2: {
      // a boulder field: one big, the rest strewn about it
      out.push([...at(turn, r * 0.3), ...at(turn + 0.7, r * 0.45), r * 0.48]);
      const n = 4 + g.int(3);
      for (let k = 0; k < n; k++) {
        const a = turn + 1.6 + (k * (TAU - 2.4)) / n + g.range(-0.2, 0.2), p = at(a, r * g.range(0.65, 1.2)), q = at(a + 1.4, r * 0.12);
        out.push([p[0] - q[0], p[1] - q[1], p[0] + q[0], p[1] + q[1], Math.max(4, r * g.range(0.14, 0.32))]);
      }
      break;
    }
    case 3: {
      // a crescent, thick in the middle
      const span = g.range(2.6, 3.6), n = 5;
      for (let k = 0; k < n; k++) {
        const a = turn + span * (k / n - 0.5), b = turn + span * ((k + 1) / n - 0.5);
        out.push([...at(a, r * 0.78), ...at(b, r * 0.78), r * (0.44 - 0.11 * Math.abs(k - 2)) * g.range(0.9, 1.1)]);
      }
      break;
    }
    default: {
      // two slabs, one slid along the other
      const slide = r * g.range(0.35, 0.6) * (g.next() < 0.5 ? -1 : 1);
      for (const s of [-1, 1]) {
        const o = at(turn + TAU / 4, s * r * 0.36), m = at(turn, s * slide), l = at(turn + s * g.range(0, 0.25), r * g.range(0.35, 0.7));
        out.push([o[0] + m[0] - l[0], o[1] + m[1] - l[1], o[0] + m[0] + l[0], o[1] + m[1] + l[1], r * g.range(0.38, 0.5)]);
      }
    }
  }
  return out;
}

/** A long rock: a spine that bends and swells, `half` px each way. `whole`: part of a longer wall, so its ends stay put and it has no gap. */
function ridge(g: Rng, half: number, r: number, whole: boolean): Piece[] {
  const out: Piece[] = [];
  const n = Math.max(3, Math.min(7, Math.round(half / (r * 0.55))));
  const nodes = Array.from({ length: n + 1 }, (_, k): [number, number, number] => {
    const end = k === 0 || k === n;
    return [((2 * k) / n - 1) * half + (end ? 0 : g.range(-0.2, 0.2) * r), end && whole ? 0 : g.range(-0.55, 0.55) * r, r * (end && !whole ? 0.45 : g.range(0.65, 1.15))];
  });
  // Long and free-standing: some have a pass, two tiles wide with its margins.
  const pass = !whole && half > 75 && g.next() < 0.5 ? 1 + g.int(n - 2) : -1;
  for (let k = 0; k < n; k++) {
    const a = nodes[k], b = nodes[k + 1];
    if (k === pass) continue;
    out.push([a[0], a[1], b[0], b[1], Math.min(a[2], b[2])]);
    // the thicker end is a knuckle on the spine
    const m = a[2] > b[2] ? a : b;
    out.push([m[0], m[1], m[0], m[1], m[2]]);
    if (g.next() < 0.3) {
      const s = g.next() < 0.5 ? -1 : 1, q = r * g.range(0.3, 0.5);
      out.push([a[0], a[1], b[0], a[1] + s * r * g.range(0.5, 0.95), q]);
    }
  }
  return out;
}

/** The nearest points of two pieces' spines, and the gap between their edges. */
function gap(a: Piece, b: Piece): { d: number; x1: number; y1: number; x2: number; y2: number } {
  let best = { d: Infinity, x1: 0, y1: 0, x2: 0, y2: 0 };
  const toward = (p: Piece, q: Piece, flip: boolean) => {
    for (let k = 0; k <= 8; k++) {
      const x = p[0] + ((p[2] - p[0]) * k) / 8, y = p[1] + ((p[3] - p[1]) * k) / 8;
      const dx = q[2] - q[0], dy = q[3] - q[1], l2 = dx * dx + dy * dy;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - q[0]) * dx + (y - q[1]) * dy) / l2)) : 0;
      const u = q[0] + dx * t, v = q[1] + dy * t, d = Math.sqrt((x - u) ** 2 + (y - v) ** 2) - a[4] - b[4];
      if (d < best.d) best = flip ? { d, x1: u, y1: v, x2: x, y2: y } : { d, x1: x, y1: y, x2: u, y2: v };
    }
  };
  toward(a, b, false);
  toward(b, a, true);
  return best;
}

/** Fill the holes left inside a rock: open ground no way leads to, and spots so thinly covered they'd be drawn as an edge. */
function plug(rock: Piece[]): void {
  const STEP = 3, THIN = 7;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of rock) {
    x0 = Math.min(x0, Math.min(p[0], p[2]) - p[4]);
    x1 = Math.max(x1, Math.max(p[0], p[2]) + p[4]);
    y0 = Math.min(y0, Math.min(p[1], p[3]) - p[4]);
    y1 = Math.max(y1, Math.max(p[1], p[3]) + p[4]);
  }
  const cols = Math.ceil((x1 - x0) / STEP) + 3, rows = Math.ceil((y1 - y0) / STEP) + 3;
  const at = (k: number): [number, number] => [x0 + ((k % cols) - 1) * STEP, y0 + (Math.floor(k / cols) - 1) * STEP];
  const dist = Array.from({ length: cols * rows }, (_, k) => Math.min(...rock.map((p) => capsuleDist({ x1: p[0], y1: p[1], x2: p[2], y2: p[3], r: p[4] }, ...at(k)))));
  const out = floodMask(cols, rows, [0], (k) => dist[k] > 0);
  /** steps in from the open ground round the rock */
  const depth = new Int32Array(cols * rows).fill(-1), queue: number[] = [];
  for (let k = 0; k < depth.length; k++) if (out[k]) (depth[k] = 0), queue.push(k);
  for (let h = 0; h < queue.length; h++) {
    const k = queue[h], x = k % cols;
    for (const j of [x > 0 ? k - 1 : -1, x < cols - 1 ? k + 1 : -1, k - cols, k + cols]) {
      if (j < 0 || j >= depth.length || depth[j] >= 0) continue;
      depth[j] = depth[k] + 1;
      queue.push(j);
    }
  }
  for (;;) {
    let bare = -1;
    for (let k = 0; k < dist.length; k++) if (dist[k] > (depth[k] >= 4 ? -THIN : 0) && !out[k] && (bare < 0 || dist[k] > dist[bare])) bare = k;
    if (bare < 0) return;
    const [x, y] = at(bare), q = Math.max(dist[bare] + STEP, Math.min(14, depth[bare] * STEP * 0.7));
    rock.push([x, y, x, y, q]);
    for (let k = 0; k < dist.length; k++) dist[k] = Math.min(dist[k], ((u) => Math.sqrt((u[0] - x) ** 2 + (u[1] - y) ** 2) - q)(at(k)));
  }
}

/** Fill the slits between a rock's pieces, and drop loose boulders that would make one. */
function close(main: Piece[], loose: Piece[]): Piece[] {
  const out = [...main];
  for (let i = 0; i < main.length; i++) for (let j = 0; j < i; j++) {
    const g = gap(main[i], main[j]);
    if (g.d > 0 && g.d < SLIT) out.push([g.x1, g.y1, g.x2, g.y2, Math.min(main[i][4], main[j][4]) * 0.8]);
  }
  plug(out);
  for (const p of loose) if (out.every((q) => ((d) => d < -1.5 || d >= SLIT)(gap(p, q).d))) out.push(p);
  return out;
}

/** A few boulders a dot or two across: leaning on the foot of a rock, or out where dots pass between. */
function strewn(g: Rng, half: number, r: number): Piece[] {
  return Array.from({ length: 2 + g.int(5) }, (): Piece => {
    const q = g.range(3.5, 6.5), out = g.next() < 0.5 ? r + SLIT + q + g.range(0, 8) : r * g.range(0.8, 1.05);
    const x = g.range(-1, 1) * (half + r * 0.6), y = (g.next() < 0.5 ? -1 : 1) * out;
    return [x, y, x + g.range(-3, 3), y + g.range(-3, 3), q];
  });
}

const key = (c: Capsule) => `${c.x1},${c.y1},${c.x2},${c.y2},${c.r}`;
/** Splits `on` into what `all` has too, as a test, and the rest: a fortress's walls. */
export function standing<C extends Capsule>(on: C[], all: C[]): { has: (c: C) => boolean; built: C[] } {
  const here = new Set(on.map(key)), natural = new Set(all.map(key));
  return { has: (c) => here.has(key(c)), built: on.filter((c) => !natural.has(key(c))) };
}

/**
 * The generated map with its pills turned into rocks. `P`: how many copies of
 * each rock `old` has, the walls before a fortress cleared some and put up its own.
 */
export function variedRocks(map: MapSpec, seed: number, P: number, old = map.terrain.walls): MapSpec {
  const { has, built } = standing(map.terrain.walls, old);
  const cx = map.width / 2, cy = map.height / 2;
  const points: [number, number][] = [...map.events.swarmSpawns, ...map.events.dropSpots, ...map.events.colossusPaths.flat(), ...(map.gates ?? []).flatMap((g): [number, number][] => [[g.ax, g.ay], [g.bx, g.by]])];
  const clear = (c: Capsule, was: Capsule) =>
    map.nests.every((n) => capsuleDist(c, n.x, n.y) > NEST_RADIUS[n.type] + NEST_GAP) &&
    map.terrain.crystals.every((o) => capsuleDist(c, o.x, o.y) > o.r + CRYSTAL_GAP) &&
    points.every(([x, y]) => capsuleDist(c, x, y) > Math.min(POINT_GAP, capsuleDist(was, x, y) - 0.01));

  const roll = (i: number, go: number) => new Rng((seed ^ 0x51ab7) + i * 977 + go * 104729);
  /** one rock, in every copy */
  const reshape = (all: Capsule[], whole: boolean, g: Rng): Capsule[] => {
    const was = all.filter(has), r = all[0].r, half = len(all[0]) / 2, long = whole || half > r * 0.9;
    const now: Capsule[] = [];
    for (const [x1, y1, x2, y2, q] of close(long ? ridge(g, half, r, whole) : lump(g, r * 1.18), strewn(g, half, r))) {
      const caps = was.map((c): Capsule => {
        // the ellipse makes one copy longer than another: so is what it turns into
        return place(c, [x1, y1, x2, y2, q], cx, cy, long && half > 0 ? len(c) / 2 / half : 1);
      });
      // all of the copies or none, so no player has a rock the others lack
      if (caps.every((c, s) => clear(c, was[s]))) now.push(...caps);
    }
    return now.length ? now : was;
  };

  /** each rock's copies, and what they turn into: another shape for each `go` */
  const groups: { was: Capsule[]; make: (go: number) => Capsule[] }[] = [];
  for (let i = 0; i < old.length; ) {
    // Rocks come one per sector in a row, all of one radius; a wall in parts is several such rows.
    let end = i + 1;
    while (end < old.length && old[end].r === old[i].r) end++;
    const parts = (end - i) % P === 0 ? (end - i) / P : 0;
    if (!parts) {
      // the ring form's disc in the middle: the same spurs toward every player
      for (; i < end; i++) {
        const c = old[i], id = i;
        if (!has(c)) continue;
        groups.push({
          was: [c],
          make: (go) => {
            const g = roll(id, go), now: Capsule[] = [{ ...c, r: c.r * 0.86 }];
            for (let s = 0; s < 3; s++) {
              const a = g.range(0, TAU / P), d = c.r * g.range(0.62, 0.8), q = c.r * g.range(0.16, 0.34);
              for (let k = 0; k < P; k++) {
                const t = a + (k * TAU) / P;
                now.push({ x1: c.x1, y1: c.y1, x2: c.x1 + dcos(t) * d, y2: c.y1 + dsin(t) * d, r: q });
              }
            }
            return now;
          },
        });
      }
      continue;
    }
    for (let part = 0; part < parts; part++, i += P) {
      const was = old.slice(i, i + P), id = i;
      groups.push({ was: was.filter(has), make: (go) => reshape(was, parts > 1, roll(id, go)) });
    }
  }

  // Everyone can still reach everything: a rock that shuts a way, or a pocket, tries
  // other shapes, and stays the pill it was if none fits.
  const nests = map.nests.map((n): [number, number] => [n.x, n.y]);
  const terrain = (walls: Capsule[]) => new Terrain({ walls, fields: [], crystals: [], cave: map.terrain.cave }, map.width, map.height);
  const pockets = (t: Terrain) => t.cutOff(...nests[0]).length;
  const ok = (walls: Capsule[]) => {
    const t = terrain(walls);
    return t.connected(nests) && pockets(t) <= shut && new Terrain({ walls, fields: [], crystals: [], cave: map.terrain.cave }, map.width, map.height, true).connected(nests);
  };
  const shut = pockets(terrain(map.terrain.walls));
  const first = [...groups.flatMap((g) => g.make(0)), ...built];
  let walls = first;
  if (!ok(first)) {
    const kept = groups.map((g) => g.was);
    groups.forEach((g, k) => {
      for (let go = 0; go < TRIES; go++) {
        kept[k] = g.make(go);
        if (ok([...kept.flat(), ...built])) return;
      }
      kept[k] = g.was;
    });
    walls = [...kept.flat(), ...built];
  }
  return { ...map, terrain: { ...map.terrain, walls } };
}
