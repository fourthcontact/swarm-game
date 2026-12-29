/**
 * Varied rifts (the `varied` rule, #456), the same idea as rocks.ts: each capsule of a
 * generated rift becomes a burn with a ragged edge, lobes and side fissures, in
 * the same place and about the same size. Every player's copy changes the same
 * way, and what is drawn is what burns.
 */
import { NEST_RADIUS, TERRAIN } from '../constants';
import type { MapSpec } from '.';
import { TAU, dcos, dsin } from '../mathx';
import { Rng } from '../rng';
import { capsuleDist, Terrain, type Capsule, type FieldSpec } from '../terrain';
import { len, place, standing, type Piece } from './rocks';

/** kept clear of a nest's edge, px, as mapgen does (rift.ts) */
const NEST_GAP = 40;
/** the thinnest fissure: the drawn edge is smoothed, and a thinner one would burn without showing */
const THIN = 9;

/** A side fissure from (x, y) out at angle `a`: two bends, thinner as it goes. */
function fissure(g: Rng, x: number, y: number, a: number, l: number, r: number): Piece[] {
  const b = a + g.range(-0.7, 0.7), mx = x + dcos(a) * l * 0.5, my = y + dsin(a) * l * 0.5;
  return [[x, y, mx, my, Math.max(THIN, r)], [mx, my, mx + dcos(b) * l * 0.5, my + dsin(b) * l * 0.5, THIN]];
}

function burn(g: Rng, half: number, r: number): Piece[] {
  // a pool with a deep core (`riftWide`) keeps one, and a thin line never gains one
  const cap = r > TERRAIN.riftWide ? Infinity : TERRAIN.riftWide, core = r > TERRAIN.riftWide ? Math.max(TERRAIN.riftWide + 0.5, r * 0.84) : r * 0.84;
  const out: Piece[] = [];
  if (half < r * 0.6) {
    out.push([-half, 0, half, 0, core]);
    const n = 4 + g.int(3), turn = g.range(0, TAU);
    for (let k = 0; k < n; k++) {
      const a = turn + ((k + g.range(-0.3, 0.3)) * TAU) / n, d = r * g.range(0.55, 0.95);
      out.push([dcos(a) * d * 0.5, dsin(a) * d * 0.5, dcos(a) * d, dsin(a) * d, Math.max(THIN, r * g.range(0.3, 0.52))]);
    }
    if (g.next() < 0.7) out.push(...fissure(g, 0, 0, g.range(0, TAU), r * g.range(1.7, 2.4), r * 0.4));
    return out;
  }
  // a stretch of line: its ends stay where they join the next one
  const m = g.range(-0.3, 0.3) * half, off = g.range(-0.45, 0.45) * r;
  out.push([-half, 0, m, off, core], [m, off, half, 0, core], [m, off, m, off, Math.min(cap, r * g.range(0.9, 1.35))]);
  for (const s of [-1, 1]) {
    if (g.next() < 0.5) {
      const x = g.range(-0.8, 0.8) * half, q = r * g.range(0.55, 0.8);
      out.push([x, 0, x + g.range(-6, 6), s * r * g.range(0.4, 0.7), Math.max(THIN, q)]);
    }
    if (g.next() < 0.3) out.push(...fissure(g, g.range(-0.6, 0.6) * half, 0, (s * TAU) / 4 + g.range(-0.6, 0.6), r * g.range(1.8, 2.8), r * 0.6));
  }
  return out;
}

/** The map with its rifts reshaped. `P`: how many copies of each `all` has, the fields before a fortress cleared some. */
export function variedRifts(map: MapSpec, seed: number, P: number, all = map.terrain.fields): MapSpec {
  const { has } = standing(map.terrain.fields, all), old = all.filter((f) => f.kind === 'rift'), rest = map.terrain.fields.filter((f) => f.kind !== 'rift');
  if (!old.length || old.length % P) return map;
  const cx = map.width / 2, cy = map.height / 2;
  const { crystals } = map.terrain;
  // mapgen's gaps for a drop's ground and a swarm's spread, or as near as the old rift was
  const spots: [number, number, number][] = [...map.events.dropSpots.map(([x, y]): [number, number, number] => [x, y, 40]), ...map.events.swarmSpawns.map(([x, y]): [number, number, number] => [x, y, 45])];
  const clear = (c: Capsule, was: Capsule) =>
    spots.every(([x, y, gap]) => capsuleDist(c, x, y) > Math.min(gap, capsuleDist(was, x, y) - 0.01)) &&
    map.nests.every((n) => capsuleDist(c, n.x, n.y) > NEST_RADIUS[n.type] + NEST_GAP) &&
    crystals.every((o) => capsuleDist(c, o.x, o.y) > Math.min(o.r + 10, capsuleDist(was, o.x, o.y) - 0.01));
  const points = [...map.nests.map((n): [number, number] => [n.x, n.y]), ...crystals.map((o): [number, number] => [o.x, o.y])];
  // mapgen's rule: everything still connects with every rift treated as rock
  const dry = (rifts: Capsule[]) => new Terrain({ walls: [...map.terrain.walls, ...rifts], fields: [], crystals: [], cave: map.terrain.cave }, map.width, map.height).connected(points);
  const now: FieldSpec[][] = [];
  for (let i = 0; i < old.length; i += P) now.push(old.slice(i, i + P).filter(has));
  if (!dry(now.flat())) return map;
  now.forEach((was, i) => {
    const { r } = old[i * P], half = len(old[i * P]) / 2;
    for (let go = 0; go < 4; go++) {
      const made: FieldSpec[] = [];
      for (const p of burn(new Rng((seed ^ 0x71f7) + i * 977 + go * 104729), half, r)) {
        const caps = was.map((c) => place(c, p, cx, cy, half > 0 ? len(c) / 2 / half : 1));
        if (caps.every((c, s) => clear(c, was[s]))) made.push(...caps.map((c) => ({ ...c, kind: 'rift' as const })));
      }
      if (!made.length) continue;
      now[i] = made;
      if (dry(now.flat())) return;
      now[i] = was;
    }
  });
  return { ...map, terrain: { ...map.terrain, fields: [...rest, ...now.flat()] } };
}
