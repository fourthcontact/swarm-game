// Expansion: do bots leave home? How many nests each bot holds at 3, 5 and 8
// minutes, how many of them never got past one, and what the army they have is
// doing, in Tactical (or Rush) with the slower pace, drawn walls and Convert switched on
// one at a time. Bots can win every bots-only game and still sit still, so win
// rates and match lengths (pace-probe) don't show this.
// Usage: npx vite-node scripts/probes/expand-probe.ts [games per row] [mode] [size] [difficulties]
//   mode: bots (default: four bots), player (three bots and the human proxy on the recorded preset, which expands and never attacks a rival)
//   difficulties: bot difficulty indices, a row each (0,1,2,3)
//   VARS='{"plain":{},"pace":{"rules":{"pace":true}}}' picks the rows: `rules` go on top of Tactical, and `pace`, `walls`
//   and `bot` change PACE (src/sim/pace.ts), WALL_BOT and the difficulty's own knobs (src/sim/ai/bot/config.ts)
//   MODE=rush: Rush instead of Tactical (its rows want VARS='{"plain":{}}')
//   MINS=12: minutes each game runs at most  WORKERS=8  JSON=out.json (every game's numbers)
// A game that ends early leaves its later columns at the final count.
// Map options are the shared ones (scripts/env.ts), but default to the skirmish screen's: TERRAIN=standard EVENTS=normal.
process.env.TERRAIN ??= 'standard';
process.env.EVENTS ??= 'normal';
const { mainThread, mapJobs } = await import('./threads');
const { CAVES, EVENTS, LAYOUT, TERRAIN, mergeKnobs } = await import('../env');
import { writeFileSync } from 'node:fs';
import { DIFFICULTY, PERSONALITIES, WALL_BOT, type DifficultyKnobs } from '../../src/sim/ai/bot/config';
import { NEUTRAL, TICK_HZ } from '../../src/sim/constants';
import { PACE } from '../../src/sim/pace';
import { RULESET_NAMES, ruleset, type Rules, type RulesetName } from '../../src/sim/rules';
import { createWorld, type MatchSetup } from '../../src/sim/setup';
import { step } from '../../src/sim/step';
import { Proxy, preset } from '../../src/proxy/proxy';
import { avg, median } from './proxy-match';

const N = Number(process.argv[2] ?? 40), MODE = process.argv[3] ?? 'bots', SIZE = (process.argv[4] ?? 'medium') as MatchSetup['size'];
const BASE = (process.env.MODE ?? 'tactical') as RulesetName;
const LEVELS = (process.argv[5] ?? '0,1,2,3').split(',').map(Number);
const CAP = Number(process.env.MINS ?? 12) * 60 * TICK_HZ;
if (MODE !== 'bots' && MODE !== 'player') throw new Error('mode: bots, player');
if (!RULESET_NAMES.includes(BASE)) throw new Error(`MODE: ${RULESET_NAMES.join(', ')}`);
interface Var { rules?: Partial<Rules>; pace?: object; walls?: object; bot?: Partial<DifficultyKnobs> }
const VARS = JSON.parse(process.env.VARS ?? 'null') as Record<string, Var> | null ?? {
  plain: {},
  pace: { rules: { pace: true } },
  walls: { rules: { walls: true, retype: true } },
  convert: { rules: { convert: true } },
  'pace+walls': { rules: { pace: true, walls: true, retype: true } },
  all: { rules: { pace: true, walls: true, retype: true, convert: true } },
};
/** seconds the bots are looked at */
const AT = [180, 300, 480];

interface Job { v: string; level: number; g: number }
/** One bot: out of the match at AT, its start nest's type, nests held at AT, seconds to its second nest (-1: never), and at 300 s its army, and the shares of it idle and holding walls. */
interface Seat { out: boolean[]; start: number; nests: number[]; second: number; army: number; idle: number; wall: number }
interface Game { seats: Seat[]; min: number; rival: number[] }

const jobs: Job[] = LEVELS.flatMap((level) => Object.keys(VARS).flatMap((v) => Array.from({ length: N }, (_, g) => ({ v, level, g }))));
const DEFAULTS = JSON.stringify([PACE, WALL_BOT, DIFFICULTY]);

function playOne(j: Job): Game {
  const [pace, walls, levels] = JSON.parse(DEFAULTS);
  mergeKnobs(PACE, pace), mergeKnobs(WALL_BOT, walls), Object.assign(DIFFICULTY[j.level], levels[j.level]);
  const v = VARS[j.v];
  mergeKnobs(PACE, v.pace ?? {}), mergeKnobs(WALL_BOT, v.walls ?? {}), Object.assign(DIFFICULTY[j.level], v.bot ?? {});
  const seat = MODE === 'player' ? j.g % 4 : -1;
  const players: MatchSetup['players'] = [0, 1, 2, 3].map((i) =>
    i === seat ? { faction: i, team: i, human: true } : { faction: i, team: i, human: false, bot: { difficulty: j.level, personality: PERSONALITIES[(i + (j.g >> 2)) % 4] } });
  const w = createWorld({ seed: 5200 + j.g * 7, size: SIZE, terrain: TERRAIN, caves: CAVES, events: EVENTS, layout: LAYOUT, rules: { ...ruleset(BASE), ...v.rules }, players });
  const proxy = seat < 0 ? null : new Proxy(seat, { skill: 1, knobs: { ...preset('recorded'), counter: 1e9, border: 0 } });
  const bots = players.filter((p) => p.bot).map((p) => p.faction);
  const seats: Seat[] = bots.map(() => ({ out: AT.map(() => true), start: -1, nests: AT.map(() => 0), second: -1, army: 0, idle: 0, wall: 0 }));
  const rival = AT.map(() => 0);
  while (!w.over && w.tick < CAP) {
    step(w, proxy ? proxy.think(w) : []);
    w.fx = [];
    w.deaths = [];
    if (w.tick % TICK_HZ) continue;
    const now = w.tick / TICK_HZ, at = AT.indexOf(now), held = new Int32Array(NEUTRAL + 1);
    for (const n of w.nests) if (n.owner >= 0) held[n.owner]++;
    if (at >= 0 && proxy) rival[at] = held[seat];
    seats.forEach((s, k) => {
      const f = bots[k];
      if (s.second < 0 && held[f] > 1) s.second = now;
      if (at >= 0) (s.nests[at] = held[f]), (s.out[at] = w.factions[f].eliminated);
      if (now === 20) s.start = w.nests.find((n) => n.owner === f)?.type ?? -1;
      if (now !== 300) return;
      for (let i = 0; i < w.n; i++) {
        if (!w.alive[i] || w.owner[i] !== f) continue;
        s.army++;
        if (w.wallHold[i]) s.wall++;
        else if (!w.engaged[i] && (w.ox[i] - w.x[i]) ** 2 + (w.oy[i] - w.y[i]) ** 2 <= (w.arrive[i] * 1.8 + 6) ** 2) s.idle++;
      }
    });
  }
  AT.forEach((t, k) => {
    if (w.tick >= t * TICK_HZ) return;
    seats.forEach((s, b) => ((s.nests[k] = w.nests.filter((n) => n.owner === bots[b]).length), (s.out[k] = w.factions[bots[b]].eliminated)));
    if (proxy) rival[k] = w.nests.filter((n) => n.owner === seat).length;
  });
  return { seats, min: w.tick / TICK_HZ / 60, rival };
}

const games = await mapJobs(import.meta.url, jobs, playOne);
if (mainThread) {
  const f = (x: number, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : '-');
  console.log(`${BASE}, ${MODE}, ${SIZE}, terrain ${TERRAIN}, caves ${CAVES}, events ${EVENTS}; ${N} games a row, averages per bot.`);
  console.log('| level | rules | nests at 3:00 | 5:00 | 8:00 | stuck on one % 3/5/8 | out % 5/8 | second nest (s, median) | army at 5:00 | idle % | in walls % | player nests 3/5/8 |');
  console.log(`|${'---|'.repeat(12)}`);
  if (process.env.JSON) writeFileSync(process.env.JSON, JSON.stringify(jobs.map((j, i) => ({ ...j, ...games[i] }))));
  for (let at = 0; at < games.length; at += N) {
    const rs = games.slice(at, at + N), j = jobs[at], ss = rs.flatMap((r) => r.seats), army = avg(ss.map((s) => s.army));
    const stuck = (k: number) => f((100 * ss.filter((s) => !s.out[k] && s.nests[k] <= 1).length) / ss.length, 0);
    const out = (k: number) => f((100 * ss.filter((s) => s.out[k]).length) / ss.length, 0);
    console.log(`| ${[j.level, j.v, ...AT.map((_, k) => f(avg(ss.map((s) => s.nests[k])))), `${stuck(0)}/${stuck(1)}/${stuck(2)}`, `${out(1)}/${out(2)}`, f(median(ss.map((s) => (s.second < 0 ? Infinity : s.second))), 0),
      f(army, 0), f((100 * avg(ss.map((s) => s.idle))) / army, 0), f((100 * avg(ss.map((s) => s.wall))) / army, 0), MODE === 'player' ? AT.map((_, k) => f(avg(rs.map((r) => r.rival[k])))).join('/') : '-'].join(' | ')} |`);
  }
}
