// Domination key-nest bots (#401): side A against side B in skirmish
// Domination, each side's bots with or without the key-nest plan. Each map
// (seed) is played twice, with the sides in swapped seats; personalities rotate
// with the seed.
// Reports per split: wins by side and how matches end, their length, and each
// side's key-nest hold: the share of match seconds its team held a key
// nest (owned, filled and uncontested, whether or not it scores), and key
// nests held on average.
// Usage: npx vite-node scripts/probes/dom-bot-probe.ts [splits] [diffA] [diffB] [maps] [size]
//   e.g. npx vite-node scripts/probes/dom-bot-probe.ts 1v1,2v2,ffa4 3 3 20 medium   (20 maps, 40 games per split)
//   splits: 1v1, 2v2 (a team per side), ffa4 (four teams, two seats per side)
// Env: PLAN=new,old (default) sets each side's bots: `new` plays the key-nest
// plan, `old` plays without it (BotConfig.keyPlan false), e.g. PLAN=old,old for
// a baseline mirror. KEYPLAN='{"level":3,"hold":4}' changes one difficulty's
// key-plan knobs (KEY_PLANS in src/sim/ai/bot/config.ts), KEYSHARED='{"split":false}'
// the shared ones (KEY_PLAN). MINUTES caps a match (default 30). Plus the shared
// TERRAIN/CAVES/EVENTS/LAYOUT options (scripts/env.ts).
// Games run on WORKERS threads (default 8, threads.ts).
import { mapJobs } from './threads';
import { CAVES, EVENTS, LAYOUT, TERRAIN } from '../env';
import { PERSONALITIES } from '../../src/sim/ai/bot';
import { KEY_PLAN, KEY_PLANS } from '../../src/sim/ai/bot/config';
import { applyMode } from '../../src/game/matchSetup';
import { createWorld, type MatchSetup } from '../../src/sim/setup';
import { keyScoring, keyTeam, step } from '../../src/sim/step';
import { TICK_HZ } from '../../src/sim/constants';
import type { MapSize } from '../../src/sim/mapgen';

const splits = (process.argv[2] ?? '1v1,2v2,ffa4').split(',');
const diff = [Number(process.argv[3] ?? 3), Number(process.argv[4] ?? process.argv[3] ?? 3)];
const games = Number(process.argv[5] ?? 20);
const size = (process.argv[6] ?? 'medium') as MapSize;
const plan = (process.env.PLAN ?? 'new,old').split(',').map((p) => p !== 'old');
const MINUTES = Number(process.env.MINUTES ?? 30);
// Key-plan knobs for one difficulty, e.g. KEYPLAN='{"level":3,"hold":4}'
if (process.env.KEYPLAN) {
  const { level = 3, ...knobs } = JSON.parse(process.env.KEYPLAN);
  const k = KEY_PLANS[level];
  if (!k) throw new Error(`no key plan at difficulty ${level}`);
  Object.assign(k, knobs);
}
// The plan's shared knobs, e.g. KEYSHARED='{"split":false}'
if (process.env.KEYSHARED) Object.assign(KEY_PLAN, JSON.parse(process.env.KEYSHARED));

/** Seats as [side, team] for a split; side 0 is A, unless `s` (1) swaps the sides. */
function seats(split: string, s: number): [number, number][] {
  if (split === '1v1') return [[s, 0], [1 - s, 1]];
  if (split === '2v2') return [[s, 0], [s, 0], [1 - s, 1], [1 - s, 1]];
  if (split === 'ffa4') return [[s, 0], [1 - s, 1], [s, 2], [1 - s, 3]];
  throw new Error(`unknown split ${split}`);
}

function setupOf(split: string, g: number, swap: number): MatchSetup {
  const seed = 7000 + g;
  const s: MatchSetup = {
    seed,
    size,
    terrain: TERRAIN,
    caves: CAVES,
    events: EVENTS,
    layout: LAYOUT,
    players: seats(split, swap).map(([side, team], i) => ({
      faction: i,
      team,
      human: false,
      bot: { difficulty: diff[side], personality: PERSONALITIES[(i + seed) % PERSONALITIES.length], ...(plan[side] ? {} : { keyPlan: false as const }) },
    })),
  };
  return applyMode(s, 'domination');
}

const q = (xs: number[], p: number) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))] : NaN);
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : '-');
const label = (side: number) => `${'AB'[side]} (d${diff[side]} ${plan[side] ? 'new' : 'old'})`;

console.log(`Domination, ${size}, A: d${diff[0]} ${plan[0] ? 'new' : 'old'}, B: d${diff[1]} ${plan[1] ? 'new' : 'old'}, ${games} maps, played both ways, per split`);
/** One game (map g, sides swapped or not): how it ended, its length, the winning side and each side's key-nest seconds. */
function playOne({ split, r }: { split: string; r: number }) {
  const g = r >> 1, swap = r & 1;
  const st = seats(split, swap);
  const w = createWorld(setupOf(split, g, swap));
  const sideOf = new Map(st.map(([side, team]) => [team, side]));
  const holdSecs = [0, 0], keySecs = [0, 0];
  let secs = 0;
  {
    while (!w.over && w.tick < MINUTES * 60 * TICK_HZ) {
      step(w, []);
      w.fx = [];
      w.deaths = [];
      if (w.tick % TICK_HZ) continue;
      secs++;
      const held = [0, 0];
      for (const k of w.keys) if (keyScoring(w, k)) held[sideOf.get(keyTeam(w, k))!]++;
      for (const side of [0, 1]) {
        keySecs[side] += held[side];
        if (held[side]) holdSecs[side]++;
      }
    }
  }
  const reason = w.over ? w.winReason || 'other' : 'timeout';
  return { reason, minutes: w.tick / TICK_HZ / 60, side: w.over ? sideOf.get(w.winnerTeam) : undefined, holdSecs, keySecs, secs };
}

const jobs = splits.flatMap((split) => Array.from({ length: 2 * games }, (_, r) => ({ split, r })));
const played = await mapJobs(import.meta.url, jobs, playOne);
splits.forEach((split, si) => {
  const wins = [0, 0];
  let draws = 0;
  const reasons = new Map<string, number>();
  const lengths: number[] = [];
  // Per side, summed over games: seconds its teams scored on any key nest, key-nest seconds, match seconds.
  const holdSecs = [0, 0], keySecs = [0, 0];
  let secs = 0;
  for (const r of played.slice(si * 2 * games, (si + 1) * 2 * games)) {
    reasons.set(r.reason, (reasons.get(r.reason) ?? 0) + 1);
    lengths.push(r.minutes);
    if (r.side !== undefined) wins[r.side]++;
    else draws++;
    secs += r.secs;
    for (const side of [0, 1]) {
      holdSecs[side] += r.holdSecs[side];
      keySecs[side] += r.keySecs[side];
    }
  }
  const ends = [...reasons].map(([r, n]) => `${r} ${n}`).join(', ');
  console.log(`\n${split}: ${label(0)} ${wins[0]} wins (${pct(wins[0], 2 * games)}), ${label(1)} ${wins[1]} wins (${pct(wins[1], 2 * games)}), timeouts or draws ${draws}`);
  console.log(`  ends: ${ends}; on key nests ${pct(reasons.get('domination') ?? 0, 2 * games)}`);
  console.log(`  length (min): median ${q(lengths, 0.5).toFixed(1)}, p90 ${q(lengths, 0.9).toFixed(1)}`);
  for (const side of [0, 1]) console.log(`  ${label(side)}: holding a key nest ${pct(holdSecs[side], secs)} of the time, ${(keySecs[side] / Math.max(1, secs)).toFixed(2)} key nests on average`);
});
