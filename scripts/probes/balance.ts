// Headless balance probe: run bot FFAs and report match length, how they
// ended, and how often the lead changed hands.
// Usage: npx vite-node scripts/probes/balance.ts [players] [size] [games] [difficulty]
// Games run on WORKERS threads (default 8, threads.ts).
import { mapJobs } from './threads';
import type { MapSize } from '../../src/sim/mapgen';
import { CAVES, EVENTS, LAYOUT, TERRAIN } from '../env';
import { createWorld } from '../../src/sim/setup';
import { step } from '../../src/sim/step';
import { PERSONALITIES } from '../../src/sim/ai/bot';
import { NEUTRAL, TICK_HZ } from '../../src/sim/constants';

const players = Number(process.argv[2] ?? 3);
const size = (process.argv[3] ?? 'small') as MapSize;
const games = Number(process.argv[4] ?? 12);
const difficulty = Number(process.argv[5] ?? 1);
/** One game: length, how it ended, the first knockout, lead changes, straggler seconds and whether the 2-minute leader lost. */
function playOne(g: number) {
  let straggle = 0;
  const w = createWorld({ terrain: TERRAIN, caves: CAVES, layout: LAYOUT, events: EVENTS, 
    seed: 1000 + g,
    size,
    players: Array.from({ length: players }, (_, i) => ({
      faction: i, team: i, human: false,
      bot: { difficulty, personality: PERSONALITIES[(i + g) % 4] },
    })),
  });
  let leader = -1, changes = 0, earlyLeader = -1, out = 0;
  while (!w.over && w.tick < 15 * 60 * TICK_HZ) {
    step(w, []);
    if (!out && w.factions.some((f) => f.eliminated)) out = w.tick;
    if (w.tick % TICK_HZ === 0) {
      // seconds spent as a straggler: alive, <=1 nest, under 20% of the leader's army
      const top = Math.max(...Array.from({ length: players }, (_, f) => w.unitCount[f]));
      for (let f = 0; f < players; f++) {
        if (w.factions[f].eliminated) continue;
        const nests = w.nests.filter((n) => n.owner === f).length;
        if (nests <= 1 && w.unitCount[f] < top * 0.2) straggle++;
      }
    }
    if (w.tick % (10 * TICK_HZ) === 0) {
      let l = 0;
      for (let f = 1; f < players; f++) if (w.unitCount[f] > w.unitCount[l]) l = f;
      if (l !== leader && w.tick > 30 * TICK_HZ) { if (leader >= 0) changes++; leader = l; }
      if (w.tick === 120 * TICK_HZ) earlyLeader = l;
    }
  }
  const how = w.factions.filter((f) => f.active && f.id < NEUTRAL && !f.eliminated).length > 1 ? 'domination' : 'elimination';
  return { min: w.tick / TICK_HZ / 60, how, out, changes, straggle, comeback: earlyLeader >= 0 && w.winnerTeam !== earlyLeader };
}

const played = await mapJobs(import.meta.url, Array.from({ length: games }, (_, g) => g), playOne);
let totalMin = 0, totalChanges = 0, comebacks = 0, firstOut = 0, straggle = 0;
played.forEach((r, g) => {
  const { min, how, out, changes } = r;
  totalMin += min; totalChanges += changes; firstOut += out / TICK_HZ / 60; straggle += r.straggle;
  if (r.comeback) comebacks++;
  console.log(`seed ${1000 + g}: ${min.toFixed(1)} min ${how}, first out ${(out / TICK_HZ / 60).toFixed(1)} min, lead changes ${changes}`);
});
console.log(`avg ${(totalMin / games).toFixed(1)} min, first knockout ${(firstOut / games).toFixed(1)} min, lead changes ${(totalChanges / games).toFixed(1)}, comebacks ${comebacks}/${games}, straggler time ${(straggle / games).toFixed(0)}s/game`);
