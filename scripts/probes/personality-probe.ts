// Personality balance: win rate and average finishing place per personality.
// Every game seats all personalities, rotated across seats, so map position
// doesn't bias results. Finish order: winner 1st, then survivors by nests,
// then eliminated players by how long they lasted.
// Usage: npx vite-node scripts/probes/personality-probe.ts [players] [size] [games] [difficulty]
// Games run on WORKERS threads (default 8, games.ts).
// With attune on (ATTUNE='{"on":true}', #461) it also prints attunes per game and the share of the match with a doctrine held.
import type { MapSize } from '../../src/sim/mapgen';
import { PERSONALITIES, type Personality } from '../../src/sim/ai/bot';
import { ATTUNE } from '../../src/sim/constants';
import '../env';
import { playOn } from './games';
import type { PersGame, SeatResult } from './personality-match';

const players = Number(process.argv[2] ?? 4);
const size = (process.argv[3] ?? 'medium') as MapSize;
const games = Number(process.argv[4] ?? 40);
const difficulty = Number(process.argv[5] ?? 1);

const jobs: PersGame[] = Array.from({ length: games }, (_, g) => ({
  seed: 5000 + g,
  size,
  difficulty,
  pers: Array.from({ length: players }, (_, i) => PERSONALITIES[(i + g) % 4]),
}));
const played = await playOn<PersGame, SeatResult[]>(new URL('./personality-worker.ts', import.meta.url), jobs);

const stat = new Map<Personality, { games: number; wins: number; place: number; spawned: number; kills: number; captured: number; attuned: number; doctrine: number }>();
for (const p of PERSONALITIES) stat.set(p, { games: 0, wins: 0, place: 0, spawned: 0, kills: 0, captured: 0, attuned: 0, doctrine: 0 });
played.forEach((seats, g) =>
  seats.forEach((r, f) => {
    const s = stat.get(jobs[g].pers[f])!;
    s.games++;
    s.place += r.place + 1;
    if (r.place === 0) s.wins++;
    s.spawned += r.spawned;
    s.kills += r.kills;
    s.captured += r.captured;
    s.attuned += r.attuned;
    s.doctrine += r.doctrine;
  }),
);
console.log(`${players}p ${size}, ${games} games, difficulty ${difficulty} (fair win rate ${(100 / players).toFixed(0)}%)`);
for (const [p, s] of stat) {
  if (!s.games) continue;
  console.log(
    `${p.padEnd(12)} win ${((s.wins / s.games) * 100).toFixed(0).padStart(3)}%  avg place ${(s.place / s.games).toFixed(2)}  ` +
      `spawned ${(s.spawned / s.games).toFixed(0).padStart(4)}  kills ${(s.kills / s.games).toFixed(0).padStart(4)}  captures ${(s.captured / s.games).toFixed(1)}` +
      (ATTUNE.on ? `  attunes ${(s.attuned / s.games).toFixed(1)}  doctrine ${((s.doctrine / s.games) * 100).toFixed(0)}% of the match` : ''),
  );
}
