// How much a map plays as one ring (#482), by walking distance, over many
// seeds. Free-for-all only: every start is its own player.
//   npx vite-node scripts/maps/loops.ts [seeds] [size] [players] [layouts]
// e.g. loops.ts 30 giant 8,12 classic,hubs
// A neutral nest is contested when its second-nearest start is within 25% of
// its nearest. Two starts are neighbours when they contest a nest. Columns:
//   ring%   contested nests whose two starts are next to each other round the map
//   nbrs    neighbours per start: mean, and the fewest any start has
//   3+%     starts with three or more neighbours
//   inner%  neutral nests nearer the middle than any start
// Today's Giant maps score about 97% ring and 2 neighbours at 12 players.
import { MAP_LAYOUTS, generateMap, type MapLayout, type MapSize, type MapSpec } from '../../src/sim/mapgen';
import { Terrain } from '../../src/sim/terrain';

export interface LoopScore {
  /** contested nests, and how many of them lie between ring neighbours */
  contested: number;
  ring: number;
  /** each start's neighbour count, in start order */
  neighbours: number[];
  /** neutral nests, and how many are nearer the middle than any start */
  neutral: number;
  inner: number;
}

/** contested: the second-nearest start is within this factor of the nearest */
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
    if (!Number.isFinite(d[1][0]) || d[1][0] > d[0][0] * CONTEST) continue;
    contested++;
    const [i, j] = [d[0][1], d[1][1]];
    if (adjacent(i, j)) ring++;
    pair.add(Math.min(i, j) * 64 + Math.max(i, j));
  }
  const neighbours = caps.map((_, i) => [...pair].filter((k) => Math.floor(k / 64) === i || k % 64 === i).length);
  return { contested, ring, neighbours, neutral, inner };
}

const main = () => {
  const SEEDS = Number(process.argv[2] ?? 30);
  const size = (process.argv[3] ?? 'giant') as MapSize;
  const counts = (process.argv[4] ?? '8,12').split(',').map(Number);
  const layouts = (process.argv[5]?.split(',') ?? MAP_LAYOUTS.filter((l) => l !== 'sides' && l !== 'strip')) as MapLayout[];
  const pct = (a: number, b: number) => `${((100 * a) / Math.max(1, b)).toFixed(0)}%`;
  console.log(`${size}, ${SEEDS} seeds, terrain standard, free-for-all`);
  console.log('players  layout    ring%  nbrs      3+%   inner%');
  for (const players of counts) {
    const all = { contested: 0, ring: 0, nb: [] as number[], neutral: 0, inner: 0 };
    for (const layout of [...layouts, 'all' as const]) {
      const s = { contested: 0, ring: 0, nb: [] as number[], neutral: 0, inner: 0 };
      if (layout === 'all') Object.assign(s, all);
      else {
        for (let k = 0; k < SEEDS; k++) {
          const r = loopScore(generateMap({ seed: 4820 + k * 31, size, players, layout, terrain: 'standard' }));
          s.contested += r.contested, s.ring += r.ring, s.neutral += r.neutral, s.inner += r.inner;
          s.nb.push(...r.neighbours);
        }
        all.contested += s.contested, all.ring += s.ring, all.neutral += s.neutral, all.inner += s.inner;
        all.nb.push(...s.nb);
      }
      const mean = s.nb.reduce((a, b) => a + b, 0) / Math.max(1, s.nb.length);
      const nbrs = `${mean.toFixed(1)}/${Math.min(...s.nb)}`;
      console.log(`${String(players).padEnd(8)} ${layout.padEnd(9)} ${pct(s.ring, s.contested).padEnd(6)} ${nbrs.padEnd(9)} ${pct(s.nb.filter((v) => v >= 3).length, s.nb.length).padEnd(5)} ${pct(s.inner, s.neutral)}`);
    }
  }
};
if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('loops.ts')) main();
