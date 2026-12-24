// Drawn walls, retype and shelter (#534) in bot-only games: win rate by
// personality, match length (median, p90), the share capped, and per game:
// walls drawn, wall segments broken, retypes, sheltered nest-seconds, nests lost.
// Personalities rotate across seats, as in personality-probe.
// Usage: npx vite-node scripts/probes/walls-probe.ts [players] [size] [games] [difficulty] [cap minutes]
//   RULES='{"base":"tactical","walls":true,"retype":true}' to play with the rules on; WALLS='{...}' and WALL_BOT='{...}' to tune.
import type { MapSize } from '../../src/sim/mapgen';
import { PERSONALITIES } from '../../src/sim/ai/bot';
import { RULES_NAME } from '../env';
import { playOn } from './games';
import type { WallsGame, WallsResult } from './walls-match';

const players = Number(process.argv[2] ?? 4);
const size = (process.argv[3] ?? 'medium') as MapSize;
const games = Number(process.argv[4] ?? 40);
const difficulty = Number(process.argv[5] ?? 3);
const cap = Number(process.argv[6] ?? 30);

const jobs: WallsGame[] = Array.from({ length: games }, (_, g) => ({
  seed: 7000 + g,
  size,
  difficulty,
  cap,
  pers: Array.from({ length: players }, (_, i) => PERSONALITIES[(i + g) % 4]),
}));
const res = await playOn<WallsGame, WallsResult>(new URL('./walls-worker.ts', import.meta.url), jobs);

const wins = new Map<string, number>(), seats = new Map<string, number>();
const sum = { walls: 0, broken: 0, retypes: 0, shelter: 0, lost: 0 };
const wallsBy = new Map<string, number>();
res.forEach((r, g) => {
  jobs[g].pers.forEach((p, f) => {
    seats.set(p, (seats.get(p) ?? 0) + 1);
    if (r.winner === f) wins.set(p, (wins.get(p) ?? 0) + 1);
    wallsBy.set(p, (wallsBy.get(p) ?? 0) + r.walls[f]);
  });
  for (const k of Object.keys(sum) as (keyof typeof sum)[]) sum[k] += r[k].reduce((a, b) => a + b, 0);
});
const secs = res.map((r) => r.secs).sort((a, b) => a - b);
const q = (p: number) => secs[Math.min(secs.length - 1, Math.floor(p * secs.length))] / 60;
console.log(`walls-probe ${RULES_NAME}: ${players}p ${size}, ${games} games, difficulty ${difficulty}, cap ${cap} min (fair ${(100 / players).toFixed(0)}%)`);
for (const p of PERSONALITIES) {
  const s = seats.get(p) ?? 0;
  if (s) console.log(`${p.padEnd(12)} win ${(((wins.get(p) ?? 0) / s) * 100).toFixed(0).padStart(3)}%  walls/seat ${((wallsBy.get(p) ?? 0) / s).toFixed(1)}`);
}
const per = (v: number) => (v / games).toFixed(1);
console.log(`length median ${q(0.5).toFixed(1)} min, p90 ${q(0.9).toFixed(1)}; capped ${((res.filter((r) => r.capped).length / games) * 100).toFixed(0)}%`);
console.log(`per game: walls ${per(sum.walls)}, segments broken ${per(sum.broken)}, retypes ${per(sum.retypes)}, sheltered nest-min ${(sum.shelter / 60 / games).toFixed(1)}, nests lost ${per(sum.lost)}`);
