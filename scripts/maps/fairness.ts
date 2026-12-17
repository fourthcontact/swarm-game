// Start fairness by walking distance (#409): for each layout and team setup,
// over many seeds, how evenly the starts reach their nests, the middle and
// their rivals. Starts are compared only with their counterparts on other
// teams (a team's players stand in different places in its sector).
//   npx vite-node scripts/maps/fairness.ts [seeds] [size] [layouts]
// e.g. fairness.ts 40 giant sides,strip
// Columns are the mean and worst, over seeds, of max/min across counterparts:
//   nests3  walk to the 3 nearest neutral nests (summed)
//   middle  walk to the middle of the map
//   rival   walk to the nearest enemy capital
//   gate    walk to the nearest fixed gate's near end (#408; maps with gates only)
// and `skew`: how often a team's summed nests3 is over 10% from the best team's.
// Work runs on WORKERS threads (default 8, ../probes/threads.ts).
import { mapJobs } from '../probes/threads';
import { MAP_LAYOUTS, generateMap, teamSectors, type MapLayout, type MapSize } from '../../src/sim/mapgen';
import { slotSpread } from '../../src/sim/mapgen/frame';
import { Terrain } from '../../src/sim/terrain';

const SEEDS = Number(process.argv[2] ?? 30);
const size = (process.argv[3] ?? 'giant') as MapSize;
const layouts = (process.argv[4]?.split(',') ?? MAP_LAYOUTS) as MapLayout[];

const SETUPS: Record<MapSize, number[][]> = {
  small: [[0, 1], [0, 0, 1, 1], [0, 1, 2]],
  medium: [[0, 1], [0, 0, 1, 1], [0, 1, 2, 3]],
  large: [[0, 1], [0, 0, 1, 1], [0, 0, 0, 1, 1, 1], [0, 0, 1, 1, 2, 2]],
  giant: [[0, 0, 0, 1, 1, 1], [0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2], [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1], [0, 1, 2, 3, 4, 5, 6, 7]],
};

/** Starts in the order the generator laid them out, and how many share a sector. */
function starts(teams: number[], layout: MapLayout): { order: number[]; m: number } {
  const g = (layout === 'sides' || layout === 'strip') && teamSectors(teams, teams.length);
  return g ? { order: g.flat(), m: g[0].length } : { order: teams.map((_, i) => i), m: 1 };
}

const fmt = (xs: number[]) => {
  const ok = xs.filter(Number.isFinite);
  const mean = ok.reduce((s, v) => s + v, 0) / Math.max(1, ok.length);
  return `${mean.toFixed(2)}/${Math.max(...ok).toFixed(2)}`.padEnd(11);
};

/** One seed's map for one layout and team setup: each column's spread, the gate count and whether the teams' nests3 sums are skewed. */
function measure(j: { layout: MapLayout; teams: number[]; s: number }) {
  const { layout, teams, s } = j;
  const m = generateMap({ seed: 4090 + s, size, players: teams.length, layout, terrain: 'standard', teams, gates: size === 'large' || size === 'giant' });
  const t = new Terrain(m.terrain, m.width, m.height);
  const { order, m: per } = starts(teams, layout);
  // capitals by player, then put in layout order
  const capOf = new Map(m.nests.filter((n) => n.player >= 0).map((n) => [n.player, n]));
  const caps = order.map((p) => capOf.get(p)!);
  const neutral = m.nests.filter((n) => n.player < 0);
  const n3 = caps.map((c) => neutral.map((n) => t.pathDist(c.x, c.y, n.x, n.y, 0)).sort((a, b) => a - b).slice(0, 3).reduce((a, b) => a + b, 0));
  const md = caps.map((c) => t.pathDist(c.x, c.y, m.width / 2, m.height / 2, 0));
  const rv = caps.map((c, i) => Math.min(...caps.filter((_, j) => teams[order[j]] !== teams[order[i]]).map((o) => t.pathDist(c.x, c.y, o.x, o.y, 0))));
  const gates = m.gates?.length ?? 0;
  const byTeam = new Map<number, number>();
  caps.forEach((_, i) => byTeam.set(teams[order[i]], (byTeam.get(teams[order[i]]) ?? 0) + n3[i]));
  const sums = [...byTeam.values()];
  return {
    near: slotSpread(n3, per),
    mid: slotSpread(md, per),
    rival: slotSpread(rv, per),
    gates,
    gate: gates ? slotSpread(caps.map((c) => Math.min(...m.gates!.map((g) => t.pathDist(c.x, c.y, g.ax, g.ay, 0)))), per) : null,
    skewed: Math.max(...sums) / Math.min(...sums) > 1.1,
  };
}

const rows = layouts.flatMap((layout) => SETUPS[size].map((teams) => ({ layout, teams })));
const done = await mapJobs(import.meta.url, rows.flatMap((r) => Array.from({ length: SEEDS }, (_, s) => ({ ...r, s }))), measure);

console.log(`${size}, ${SEEDS} seeds, terrain standard. mean/worst max-over-min across counterpart starts`);
console.log('layout   teams          nests3     middle     rival      gate       skew  gates/map');
rows.forEach(({ layout, teams }, k) => {
  const rs = done.slice(k * SEEDS, (k + 1) * SEEDS);
  const near = rs.map((r) => r.near), mid = rs.map((r) => r.mid), rival = rs.map((r) => r.rival);
  const gate = rs.filter((r) => r.gate !== null).map((r) => r.gate!);
  const gates = rs.reduce((a, r) => a + r.gates, 0);
  const skewed = rs.filter((r) => r.skewed).length;
  const label = teams.length === new Set(teams).size ? `${teams.length} FFA` : [...new Set(teams)].map((k) => teams.filter((x) => x === k).length).join('v');
  console.log(`${layout.padEnd(8)} ${label.padEnd(14)} ${fmt(near)}${fmt(mid)}${fmt(rival)}${gate.length ? fmt(gate) : '-'.padEnd(11)}${`${((100 * skewed) / SEEDS).toFixed(0)}%`.padEnd(6)}${(gates / SEEDS).toFixed(1)}`);
});
