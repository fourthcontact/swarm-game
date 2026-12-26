// What routing costs (#534): matches of one human proxy and Hard bots, with
// drawn walls on and off. Per game: ms of sim per match second (median, p99,
// worst), path searches and whole maps' worth of tiles settled in the worst
// tick, the most fields kept and the most memory they took, and the final
// hash, so two builds can be shown to play the same match.
// Usage: TERRAIN=standard EVENTS=normal npx vite-node scripts/probes/flow-probe.ts [games, e.g. 0,2,16] [size] [players] [minutes]
//   EXTRA='{"walls":true,"retype":true}'   the rules added to Tactical for the walls-on rows (this is the default)
//   ONLY=on or ONLY=off  one of the two; WORKERS=1 for clean times
// Games number as in pace-probe: seat = game % players, map seed 8100 + 7 x round.
import { mainThread, mapJobs } from './threads';
import { CAVES, EVENTS, LAYOUT, TERRAIN } from '../env';
import { TICK_HZ } from '../../src/sim/constants';
import { ruleset } from '../../src/sim/rules';
import { createWorld, type MatchSetup } from '../../src/sim/setup';
import { fullHash } from '../../src/sim/snapshot';
import { step } from '../../src/sim/step';
import { PERSONALITIES } from '../../src/sim/ai/bot/config';
import { Proxy, preset } from '../../src/proxy/proxy';

const GAMES = (process.argv[2] ?? '0,2,16').split(',').map(Number);
const SIZE = (process.argv[3] ?? 'medium') as MatchSetup['size'];
const N = Number(process.argv[4] ?? 4);
const CAP = Number(process.argv[5] ?? 17) * 60 * TICK_HZ;
const EXTRA = JSON.parse(process.env.EXTRA ?? '{"walls":true,"retype":true}') as object;

function playOne({ g, on }: { g: number; on: boolean }): string {
  const seat = g % N, round = Math.floor(g / N);
  const players: MatchSetup['players'] = Array.from({ length: N }, (_, i) =>
    i === seat ? { faction: i, team: i, human: true } : { faction: i, team: i, human: false, bot: { difficulty: 2, personality: PERSONALITIES[(i + round) % 4] } });
  const rules = { ...ruleset('tactical'), startPick: false, ...(on ? EXTRA : {}) };
  const w = createWorld({ seed: 8100 + round * 7, size: SIZE, terrain: TERRAIN, caves: CAVES, events: EVENTS, layout: LAYOUT, rules, players });
  const proxy = new Proxy(seat, { skill: 1, knobs: { ...preset('default'), every: 2 } });
  const { flows, cols, rows } = w.terrain, s = flows.stats;
  const secs: number[] = [];
  let ms = 0, searches = 0, tiles = 0, kept = 0, bytes = 0, walls = 0, guards = 0;
  while (!w.over && w.tick < CAP) {
    const s0 = s.searches, t0 = s.tiles, at = performance.now();
    step(w, proxy.think(w));
    ms += performance.now() - at;
    searches = Math.max(searches, s.searches - s0);
    tiles = Math.max(tiles, s.tiles - t0);
    kept = Math.max(kept, flows.kept);
    bytes = Math.max(bytes, flows.bytes);
    walls = Math.max(walls, w.walls?.length ?? 0);
    guards = Math.max(guards, (w.guards?.length ?? 0) / 5);
    w.fx = [];
    w.deaths = [];
    if (w.tick % TICK_HZ === 0) secs.push(ms), (ms = 0);
  }
  secs.sort((a, b) => a - b);
  const q = (p: number) => secs[Math.min(secs.length - 1, Math.floor(p * secs.length))].toFixed(0);
  return [`${g} ${on ? 'walls' : 'no walls'}`, `${cols}x${rows}`, (w.tick / TICK_HZ / 60).toFixed(1), walls, guards, q(0.5), q(0.99), q(1), searches, (tiles / (cols * rows)).toFixed(1),
    (s.searches / w.tick).toFixed(2), (s.tiles / w.tick / (cols * rows)).toFixed(3), s.dropped, kept, (bytes / 1e6).toFixed(1), fullHash(w)].join(' | ');
}

const jobs = GAMES.flatMap((g) => [true, false].filter((on) => process.env.ONLY !== (on ? 'off' : 'on')).map((on) => ({ g, on })));
const rows = await mapJobs(import.meta.url, jobs, playOne);
if (mainThread) {
  console.log(`flow-probe: ${N} players, ${SIZE}, terrain ${TERRAIN}, caves ${CAVES}, events ${EVENTS}. ms are per match second.`);
  console.log('| game | tiles | min | walls | guards | ms median | p99 | worst | searches/tick max | maps/tick max | searches/tick mean | maps/tick mean | dropped | fields | MB | hash |');
  console.log(`|${'---|'.repeat(16)}`);
  for (const r of rows) console.log(`| ${r} |`);
}
