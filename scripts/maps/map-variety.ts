// Layout variety across many seeds (#38, #98): archetype mix, shape, density,
// nest count, spacing, start placement, and how evenly the starts are served.
//   npx vite-node scripts/maps/map-variety.ts [seeds]
// Work runs on WORKERS threads (default 8, ../probes/threads.ts).
import { mapJobs } from '../probes/threads';
import { expansionSpread, generateMap, MAP_LAYOUTS, type MapLayout, type MapSize } from '../../src/sim/mapgen';

const SEEDS = Number(process.argv[2] ?? 200);
const stat = (xs: number[]) => {
  const m = xs.reduce((s, v) => s + v, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((s, v) => s + (v - m) ** 2, 0) / xs.length);
  return `${m.toFixed(0)} ± ${sd.toFixed(0)}`.padEnd(11);
};
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);

const CONFIGS: [MapSize, number][] = [['small', 2], ['medium', 4], ['medium', 3], ['large', 6]];

/** One seed's map, reduced to the numbers the report tallies. */
function measure(j: { size: MapSize; players: number; s: number }) {
  const { size, players, s } = j;
  const m = generateMap({ seed: s, size, players, terrain: 'standard' });
  const cap = m.nests[0];
  const d = m.nests.slice(1).map((n) => dist(cap, n)).sort((a, b) => a - b);
  return {
    layout: m.layout!,
    tag: m.form! + (m.fill === 'noise' ? '+noise' : ''),
    aspect: m.aspect!.toFixed(1),
    area: (m.width * m.height) / 1000,
    density: m.density! * 100,
    count: m.nests.length,
    toCenter: dist(cap, { x: m.width / 2, y: m.height / 2 }),
    near1: d[0],
    near3: d[2],
    // mean distance from each nest to its nearest neighbor
    spacing: m.nests.reduce((sum, n) => sum + Math.min(...m.nests.filter((o) => o !== n).map((o) => dist(n, o))), 0) / m.nests.length,
    spread: expansionSpread(m.nests, players) * 100,
  };
}

const jobs = CONFIGS.flatMap(([size, players]) => Array.from({ length: SEEDS }, (_, s) => ({ size, players, s })));
const done = await mapJobs(import.meta.url, jobs, measure);

CONFIGS.forEach(([size, players], ci) => {
  const mix = new Map<MapLayout, number>();
  const forms = new Map<string, number>();
  const aspects = new Map<string, number>(), area: number[] = [], density: number[] = [];
  const count: number[] = [], toCenter: number[] = [], near1: number[] = [], near3: number[] = [], spacing: number[] = [], spread: number[] = [];
  for (const r of done.slice(ci * SEEDS, (ci + 1) * SEEDS)) {
    mix.set(r.layout, (mix.get(r.layout) ?? 0) + 1);
    forms.set(r.tag, (forms.get(r.tag) ?? 0) + 1);
    aspects.set(r.aspect, (aspects.get(r.aspect) ?? 0) + 1);
    area.push(r.area);
    density.push(r.density);
    count.push(r.count);
    toCenter.push(r.toCenter);
    near1.push(r.near1);
    near3.push(r.near3);
    spacing.push(r.spacing);
    spread.push(r.spread);
  }
  console.log(`\n${size} ${players}p  (${SEEDS} seeds)`);
  console.log('  layouts      ' + MAP_LAYOUTS.map((l) => `${l} ${mix.get(l) ?? 0}`).join(', '));
  console.log('  forms        ' + [...forms].sort().map(([f, n]) => `${f} ${n}`).join(', '));
  console.log('  aspects      ' + [...aspects].sort().map(([a, n]) => `${a}:1 ${n}`).join(', '));
  console.log(`  area (k px²) ${stat(area)} range ${Math.min(...area).toFixed(0)}–${Math.max(...area).toFixed(0)}`);
  console.log(`  density (%)  ${stat(density)}`);
  console.log(`  nests        ${stat(count)} range ${Math.min(...count)}–${Math.max(...count)}`);
  console.log(`  cap→center   ${stat(toCenter)}`);
  console.log(`  nearest      ${stat(near1)}  3rd nearest ${stat(near3)}`);
  console.log(`  nn spacing   ${stat(spacing)}`);
  console.log(`  start spread ${stat(spread)} (%, 3 nearest expansions, max/min; worst ${Math.max(...spread).toFixed(0)})`);
});
