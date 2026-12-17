// Bot flags (#403): does a bot ally that follows flags win more? Plays 2v2s:
// team 0 is a stand-in for a human (a bot that sends flags as a player would
// and never answers them) plus a bot ally; team 1 is two bots. Each seed is
// played three ways: no bot uses flags (`none`), only team 0's ally does
// (`ally`), and every bot does (`both`, so team 1's bots flag each other).
// Reports team 0's wins, how the paired games changed, and the flags.
// Usage: npx vite-node scripts/probes/flags-probe.ts [games] [size] [difficulty]
//   e.g. npx vite-node scripts/probes/flags-probe.ts 40 medium 2
// MINUTES caps a game (default 30); FLAGS='{"teamCap":3}' patches FLAG_BOT.
// DANGER=1 (#451): the stand-in also flags Danger, as a player would, on a
// rival army closing on a team 0 nest. Compare with FLAGS='{"danger":false}'.
// Danger shares the stand-in's ping limit, so it sends fewer other flags then.
// Games run on WORKERS threads (default 8, threads.ts).
import { mapJobs } from './threads';
import { CAVES, EVENTS, LAYOUT, TERRAIN } from '../env';
import { PERSONALITIES } from '../../src/sim/ai/bot';
import { TICK_HZ } from '../../src/sim/constants';
import type { MapSize } from '../../src/sim/mapgen';
import type { Command } from '../../src/sim/commands';
import { PING_KINDS } from '../../src/sim/pings';
import type { World } from '../../src/sim/world';
import { createWorld, type MatchSetup } from '../../src/sim/setup';
import { step } from '../../src/sim/step';

const games = Number(process.argv[2] ?? 30);
const size = (process.argv[3] ?? 'medium') as MapSize;
const difficulty = Number(process.argv[4] ?? 2);
const MINUTES = Number(process.env.MINUTES ?? 30);
const DANGER = process.env.DANGER === '1';
const DANGER_K = PING_KINDS.indexOf('danger');
/** the stand-in looks for an army to warn of this often (ticks), within this many px of a team 0 nest, of at least this many dots */
const LOOK = 3 * TICK_HZ, WARN_R = 650, WARN_MIN = 12;

type Arm = 'none' | 'ally' | 'both';
const ASKS = [PING_KINDS.indexOf('help'), PING_KINDS.indexOf('defend'), PING_KINDS.indexOf('attack')];

function setupOf(seed: number, arm: Arm): MatchSetup {
  // the stand-in always flags, as a player would; `flags: false` switches a bot's flags off
  const on = (f: number) => f === 0 || arm === 'both' || (arm === 'ally' && f === 1);
  const players: MatchSetup['players'] = [0, 1, 2, 3].map((f) => ({
    faction: f,
    team: f < 2 ? 0 : 1,
    human: false,
    bot: { difficulty, personality: PERSONALITIES[(seed + f) % PERSONALITIES.length], ...(f === 0 ? { standIn: true } : {}), ...(on(f) ? {} : { flags: false as const }) },
  }));
  return { seed, size, terrain: TERRAIN, events: EVENTS, caves: CAVES, layout: LAYOUT === 'random' ? undefined : LAYOUT, players };
}

interface Game {
  winner: number;
  end: number;
  /** flags by kind, from the stand-in (0) and from its ally (1) */
  sent: number[][];
  /** the ally's answers to the stand-in's flags, by kind: [yes, no, silent] (silent: too busy the whole time the flag was up, or not reading flags) */
  answers: Record<number, number[]>;
  /** nests the ally (faction 1) lost (#446): answering flags shouldn't cost it its own */
  lost: number;
}

/**
 * The stand-in's Danger flag (#451), as a player might send one: on the rival
 * dots near a team 0 nest but not yet on it, once they're an army. None while
 * its last Danger is still up.
 */
function warn(w: World): Command[] {
  if (w.tick % LOOK || w.pings.some((g) => g.p === 0 && g.k === DANGER_K)) return [];
  for (const n of w.nests) {
    if (n.owner < 0 || n.owner > 1) continue;
    let k = 0, x = 0, y = 0;
    for (let i = 0; i < w.n; i++) {
      if (!w.alive[i] || w.owner[i] < 2 || w.owner[i] > 3) continue;
      const d2 = (w.x[i] - n.x) ** 2 + (w.y[i] - n.y) ** 2;
      if (d2 > WARN_R ** 2 || d2 < (n.r + 90) ** 2) continue;
      k++;
      x += w.x[i];
      y += w.y[i];
    }
    if (k >= WARN_MIN) return [{ t: 'ping', p: 0, k: DANGER_K, x: x / k, y: y / k, nest: -1, unit: 0 }];
  }
  return [];
}

function play(seed: number, arm: Arm): Game {
  const w = createWorld(setupOf(seed, arm));
  const sent = [PING_KINDS.map(() => 0), PING_KINDS.map(() => 0)];
  const seen = new Set<number>();
  const answers: Record<number, number[]> = {};
  for (const k of ASKS) answers[k] = [0, 0, 0];
  const count = (g: { p: number; k: number; yes: number; no: number }) => {
    if (g.p !== 0 || !ASKS.includes(g.k)) return;
    answers[g.k][g.yes & 2 ? 0 : g.no & 2 ? 1 : 2]++;
  };
  const owners = w.nests.map((n) => n.owner);
  let lost = 0;
  while (!w.over && w.tick < MINUTES * 60 * TICK_HZ) {
    const before = w.pings.slice();
    step(w, DANGER ? warn(w) : []);
    w.fx = [];
    w.deaths = [];
    for (const g of w.pings) {
      if (seen.has(g.id) || g.p > 1) continue;
      seen.add(g.id);
      sent[g.p][g.k]++;
    }
    // a flag's answers, counted as it leaves
    for (const g of before) if (!w.pings.some((q) => q.id === g.id)) count(g);
    for (const n of w.nests) {
      if (owners[n.id] === 1 && n.owner !== 1) lost++;
      owners[n.id] = n.owner;
    }
  }
  for (const g of w.pings) count(g);
  return { winner: w.over ? w.winnerTeam : -1, end: w.tick / TICK_HZ, sent, answers, lost };
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
const kinds = (s: number[]) => PING_KINDS.map((k, i) => (s[i] ? `${k} ${s[i]}` : '')).filter(Boolean).join(', ') || 'none';

const ARM_NAMES = ['none', 'ally', 'both'] as const;
const jobs = Array.from({ length: games }, (_, g) => ARM_NAMES.map((arm) => ({ seed: 2000 + g * 7, arm }))).flat();
const played = await mapJobs(import.meta.url, jobs, (j: { seed: number; arm: Arm }) => play(j.seed, j.arm));
const arms: Record<Arm, Game[]> = { none: [], ally: [], both: [] };
played.forEach((r, i) => arms[jobs[i].arm].push(r));

console.log(`\n=== flags 2v2 on ${size}, difficulty ${difficulty}: ${games} seeds, stand-in + ally (team 0) vs two bots`);
for (const [name, list] of Object.entries(arms)) {
  const wins = list.filter((r) => r.winner === 0).length, losses = list.filter((r) => r.winner === 1).length;
  const sum = (k: 0 | 1) => PING_KINDS.map((_, i) => list.reduce((a, r) => a + r.sent[k][i], 0));
  console.log(`  flags ${name.padEnd(4)}: team 0 wins ${wins}, loses ${losses}, timeouts ${games - wins - losses} ` +
    `(win rate ${pct(wins / games)}), ${(avg(list.map((r) => r.end)) / 60).toFixed(1)}m on average`);
  const ans = (k: number, j: number) => list.reduce((a, r) => a + r.answers[k][j], 0);
  const all = (j: number) => ASKS.reduce((a, k) => a + ans(k, j), 0);
  const by = ASKS.map((k) => `${PING_KINDS[k]} ${ans(k, 0)}/${ans(k, 1)}/${ans(k, 2)}`).join(', ');
  console.log(`    stand-in flags: ${kinds(sum(0))}; ally flags: ${kinds(sum(1))}`);
  console.log(`    ally answered yes ${all(0)}, no ${all(1)}, unanswered ${all(2)} (yes share ${pct(all(0) / Math.max(1, all(0) + all(1) + all(2)))}; yes/no/unanswered: ${by}); ally nests lost ${list.reduce((a, r) => a + r.lost, 0)}`);
}
for (const arm of ['ally', 'both'] as const) {
  let gained = 0, lost = 0;
  for (let g = 0; g < games; g++) {
    const a = arms.none[g].winner === 0, b = arms[arm][g].winner === 0;
    if (b && !a) gained++;
    if (a && !b) lost++;
  }
  console.log(`  paired by seed, ${arm} vs none: ${gained} games turned into team 0 wins, ${lost} into non-wins`);
}
