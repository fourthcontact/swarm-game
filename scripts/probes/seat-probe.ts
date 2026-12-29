// Does the seat matter (#456)? Bot FFA Conquest by the ordinary Tactical rules (matchRules, no start
// picks), each map played several times with the players moved round it. Three things that a plain run
// ties together come apart: the faction (sim index: the order bots act in and ties fall), the start
// (which of the map's starts, in generation order) and the personality. With 4 players and 4 turns, each
// start has each faction and each personality once, and each faction each personality once.
//   npx vite-node scripts/probes/seat-probe.ts [maps=48] [size=medium] [difficulty=2] [first map=1] [minutes=40]
// Prints wins by faction, start (also by map shape) and personality, and nests and dots held at a few
// times, which show an early edge in fewer games than wins do. p: how often shuffling the labels map by
// map gives wins at least as uneven, which allows for games on one map being alike.
// "Same start wins" is how often two games on one map go to the same start: 1 in PLAYERS if every map is
// fair. It catches maps that favour a start each, when no start is favoured overall.
//   PLAYERS=4    players; personalities are only balanced as above with 4
//   ROTS=4       turns of each map (default PLAYERS): 1 is a plain run (faction = start)
//   SAME=expander  every bot the same personality
//   SEEDS=9173,500000  map s has seed s * 9173 + 500000 (the default is a fresh set)
//   SHAPE=1.3    only the maps that come out about this many times as wide as high
//   OUT=file.json  every game, for a closer look
// TERRAIN (default standard here), EVENTS (normal), CAVES, LAYOUT and WORKERS as in the other probes.
import { mainThread, mapJobs } from './threads';
import { writeFileSync } from 'node:fs';
import { CAVES, LAYOUT } from '../env';
import { applyMode, matchRules } from '../../src/game/matchSetup';
import { PERSONALITIES, type Personality } from '../../src/sim/ai/bot';
import { TICK_HZ } from '../../src/sim/constants';
import { generateMap, type EventLevel, type MapSize, type TerrainLevel } from '../../src/sim/mapgen';
import { Rng } from '../../src/sim/rng';
import { createWorld, mapParamsOf, type MatchSetup } from '../../src/sim/setup';
import { step } from '../../src/sim/step';

const P = Number(process.env.PLAYERS ?? 4);
const maps = Number(process.argv[2] ?? 48);
const size = (process.argv[3] ?? 'medium') as MapSize;
const difficulty = Number(process.argv[4] ?? 2);
const first = Number(process.argv[5] ?? 1);
const minutes = Number(process.argv[6] ?? 40);
const rots = Number(process.env.ROTS ?? P);
const same = process.env.SAME as Personality | undefined;
const [mul, add] = (process.env.SEEDS ?? '7919,900000').split(',').map(Number);
const terrain = (process.env.TERRAIN ?? 'standard') as TerrainLevel;
const events = (process.env.EVENTS ?? 'normal') as EventLevel;
/** minutes at which nests and dots are noted */
const MARKS = [1, 2, 4, 8, 12];

interface Job { s: number; rot: number }
/** Arrays by start: the faction there, its personality, and [nests, dots] at each mark the game reached. */
interface Played { s: number; rot: number; win: number; mins: number; faction: number[]; persona: string[]; marks: number[][][]; at: number[][]; shape: number; form?: string; layout?: string }

function playOne({ s, rot }: Job): Played {
  const faction = Array.from({ length: P }, (_, i) => (P === 4 ? i ^ rot : (i + rot) % P));
  // 4 players: two orthogonal Latin squares, so no pair of start, faction and personality is tied
  const persona = faction.map((f, i) => same ?? PERSONALITIES[((P === 4 ? i ^ [0, 2, 3, 1][rot] : f) + s) % PERSONALITIES.length]);
  const setup: MatchSetup = {
    ...applyMode({
      seed: s * mul + add, size, terrain, caves: CAVES, layout: LAYOUT, events,
      players: faction.map((f, i) => ({ faction: f, team: f, human: false, bot: { difficulty, personality: persona[i] } })),
    }, 'conquest'),
    rules: { ...matchRules('tactical', 'conquest'), startPick: false },
  };
  const map = generateMap(mapParamsOf(setup));
  const w = createWorld(setup);
  const marks: number[][][] = [];
  while (!w.over && w.tick < minutes * 60 * TICK_HZ) {
    step(w, []);
    w.fx = [];
    w.deaths = [];
    if (marks.length < MARKS.length && w.tick === MARKS[marks.length] * 60 * TICK_HZ) marks.push(faction.map((f) => [w.nests.filter((n) => n.owner === f).length, w.unitCount[f]]));
  }
  return { s, rot, win: w.over ? faction.indexOf(w.winnerTeam) : -1, mins: w.tick / TICK_HZ / 60, faction, persona, marks, at: map.nests.slice(0, P).map((n) => [Math.round(n.x), Math.round(n.y), map.width, map.height]), shape: Math.round(map.aspect! * 10) / 10, form: map.form, layout: map.layout };
}

const shape = Number(process.env.SHAPE ?? 0);
const shaped = (s: number) => {
  const m = generateMap({ seed: s * mul + add, size, players: P, terrain, caves: CAVES, layout: LAYOUT, events });
  return Math.abs(m.aspect! - shape) < 0.05;
};
const jobs: Job[] = [];
for (let s = first; s < first + maps; s++) if (!shape || shaped(s)) for (let rot = 0; rot < rots; rot++) jobs.push({ s, rot });
const t0 = performance.now();
const games = await mapJobs(import.meta.url, jobs, playOne);
if (mainThread && process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify(games));

/** How often shuffling the labels map by map gives counts at least as uneven. */
function shuffled(perMap: number[][]): number {
  const rng = new Rng(4561), N = 20000;
  const uneven = (c: number[]) => c.reduce((a, v) => a + v * v, 0);
  const real = uneven(perMap[0].map((_, i) => perMap.reduce((a, m) => a + m[i], 0)));
  let hits = 0;
  for (let k = 0; k < N; k++) {
    const c = perMap[0].map(() => 0);
    for (const m of perMap) {
      const o = m.map((_, i) => i);
      for (let i = o.length - 1; i > 0; i--) { const j = rng.int(i + 1); [o[i], o[j]] = [o[j], o[i]]; }
      o.forEach((j, i) => (c[i] += m[j]));
    }
    if (uneven(c) >= real) hits++;
  }
  return (hits + 1) / (N + 1);
}

/** One table: wins, and nests and dots as a share of the average player's, by label `of(game, start)`. */
function table(name: string, labels: string[], of: (g: Played, start: number) => number): void {
  const byMap = new Map<number, number[]>();
  for (const g of games) {
    if (!byMap.has(g.s)) byMap.set(g.s, labels.map(() => 0));
    if (g.win >= 0) byMap.get(g.s)![of(g, g.win)]++;
  }
  const wins = labels.map((_, l) => [...byMap.values()].reduce((a, m) => a + m[l], 0));
  console.log(`\nby ${name}: wins ${wins.join(' / ')}   p ${shuffled([...byMap.values()]).toFixed(4)}`);
  for (const [l, label] of labels.entries()) {
    const cell = MARKS.map((m, k) => {
      const at = [0, 1].map((what) => {
        const v = games.filter((g) => g.marks[k]).map((g) => {
          const all = g.marks[k].reduce((a, b) => a + b[what], 0) / P;
          return all ? g.marks[k].reduce((a, b, i) => a + (of(g, i) === l ? b[what] : 0), 0) / all : 1;
        });
        const mean = v.reduce((a, b) => a + b, 0) / v.length;
        const se = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length / v.length);
        return `${mean.toFixed(2)}±${se.toFixed(2)}`;
      });
      return `${m}m ${at.join(' ')}`;
    });
    console.log(`  ${label.padEnd(12)} nests, dots (1 = average): ${cell.join(' | ')}`);
  }
}

const ended = games.filter((g) => g.win >= 0);
console.log(`seat-probe: ${jobs.length / rots} ${size} maps from ${first} (seeds s*${mul}+${add}) x ${rots} turns = ${games.length} games, difficulty ${difficulty}, terrain ${terrain}, events ${events}, ${same ?? 'personalities rotated'}; ${games.length - ended.length} capped at ${minutes} min, average ${(games.reduce((a, g) => a + g.mins, 0) / games.length).toFixed(1)} min; ${((performance.now() - t0) / 1000).toFixed(0)} s`);
const nums = Array.from({ length: P }, (_, i) => String(i));
table('faction', nums, (g, i) => g.faction[i]);
table('start', nums, (g, i) => i);
const shapes = [...new Set(ended.map((g) => g.shape))].sort((a, b) => a - b);
for (const a of shapes) {
  const at = ended.filter((g) => g.shape === a);
  console.log(`  wins on maps ${a.toFixed(1)} times as wide as high: ${nums.map((_, i) => at.filter((g) => g.win === i).length).join(' / ')}`);
}
if (rots > 1) {
  let pairs = 0, alike = 0;
  const each: number[] = [];
  for (let s = first; s < first + maps; s++) {
    const wins = ended.filter((g) => g.s === s).map((g) => g.win);
    let n = 0, k = 0;
    for (let i = 0; i < wins.length; i++) for (let j = 0; j < i; j++) n++, (k += wins[i] === wins[j] ? 1 : 0);
    if (n) each.push(k / n), (pairs += n), (alike += k);
  }
  const mean = each.reduce((a, b) => a + b, 0) / each.length;
  const se = Math.sqrt(each.reduce((a, b) => a + (b - mean) ** 2, 0)) / each.length;
  console.log(`  same start wins two games on one map: ${((100 * alike) / pairs).toFixed(1)}% ±${(100 * se).toFixed(1)} (fair ${(100 / P).toFixed(1)}%)`);
}
if (!same && P === 4) table('personality', [...PERSONALITIES], (g, i) => PERSONALITIES.indexOf(g.persona[i] as Personality));
