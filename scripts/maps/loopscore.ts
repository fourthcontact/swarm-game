// The loop score (#482): how much a map plays as one ring, by walking
// distance. scripts/maps/loops.ts prints it over many seeds; tests read it too.
import type { MapSpec } from '../../src/sim/mapgen';
import { Terrain } from '../../src/sim/terrain';

export interface LoopScore {
  /** contested nests, and how many of them only two ring neighbours contest */
  contested: number;
  ring: number;
  /** each start's neighbour count, in start order */
  neighbours: number[];
  /** neutral nests, and how many are nearer the middle than any start */
  neutral: number;
  inner: number;
}

/** a start contests a nest when its walk there is within this factor of the nearest start's */
const CONTEST = 1.25;

export function loopScore(m: MapSpec): LoopScore {
  const t = new Terrain(m.terrain, m.width, m.height);
  const caps = m.nests.filter((n) => n.player >= 0);
  const cx = m.width / 2, cy = m.height / 2;
  // Each start's place round the map, for "next to each other".
  const ang = caps.map((c) => Math.atan2(c.y - cy, c.x - cx));
  const round = caps.map((_, i) => i).sort((a, b) => ang[a] - ang[b] || a - b);
  const at = new Map(round.map((s, k) => [s, k]));
  const adjacent = (i: number, j: number) => {
    const d = Math.abs(at.get(i)! - at.get(j)!);
    return d === 1 || d === caps.length - 1;
  };
  const pair = new Set<number>();
  let contested = 0, ring = 0, neutral = 0, inner = 0;
  for (const n of m.nests) {
    if (n.player >= 0) continue;
    neutral++;
    // Walking distance from the nest to each start (each start's field is cached by the terrain).
    const d = caps.map((c, i) => [t.pathDist(n.x, n.y, c.x, c.y, 0), i] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const mid = t.pathDist(n.x, n.y, cx, cy, 0);
    if (Number.isFinite(mid) && mid < d[0][0]) inner++;
    // Every start within CONTEST of the nearest contests it: a nest in the
    // middle is fought over by many, not only the nearest two.
    const by = d.filter(([v]) => Number.isFinite(v) && v <= d[0][0] * CONTEST).map(([, i]) => i);
    if (by.length < 2) continue;
    contested++;
    if (by.length === 2 && adjacent(by[0], by[1])) ring++;
    for (let a = 0; a < by.length; a++) for (let b = a + 1; b < by.length; b++) pair.add(Math.min(by[a], by[b]) * 64 + Math.max(by[a], by[b]));
  }
  const neighbours = caps.map((_, i) => [...pair].filter((k) => Math.floor(k / 64) === i || k % 64 === i).length);
  return { contested, ring, neighbours, neutral, inner };
}
