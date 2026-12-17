// How much a map plays as one ring (#482), by walking distance, over many
// seeds. Free-for-all only: every start is its own player.
//   npx vite-node scripts/maps/loops.ts [seeds] [size] [players] [layouts]
// e.g. loops.ts 30 giant 8,12 classic,hubs
// Every start whose walk to a neutral nest is within 25% of the nearest
// start's contests it; a nest with two or more is contested. Two starts are
// neighbours when they contest a nest. Columns:
//   ring%   contested nests that only two starts contest, next to each other round the map
//   nbrs    neighbours per start: mean, and the fewest any start has
//   3+%     starts with three or more neighbours
//   inner%  neutral nests nearer the middle than any start
// Rows: each layout, `random` (what a seed picks), and `all` (the layouts summed).
// Work runs on WORKERS threads (default 8, ../probes/threads.ts).
import { mapJobs } from '../probes/threads';
import { MAP_LAYOUTS, generateMap, type MapLayout, type MapSize } from '../../src/sim/mapgen';
import { loopScore } from './loopscore';

const SEEDS = Number(process.argv[2] ?? 30);
const size = (process.argv[3] ?? 'giant') as MapSize;
const counts = (process.argv[4] ?? '8,12').split(',').map(Number);
const layouts = (process.argv[5]?.split(',') ?? [...MAP_LAYOUTS.filter((l) => l !== 'sides' && l !== 'strip'), 'random']) as (MapLayout | 'random')[];
const pct = (a: number, b: number) => `${((100 * a) / Math.max(1, b)).toFixed(0)}%`;
/** One seed's map for one row, scored. */
function score(j: { players: number; layout: MapLayout | 'random'; k: number }) {
  return loopScore(generateMap({ seed: 4820 + j.k * 31, size, players: j.players, layout: j.layout, terrain: 'standard' }));
}

const rows = counts.flatMap((players) => layouts.map((layout) => ({ players, layout })));
const done = await mapJobs(import.meta.url, rows.flatMap((r) => Array.from({ length: SEEDS }, (_, k) => ({ ...r, k }))), score);
console.log(`${size}, ${SEEDS} seeds, terrain standard, free-for-all`);
console.log('players  layout    ring%  nbrs      3+%   inner%');
for (const players of counts) {
  const all = { contested: 0, ring: 0, nb: [] as number[], neutral: 0, inner: 0 };
  for (const layout of [...layouts, 'all' as const]) {
    const at = rows.findIndex((r) => r.players === players && r.layout === layout);
    const s = { contested: 0, ring: 0, nb: [] as number[], neutral: 0, inner: 0 };
    if (layout === 'all') Object.assign(s, all);
    else {
      for (const r of done.slice(at * SEEDS, (at + 1) * SEEDS)) {
        s.contested += r.contested, s.ring += r.ring, s.neutral += r.neutral, s.inner += r.inner;
        s.nb.push(...r.neighbours);
      }
      // 'all' sums the named layouts; random is its own mix.
      if (layout !== 'random') {
        all.contested += s.contested, all.ring += s.ring, all.neutral += s.neutral, all.inner += s.inner;
        all.nb.push(...s.nb);
      }
    }
    const mean = s.nb.reduce((a, b) => a + b, 0) / Math.max(1, s.nb.length);
    const nbrs = `${mean.toFixed(1)}/${Math.min(...s.nb)}`;
    console.log(`${String(players).padEnd(8)} ${layout.padEnd(9)} ${pct(s.ring, s.contested).padEnd(6)} ${nbrs.padEnd(9)} ${pct(s.nb.filter((v) => v >= 3).length, s.nb.length).padEnd(5)} ${pct(s.inner, s.neutral)}`);
  }
}
