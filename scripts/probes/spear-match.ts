// Spears and their counters in whole Tactical matches of Hard bots (#456), for any number of rule changes side by side.
// Usage: npx vite-node scripts/probes/spear-match.ts [matches per row] [mode] [size]
//   mode: ffa (default): four bots as they are. Army and kill shares, length, and how often the seat with the most Spears wins.
//         forced: 1v1, and each side's nests only make its own mix (MIX below), whatever the bot asked for.
//                 PAIRS=spear:swarm,... Every map is played twice, seats swapped.
//         seat:   four bots; one makes the PAIRS mix (its first name only), the rest play as they are. Fair is 25%.
//   VARS as in spear-probe.ts, and supply (SUPPLY)    CAP=40 (minutes)   SEED=7000   JSON=out.json (every match)   WORKERS=8
// A forced dot is swapped as it is born, for the same nest time, so production, powers and orders stay the bot's own.
// Matches on the same map aren't independent: the ± is a 95% interval over maps.
import { mainThread, mapJobs } from './threads';
import { mergeKnobs } from '../env';
import { writeFileSync } from 'node:fs';
import { matchRules } from '../../src/game/matchSetup';
import { PERSONALITIES } from '../../src/sim/ai/bot/config';
import { NEUTRAL, POSITIONING, SUPPLY, TICK_HZ, TRAITS, UNIT_STATS } from '../../src/sim/constants';
import { PACE } from '../../src/sim/pace';
import { supplyCap } from '../../src/sim/nests';
import { createWorld, type MatchSetup } from '../../src/sim/setup';
import { SMALL } from '../../src/sim/small';
import { step } from '../../src/sim/step';
import { removeUnit, spawnUnit, type World } from '../../src/sim/world';

const MIX: Record<string, number[]> = {
  swarm: [1, 0, 0, 0], shield: [0, 1, 0, 0], spear: [0, 0, 1, 0], raid: [0, 0, 0, 1], blob: [0.4, 0.2, 0.2, 0.2],
  shsp: [0, 0.5, 0.5, 0], swsh: [0.5, 0.5, 0, 0], nosp: [0.5, 0.25, 0, 0.25],
  /** heavy: 60% of one kind, the rest spread */
  spearH: [0.133, 0.133, 0.6, 0.133], swarmH: [0.6, 0.133, 0.133, 0.133], raidH: [0.133, 0.133, 0.133, 0.6], shieldH: [0.133, 0.6, 0.133, 0.133],
};
interface Vary { pace?: object; small?: object; pierce?: object; pos?: object; units?: object; supply?: object; rules?: string }
const N = Number(process.argv[2] ?? 48), MODE = process.argv[3] ?? 'ffa', SIZE = (process.argv[4] ?? 'medium') as MatchSetup['size'];
const VARS = JSON.parse(process.env.VARS ?? '{"now":{}}') as Record<string, Vary>;
const PAIRS = MODE === 'ffa' ? [''] : (process.env.PAIRS ?? 'spear:swarm,spear:raid,spear:shield').split(',');
const CAP = Number(process.env.CAP ?? 40) * 60 * TICK_HZ, SEED = Number(process.env.SEED ?? 7000);
const TABLES = { pace: PACE, small: SMALL, pierce: TRAITS.pierce, pos: POSITIONING, units: UNIT_STATS, supply: SUPPLY };
const DEFAULTS = JSON.stringify(TABLES);
const value = (k: number): number => UNIT_STATS[k].interval;

interface Job { v: string; p: string; g: number }
interface Game { over: boolean; min: number; winner: number; seat: number; kill: number[]; lost: number[]; mix: number[][]; full: number }

/** Swaps every dot born since `from` to a forced seat for the kinds its mix is short of. */
function force(w: World, from: number, mixes: (number[] | null)[], made: number[][], owed: number[]): void {
  const born: number[] = [];
  for (let i = 0; i < w.n; i++) if (w.alive[i] && w.uid[i] >= from && w.owner[i] !== NEUTRAL && mixes[w.owner[i]] && !w.ghost[i] && w.kind[i] < 4) born.push(i);
  for (const i of born) {
    const f = w.owner[i], mix = mixes[f]!, at = [w.x[i], w.y[i], w.ox[i], w.oy[i], w.arrive[i]], vet = w.vet[i];
    owed[f] += value(w.kind[i]);
    removeUnit(w, i);
    for (;;) {
      const total = made[f].reduce((a, b) => a + b, 0) + owed[f];
      let k = -1, short = -Infinity;
      for (let j = 0; j < 4; j++) if (mix[j] && mix[j] * total - made[f][j] > short) (short = mix[j] * total - made[f][j]), (k = j);
      if (owed[f] < value(k)) break;
      const s = spawnUnit(w, f, k, at[0], at[1], at[2], at[3], at[4]);
      if (s < 0) break;
      w.vet[s] = vet;
      owed[f] -= value(k);
      made[f][k] += value(k);
    }
  }
}

function play(j: Job): Game {
  mergeKnobs(TABLES, JSON.parse(DEFAULTS));
  const { rules: old, ...knobs } = VARS[j.v];
  mergeKnobs(TABLES, knobs);
  const rules = matchRules('tactical', 'conquest');
  if (old === 'old') delete rules.pace, delete rules.small;
  const sides = MODE === 'forced' ? 2 : 4, round = MODE === 'forced' ? j.g >> 1 : j.g, seat = MODE === 'ffa' ? 0 : j.g % sides;
  const setup: MatchSetup = {
    seed: SEED + round, size: SIZE, terrain: 'standard', caves: 'off', layout: 'random', events: 'normal', rules,
    // forced: both bots of a map share a personality, so only the mixes differ
    players: Array.from({ length: sides }, (_, i) => ({ faction: i, team: i, human: false, bot: { difficulty: 2, personality: PERSONALITIES[((sides === 2 ? 0 : i) + round) % 4] } })),
  };
  const w = createWorld(setup);
  const [a, b] = j.p.split(':').map((k) => MIX[k] ?? null);
  const mixes = Array.from({ length: sides }, (_, i) => (MODE === 'ffa' ? null : i === seat ? a : MODE === 'forced' ? b : null));
  const made = mixes.map(() => [0, 0, 0, 0]), owed = mixes.map(() => 0);
  const r: Game = { over: false, min: 0, winner: -1, seat, kill: [0, 0, 0, 0], lost: [0, 0, 0, 0], mix: mixes.map(() => [0, 0, 0, 0]), full: 0 };
  const uid = new Uint32Array(w.alive.length), kind = new Uint8Array(w.alive.length), own = new Uint8Array(w.alive.length);
  if (MODE !== 'ffa') force(w, 0, mixes, made, owed);
  while (!w.over && w.tick < CAP) {
    const n = w.n, next = w.nextUid;
    for (let i = 0; i < n; i++) (uid[i] = w.alive[i] ? w.uid[i] : 0), (kind[i] = w.kind[i]), (own[i] = w.owner[i]);
    step(w, []);
    w.fx = [];
    w.deaths = [];
    // a killing hit is the last dot to shoot the dead one: splash and powers go uncredited, so it's rough
    for (let i = 0; i < n; i++) if (uid[i] && own[i] < sides && kind[i] < 4 && !(w.alive[i] && w.uid[i] === uid[i])) {
      const h = w.lastHit[i], s = w.attacker[i];
      if (h < 0 || h >= sides || h === own[i]) continue;
      r.lost[kind[i]] += value(kind[i]);
      if (s >= 0 && uid[s] && uid[s] === w.attackerUid[i] && kind[s] < 4) r.kill[kind[s]] += value(kind[i]);
    }
    if (MODE !== 'ffa' && w.nextUid !== next) force(w, next, mixes, made, owed);
    if (w.tick % (10 * TICK_HZ) === 0) r.full += w.unitCount[seat] / Math.max(1, supplyCap(w, seat));
    if (w.tick % (10 * TICK_HZ) === 0) for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] < sides && w.kind[i] < 4) r.mix[w.owner[i]][w.kind[i]] += value(w.kind[i]);
  }
  r.full /= Math.max(1, Math.floor(w.tick / (10 * TICK_HZ)));
  r.over = w.over;
  r.min = w.tick / TICK_HZ / 60;
  r.winner = w.over ? w.winnerTeam : -1;
  return r;
}

const jobs: Job[] = Object.keys(VARS).flatMap((v) => PAIRS.flatMap((p) => Array.from({ length: N }, (_, g) => ({ v, p, g }))));
const res = await mapJobs(import.meta.url, jobs, play);
if (mainThread) {
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0), pct = (x: number) => `${Math.round(100 * x)}%`;
  /** mean and 95% half-width */
  const ci = (xs: number[]) => { const m = sum(xs) / xs.length, s = Math.sqrt(sum(xs.map((x) => (x - m) ** 2)) / (xs.length - 1) / xs.length); return `${pct(m)} ±${Math.round(196 * s)}`; };
  const all = jobs.map((j, i) => ({ ...j, ...res[i] }));
  console.log(`${N} matches a row, ${MODE}, ${SIZE}, Hard bots`);
  for (const v of Object.keys(VARS)) for (const p of PAIRS) {
    const gs = all.filter((g) => g.v === v && g.p === p), t = gs.map((g) => g.min).sort((x, y) => x - y);
    const long = `length median ${t[t.length >> 1].toFixed(1)}, 90th ${t[Math.floor(t.length * 0.9)].toFixed(1)} min, unfinished ${gs.filter((g) => !g.over).length}`;
    if (MODE === 'ffa') {
      const k4 = [0, 1, 2, 3], share = (f: (g: Game) => number[]) => k4.map((k) => ci(gs.map((g) => f(g)[k] / sum(f(g))))).join('  ');
      const spears = (g: Game) => g.mix.map((m) => m[2] / (sum(m) || 1));
      const most = (g: Game, sign: number) => { const s = spears(g); return s.reduce((b, x, i) => (sign * x > sign * s[b] ? i : b), 0); };
      const done = gs.filter((g) => g.over);
      console.log(`${v}: ${long}\n  army share    ${share((g) => k4.map((k) => sum(g.mix.map((m) => m[k]))))}   (Swarmer Shield Spear Raider)\n  killing hits  ${share((g) => g.kill)}\n  losses        ${share((g) => g.lost)}\n  wins: seat with most Spears ${ci(done.map((g) => (g.winner === most(g, 1) ? 1 : 0)))}, fewest ${ci(done.map((g) => (g.winner === most(g, -1) ? 1 : 0)))} (fair 25%)`);
    } else {
      const score = (g: Game) => (g.over ? (g.winner === g.seat ? 1 : 0) : 0.5);
      const xs = MODE === 'forced' ? Array.from({ length: N >> 1 }, (_, i) => (score(gs[2 * i]) + score(gs[2 * i + 1])) / 2) : gs.map(score);
      console.log(`${v.padEnd(14)} ${p.padEnd(16)} first wins ${ci(xs).padEnd(10)} ${long}, its army at ${pct(sum(gs.map((g) => g.full)) / gs.length)} of the cap`);
    }
  }
  if (process.env.JSON) writeFileSync(process.env.JSON, JSON.stringify(all));
}
