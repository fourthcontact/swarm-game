// Formation moves in bot matches (#505): how often do bots' orders march in formation?
// Counts units that start a march (World.march going from 0 to a pace) in 4-bot medium matches, 5 minutes each.
// Usage: npx vite-node scripts/probes/march-probe.ts [seeds, default 4,5,6,7]   (OFF=1: formations off; TERRAIN, CAVES as in scripts/env.ts)
// Games run on WORKERS threads (default 8, threads.ts).
import { mapJobs } from './threads';
import { CAVES, TERRAIN } from '../env';
import { FORMATION } from '../../src/sim/constants';
import { createWorld } from '../../src/sim/setup';
import { step } from '../../src/sim/step';
import { botMatch } from '../../tests/helpers';

FORMATION.on = process.env.OFF !== '1';
const seeds = (process.argv[2] ?? '4,5,6,7').split(',').map(Number);
/** One match: how many units started a march. */
function playOne(seed: number): number {
  const w = createWorld({ ...botMatch(seed, 4, 'medium'), terrain: TERRAIN, caves: CAVES });
  const prev = new Float64Array(w.march.length);
  let started = 0;
  for (let t = 0; t < 300 * 30 && !w.over; t++) {
    step(w, []);
    w.fx = [];
    w.deaths = [];
    for (let i = 0; i < w.n; i++) {
      if (w.march[i] > 0 && !(prev[i] > 0)) started++;
      prev[i] = w.march[i];
    }
  }
  return started;
}
const played = await mapJobs(import.meta.url, seeds, playOne);
const total = played.reduce((a, b) => a + b, 0);
const rows = seeds.map((seed, i) => `seed ${seed}: ${played[i]}`);
console.log(`unit-marches per 5-minute 4-bot match (formations ${FORMATION.on ? 'on' : 'off'}, terrain ${TERRAIN}, caves ${CAVES}): ${rows.join(' | ')} | mean ${(total / seeds.length).toFixed(0)}`);
