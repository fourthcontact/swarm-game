/** The Bloom's geometry (#88, #350): its edge, what it has swallowed, and its pace. */

import { ahead, frontShape } from './graph';
import { MAP_W, type Bloom, type BloomSeed, type RunNode, type RunState } from './types';

/** Turns before the Bloom starts growing from a node you left. */
export const BLOOM_LAG = 1;

/** A seed's radius at Bloom time `time`. */
export const seedRadius = (b: Bloom, s: BloomSeed, time = b.time): number => b.step * Math.max(0, time - s.born - BLOOM_LAG);

/** How the Bloom's parts fuse: circles and the band melt together within this distance (a smooth union). */
export const BLOOM_FUSE = 60;
/** Its whole edge also grows near where it's growing from: by this share of each seed's radius... */
export const BLOOM_SWELL = 0.45;
/** ...fading with distance from that seed over this length. */
export const BLOOM_REACH = 320;

/** A smooth minimum: like min(a, b), but rounded where they're within k of each other. */
function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * k) / 4;
}

/**
 * Signed distance from (x, y) to the Bloom's edge at Bloom time `time`
 * (negative inside), with the band's shape given by `shape`. The band and
 * the circles fuse into one body, and its whole edge swells near the seeds,
 * less the further away it is.
 */
export function bloomGapWith(b: Bloom, x: number, y: number, time: number, shape: (y: number) => number): number {
  let g = x - (b.front + shape(y));
  let swell = 0;
  for (const s of b.seeds) {
    const r = seedRadius(b, s, time);
    const d = Math.hypot(x - s.x, y - s.y);
    g = smin(g, d - r, BLOOM_FUSE);
    swell += BLOOM_SWELL * r * Math.exp(-d / BLOOM_REACH);
  }
  return g - swell;
}

/** Signed distance from (x, y) to the Bloom's edge at Bloom time `time`: negative inside it. */
export const bloomGap = (b: Bloom, x: number, y: number, time = b.time): number => bloomGapWith(b, x, y, time, (yy) => frontShape(b, yy));

/** Is (x, y) in the Bloom? */
export function inBloom(b: Bloom, x: number, y: number, time = b.time): boolean {
  return bloomGap(b, x, y, time) < 0;
}

/** The Bloom never grows faster than this a turn. */
const MAX_STEP = MAP_W / 3;

/**
 * The fastest Bloom the shortest route survives when every hop takes
 * `turnsPerHop` turns: 1 / pace, so the easier the run, the more room for
 * lost battles at each node. Found by bisection on a simulated walk.
 * With no forward route to the heart it returns 1, the slowest Bloom (#310).
 */
export function paceFor(nodes: RunNode[], start: number, heart: number, b: Bloom, turnsPerHop: number): number {
  // The shortest route stepping only ahead (#128), as a player must.
  const from = nodes.map(() => -1);
  from[start] = start;
  const queue = [start];
  while (queue.length && from[heart] < 0) {
    const a = queue.shift()!;
    for (const b of nodes[a].links) {
      if (from[b] >= 0 || !ahead(nodes, heart, a, b)) continue;
      from[b] = a;
      queue.push(b);
    }
  }
  // No forward route to the heart (#310): the walk can't be measured, so give the slowest
  // Bloom instead of looping forever. newRun's links rule this out; campaign.test.ts
  // checks every node has a link ahead (#128), so a map bug fails there first.
  if (from[heart] < 0) return 1;
  const route = [heart];
  while (route[0] !== start) route.unshift(from[route[0]]);
  const survives = (step: number): boolean => {
    const t: Bloom = { ...b, step, time: 0, seeds: [] };
    for (let i = 0; i + 1 < route.length; i++) {
      const next = nodes[route[i + 1]];
      if (next.id === heart) return true;
      if (inBloom(t, next.x, next.y)) return false;
      t.seeds.push({ x: nodes[route[i]].x, y: nodes[route[i]].y, born: t.time });
      t.time += turnsPerHop;
    }
    return true;
  };
  let lo = 1, hi = MAX_STEP;
  if (survives(hi)) return hi;
  for (let k = 0; k < 30; k++) {
    const mid = (lo + hi) / 2;
    if (survives(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** 0..1: how close the Bloom is to a node (1 = it falls next turn). Drives battle events. */
export function pressure(run: RunState, id: number): number {
  const n = run.nodes[id];
  return Math.max(0, Math.min(1, 1 - bloomGap(run.bloom, n.x, n.y) / (run.bloom.step * 3)));
}

/** The Bloom's strength: every node it swallowed feeds its swarms and its heart. */
export function bloomStrength(run: RunState): number {
  return run.swallowed.length;
}

/** Speed the Bloom up from now on, keeping how far it has already grown. */
export function speedBloom(b: Bloom, factor: number): void {
  const step = b.step * factor;
  for (const s of b.seeds) {
    const r = seedRadius(b, s);
    if (r > 0) s.born = b.time - BLOOM_LAG - r / step;
  }
  b.step = step;
}
