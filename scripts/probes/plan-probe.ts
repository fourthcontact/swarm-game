// The blob against other plans (#457): the human proxy (src/proxy/proxy.ts)
// plays the dominant human style, one box-selected blob. This pits it against
// proxy variants and bots, 1v1 with seats swapped, and prints each row's win
// rate (a draw counts half; with a 95% Wilson interval), the share of games
// that reached the cap and were drawn, the median match length, K/L and
// orders per minute. A capped game goes to whoever holds more nests.
// Usage: npx vite-node scripts/probes/plan-probe.ts [plans|rate|bots|all] [games per row] [sizes] [difficulties]
//   plans: each plan in PLANS against the blob
//   rate:  the blob deciding every RATES seconds (its `every` knob) against the blob at 2 s
//   bots:  each plan in BOTPLANS against each bot personality, at each difficulty (1 Normal, 2 Hard, 3 Brutal)
//   defaults: all, 40 games, small,medium, 1,2,3
// PLANS=blob,split,raid (default: every plan below), BOTPLANS=blob, RATES=0.5,1,2,4,6,10.
// A plan is a name below or JSON knobs, e.g. PLANS='{"raid":0.25}'.
// Games run on WORKERS threads (default 8, games.ts). 40 games is about ±15%; use 200 for a baseline.
import { CAVES, EVENTS, TERRAIN } from '../env';
import { DIFFICULTY_NAMES, PERSONALITIES } from '../../src/sim/ai/bot/config';
import { TICK_HZ } from '../../src/sim/constants';
import type { MatchSetup } from '../../src/sim/setup';
import type { ProxyKnobs } from '../../src/proxy/proxy';
import { playAll } from './games';
import { median, merge, stats, type Game, type Stats } from './proxy-match';

const what = process.argv[2] ?? 'all';
const games = Number(process.argv[3] ?? 40);
const sizes = (process.argv[4] ?? 'small,medium').split(',') as MatchSetup['size'][];
const difficulties = (process.argv[5] ?? '1,2,3').split(',').map(Number);
const CAP = 12 * 60 * TICK_HZ;

/** The plans (#457). `blob` is the default proxy; the rest add one knob each. */
const PLAN: Record<string, Partial<ProxyKnobs>> = {
  blob: {},
  split: { split: 0.5 },
  split3: { split: 0.33 },
  raid: { raid: 0.2 },
  raid3: { raid: 0.33 },
};
const plans = (env: string | undefined, dflt: string): [string, Partial<ProxyKnobs>][] =>
  (env ?? dflt).split(/,(?![^{]*})/).map((p) => (p.startsWith('{') ? [p, JSON.parse(p)] : [p, PLAN[p] ?? fail(`unknown plan ${p}`)]));
const fail = (m: string): never => {
  throw new Error(m);
};

/**
 * One row's games: sizes alternate, then seats, so each seed is played from
 * both seats on each size. Every row uses the same seeds.
 */
function row(rival: (seat: number) => Pick<Game, 'rivals'> & { players: MatchSetup['players'] }, knobs: Partial<ProxyKnobs>): Game[] {
  const out: Game[] = [];
  for (let g = 0; g < games; g++) {
    const si = g % sizes.length;
    const seat = Math.floor(g / sizes.length) % 2;
    const pair = Math.floor(g / (2 * sizes.length));
    const { players, rivals } = rival(seat);
    out.push({
      setup: { seed: 5700 + pair * 7 + si * 1000, size: sizes[si], terrain: TERRAIN, caves: CAVES, events: EVENTS, players },
      seat,
      proxy: { skill: 1, knobs },
      rivals,
      cap: CAP,
    });
  }
  return out;
}
const vsBlob = (seat: number) => ({
  players: [0, 1].map((i) => ({ faction: i, team: i, human: true })),
  rivals: [[1 - seat, { skill: 1 }]] as [number, { skill: number }][],
});
const vsBot = (difficulty: number, personality: (typeof PERSONALITIES)[number]) => (seat: number) => ({
  players: [0, 1].map((i) => (i === seat ? { faction: i, team: i, human: true } : { faction: i, team: i, human: false, bot: { difficulty, personality } })),
});

const rows: { name: string; games: Game[] }[] = [];
const head: string[] = [];
if (what === 'plans' || what === 'all') {
  head.push(rows.length.toString());
  for (const [name, knobs] of plans(process.env.PLANS, Object.keys(PLAN).join(','))) rows.push({ name: `${name} vs blob`, games: row(vsBlob, knobs) });
}
if (what === 'rate' || what === 'all') {
  head.push(rows.length.toString());
  for (const every of (process.env.RATES ?? '0.5,1,2,4,6,10').split(',').map(Number)) rows.push({ name: `every ${every}s vs blob`, games: row(vsBlob, { every }) });
}
if (what === 'bots' || what === 'all') {
  head.push(rows.length.toString());
  for (const [name, knobs] of plans(process.env.BOTPLANS, 'blob'))
    for (const d of difficulties) for (const p of PERSONALITIES) rows.push({ name: `${name} vs ${DIFFICULTY_NAMES[d]} ${p}`, games: row(vsBot(d, p), knobs) });
}
if (!rows.length) fail(`unknown mode ${what}: plans, rate, bots or all`);

console.log(`plan-probe ${what}: ${games} games per row on ${sizes.join(', ')}, seats swapped, cap ${CAP / TICK_HZ / 60} min, terrain ${TERRAIN}, caves ${CAVES}, events ${EVENTS}`);
const t0 = performance.now();
const played = await playAll(rows.flatMap((r) => r.games));
const line = (name: string, s: Stats) => {
  const n = s.played;
  const p = (s.won + s.drawn / 2) / n;
  // Wilson interval: unlike p ± 1.96·se, it doesn't shrink to nothing at 0% or 100%.
  const z = 1.96, mid = (p + z * z / (2 * n)) / (1 + z * z / n), half = (z / (1 + z * z / n)) * Math.sqrt((p * (1 - p)) / n + z * z / (4 * n * n));
  const mins = s.minutes.reduce((a, b) => a + b, 0);
  const pc = (v: number) => `${(100 * v).toFixed(0).padStart(3)}%`;
  return [
    name.padEnd(28),
    `win ${pc(p)} (${pc(mid - half).trim()}-${pc(mid + half).trim()})`.padEnd(20),
    `capped ${pc(s.capped / n)} drawn ${pc(s.drawn / n)}`,
    `median ${median(s.minutes).toFixed(1).padStart(4)}m`,
    `K/L ${(s.kills / Math.max(1, s.lost)).toFixed(2)}`,
    `orders/min ${(s.orders / mins).toFixed(1).padStart(4)}`,
  ].join('  ');
};
let at = 0;
for (const [k, r] of rows.entries()) {
  if (head.includes(k.toString())) console.log('');
  const s = stats();
  for (const g of played.slice(at, at + r.games.length)) merge(s, g);
  at += r.games.length;
  console.log(line(r.name, s));
}
console.log(`\n${played.length} games in ${((performance.now() - t0) / 60_000).toFixed(1)} min`);
