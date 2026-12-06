/** The run map's graph (#350): scattering the nodes, linking them, and walking the links. Pure; the only randomness is the `rng` passed in. */

import type { Rng } from '../../sim/rng';
import { MAP_H, MAP_W, type Bloom } from './types';

/** Is (x, y) inside the run's irregular region? A noisy ellipse. */
export function inside(x: number, y: number, lobes: [number, number, number][]): boolean {
  const dx = (x - MAP_W / 2) / (MAP_W * 0.48);
  const dy = (y - MAP_H / 2) / (MAP_H * 0.46);
  const a = Math.atan2(dy, dx);
  let edge = 1;
  for (const [amp, k, ph] of lobes) edge += amp * Math.sin(a * k + ph);
  return dx * dx + dy * dy < edge * edge;
}

/** Dart-throwing Poisson-disk sampling, loosened or tightened until the count lands in range. */
export function scatter(rng: Rng, want: number, lobes: [number, number, number][]): { x: number; y: number }[] {
  let min = 150;
  let best: { x: number; y: number }[] = [];
  for (let tries = 0; tries < 30; tries++) {
    const pts: { x: number; y: number }[] = [];
    for (let k = 0; k < 4000 && pts.length < want + 4; k++) {
      const x = rng.range(30, MAP_W - 30);
      const y = rng.range(30, MAP_H - 30);
      if (!inside(x, y, lobes)) continue;
      if (pts.every((p) => (p.x - x) ** 2 + (p.y - y) ** 2 >= min * min)) pts.push({ x, y });
    }
    if (Math.abs(pts.length - want) < Math.abs(best.length - want)) best = pts;
    if (pts.length >= want && pts.length <= want + 2) return pts.slice(0, want);
    min *= pts.length < want ? 0.93 : 1.06;
  }
  return best.slice(0, want);
}

/**
 * Nothing beside or behind the start (#273): a point the start doesn't see
 * ahead of it (the noisy ellipse curves round past it) could never be reached,
 * so it's thrown again inside the region, between the start and the heart and
 * in the start's cone. Of a few hundred darts it keeps the one furthest from
 * the other nodes (best-candidate sampling), so it always ends and never lands
 * on another node. A point with no dart at all stays put. `also` lists more
 * points to throw again (entryLinks' stuck nodes).
 */
export function intoCone(rng: Rng, pts: { x: number; y: number }[], start: number, heart: number, lobes: [number, number, number][], also: number[] = []): void {
  const round = (p: { x: number; y: number }) => ({ x: Math.round(p.x), y: Math.round(p.y) });
  // Right of the start, which stays at the left edge, and short of the heart, the furthest node across.
  const seen = (p: { x: number; y: number }) => p.x > pts[start].x && p.x < pts[heart].x && ahead([round(pts[start]), round(p), round(pts[heart])], 2, 0, 1);
  for (let i = 0; i < pts.length; i++) {
    if (i === start || i === heart || (seen(pts[i]) && !also.includes(i))) continue;
    let best: { x: number; y: number } | null = null;
    let far = -1;
    for (let k = 0, darts = 0; k < 20000 && darts < 300; k++) {
      const p = { x: rng.range(30, MAP_W - 30), y: rng.range(30, MAP_H - 30) };
      if (!inside(p.x, p.y, lobes) || !seen(p)) continue;
      darts++;
      let gap = Infinity;
      for (let j = 0; j < pts.length; j++) if (j !== i) gap = Math.min(gap, (pts[j].x - p.x) ** 2 + (pts[j].y - p.y) ** 2);
      if (gap > far) [best, far] = [p, gap];
    }
    if (best) pts[i] = best;
  }
}

/**
 * Gabriel graph: a-b is a link unless some c lies inside the circle on a-b as
 * its diameter. Always connected and never crossing, and (#128) with enough
 * links that most nodes offer more than one way ahead.
 */
export function link(pts: { x: number; y: number }[]): number[][] {
  const d = (a: number, b: number) => Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y);
  const links: number[][] = pts.map(() => []);
  for (let a = 0; a < pts.length; a++) {
    for (let b = a + 1; b < pts.length; b++) {
      const ab = d(a, b);
      let blocked = false;
      for (let c = 0; c < pts.length && !blocked; c++) {
        if (c !== a && c !== b && d(a, c) ** 2 + d(b, c) ** 2 < ab * ab) blocked = true;
      }
      if (!blocked) {
        links[a].push(b);
        links[b].push(a);
      }
    }
  }
  return links;
}

/**
 * A new battle must lie ahead of you (#128): within this cosine of the line to
 * the heart (70 degrees off it at most), so you never fight your way back
 * toward the start, or sideways across the map.
 */
export const AHEAD_COS = Math.cos((70 * Math.PI) / 180);

/** Is `to` ahead of `from`, on the way to `heart`? */
export function ahead(pts: { x: number; y: number }[], heart: number, from: number, to: number): boolean {
  if (to === heart) return true;
  const ax = pts[to].x - pts[from].x, ay = pts[to].y - pts[from].y;
  const hx = pts[heart].x - pts[from].x, hy = pts[heart].y - pts[from].y;
  return ax * hx + ay * hy >= AHEAD_COS * Math.hypot(ax, ay) * Math.hypot(hx, hy);
}

/** Do segments p1-p2 and p3-p4 cross (sharing an end doesn't count)? */
export function crosses(p1: { x: number; y: number }, p2: { x: number; y: number }, p3: { x: number; y: number }, p4: { x: number; y: number }): boolean {
  const side = (a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  return side(p1, p2, p3) * side(p1, p2, p4) < 0 && side(p3, p4, p1) * side(p3, p4, p2) < 0;
}

/** Would a new link a-b cross one already in `links`? */
export function crossesAny(pts: { x: number; y: number }[], links: number[][], a: number, b: number): boolean {
  return links.some((ls, c) => ls.some((e) => c < e && c !== a && c !== b && e !== a && e !== b && crosses(pts[a], pts[b], pts[c], pts[e])));
}

/**
 * Breadth-first over the links from `from`, where `ok` allows the step (#350).
 * `dist`: hops to each node, -1 where it can't be reached. `via`: the node each
 * was first reached from (`from` for itself), so following it back gives the
 * shortest route; of equal routes, the one found first in link order.
 * With `until`, it stops once that node is reached: the rest may be unset.
 */
export function bfs(links: number[][], from: number, ok: (a: number, b: number) => boolean, until = -1): { dist: number[]; via: number[] } {
  const dist = links.map(() => -1);
  const via = links.map(() => -1);
  dist[from] = 0;
  via[from] = from;
  const queue = [from];
  while (queue.length && (until < 0 || via[until] < 0)) {
    const a = queue.shift()!;
    for (const b of links[a]) {
      if (via[b] >= 0 || !ok(a, b)) continue;
      dist[b] = dist[a] + 1;
      via[b] = a;
      queue.push(b);
    }
  }
  return { dist, via };
}

/** Every node reachable from `from`, a link at a time, where `ok` allows the step. */
export function walk(links: number[][], from: number, ok: (a: number, b: number) => boolean): boolean[] {
  return bfs(links, from, ok).dist.map((d) => d >= 0);
}

/**
 * No dead ends (#128): every node links to one that is ahead of it and closer
 * to the heart, so stepping ahead always reaches the heart. Where the graph
 * has none, link the nearest such node (one that crosses no link, if any
 * does). The heart itself always qualifies. Returns how many links it added.
 */
export function forwardLinks(pts: { x: number; y: number }[], links: number[][], heart: number): number {
  const d2 = (a: number, b: number) => (pts[a].x - pts[b].x) ** 2 + (pts[a].y - pts[b].y) ** 2;
  const good = (a: number, b: number) => ahead(pts, heart, a, b) && d2(b, heart) < d2(a, heart);
  let added = 0;
  for (let a = 0; a < pts.length; a++) {
    if (a === heart || links[a].some((b) => good(a, b))) continue;
    const pool = pts.map((_, b) => b).filter((b) => b !== a && good(a, b)).sort((x, y) => d2(a, x) - d2(a, y));
    const b = pool.find((b) => !crossesAny(pts, links, a, b)) ?? pool[0];
    links[a].push(b);
    links[b].push(a);
    added++;
  }
  return added;
}

/**
 * A way in to every node (#273), as forwardLinks gives each a way out: a node
 * whose neighbours all sit beside it could never be stepped to. Of the nodes a
 * fresh run can't reach (every step a battle, so every step ahead), take the
 * one nearest the start that has a link in from a reachable node it lies ahead
 * of, crossing no other link. Add the nearest such link and repeat: one node's
 * way in can give the next its own. When no unreachable node has one, stop
 * and return the one nearest the start, for newRun to move. With `cross`, it
 * takes a crossing link instead (a last resort). The start always qualifies,
 * since intoCone put every node ahead of it. Returns the stuck node, or -1.
 */
export function entryLinks(pts: { x: number; y: number }[], links: number[][], heart: number, start: number, cross: boolean): number {
  const d2 = (a: number, b: number) => (pts[a].x - pts[b].x) ** 2 + (pts[a].y - pts[b].y) ** 2;
  const nearer = (x: number, y: number, to: number) => d2(to, x) - d2(to, y) || x - y;
  const join = (a: number, b: number) => (links[a].push(b), links[b].push(a));
  for (;;) {
    const reach = walk(links, start, (a, b) => ahead(pts, heart, a, b));
    const out = pts.map((_, i) => i).filter((i) => !reach[i]).sort((x, y) => nearer(x, y, start));
    if (!out.length) return -1;
    // A reachable node a lies ahead of isn't linked to it yet, or a would be reachable.
    const into = (a: number) => pts.map((_, b) => b).filter((b) => reach[b] && ahead(pts, heart, b, a)).sort((x, y) => nearer(x, y, a));
    let joined = false;
    for (const a of out) {
      const b = into(a).find((b) => !crossesAny(pts, links, a, b));
      if (b !== undefined) {
        join(a, b);
        joined = true;
        break;
      }
    }
    if (joined) continue;
    const b = cross ? into(out[0])[0] : undefined;
    if (b === undefined) return out[0];
    join(out[0], b);
  }
}

/** Hops from `from` to every node, avoiding `blocked`. -1 = unreachable. */
export function hops(nodes: { links: number[] }[], from: number, blocked: (id: number) => boolean = () => false): number[] {
  return bfs(nodes.map((n) => n.links), from, (_, b) => !blocked(b)).dist;
}

/** How far the front's shape runs ahead of `front` at height y. */
export function frontShape(b: Bloom, y: number): number {
  const e = (y - MAP_H / 2) / (MAP_H / 2);
  let s = b.bulge * e * e;
  for (const [amp, k, ph] of b.waves) s += amp * Math.sin(y * k + ph);
  return s;
}
