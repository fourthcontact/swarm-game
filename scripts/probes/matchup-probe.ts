// Rock-paper-scissors check: equal-cost armies of each unit kind fight in the
// open. Cost = production time at nest level 1, so armies are comparable.
// Prints win rate and the winner's surviving share of its starting value.
// Usage: npx vite-node scripts/probes/matchup-probe.ts [budgetSeconds] [trials]
// Games run on WORKERS threads (default 8, threads.ts).
import { mapJobs } from './threads';
import '../env';
import { World, spawnUnit } from '../../src/sim/world';
import { step } from '../../src/sim/step';
import { Kind, TICK_HZ, UNIT_STATS } from '../../src/sim/constants';

const budget = Number(process.argv[2] ?? 70);
const trials = Number(process.argv[3] ?? 8);
const names = ['Dot', 'Tank', 'Lancer', 'Swift'];
const kinds = [Kind.Dot, Kind.Tank, Kind.Lancer, Kind.Swift];

// Small armies can park on their arrival rings out of each other's notice
// range and never fight (#370). Once nobody is fighting or moving for a
// second, send each army at the other's centre, and keep re-aiming every
// tick so armies that pass through each other turn back. Big armies meet
// before any stall, so their fights play out as before.
const STALL = TICK_HZ;

function settled(w: World): boolean {
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i]) continue;
    if (w.engaged[i] || Math.abs(w.x[i] - w.px[i]) + Math.abs(w.y[i] - w.py[i]) > 0.05) return false;
  }
  return true;
}

function charge(w: World): void {
  const sx = [0, 0], sy = [0, 0], c = [0, 0];
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i]) continue;
    const f = w.owner[i];
    sx[f] += w.x[i];
    sy[f] += w.y[i];
    c[f]++;
  }
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i]) continue;
    const e = 1 - w.owner[i];
    w.ox[i] = sx[e] / c[e];
    w.oy[i] = sy[e] / c[e];
    w.arrive[i] = 0;
  }
}

function fight(a: number, b: number, seed: number): { winner: number; left: number } {
  const w = new World(seed, 800, 500);
  // No nests, so every side meets Domination's 0-nest need and the match ends at
  // 30 s; step() then stops advancing tick and the loop never exits (#366).
  // The fight decides the winner here, not the match rules.
  w.endless = true;
  for (const f of [0, 1]) {
    w.factions[f].active = true;
    w.setTeam(f, f);
  }
  const army = (f: number, k: number, x: number) => {
    const n = Math.round(budget / UNIT_STATS[k].interval);
    for (let i = 0; i < n; i++) {
      const y = 250 + ((i * 37 + seed * 11) % 160) - 80;
      spawnUnit(w, f, k, x + ((i * 13) % 50), y, 400, 250, 40);
    }
    return n;
  };
  const na = army(0, a, 150), nb = army(1, b, 600);
  let still = 0, charging = false;
  while (!w.over && w.tick < 90 * TICK_HZ && w.unitCount[0] > 0 && w.unitCount[1] > 0) {
    step(w, []);
    w.fx = [];
    w.deaths = [];
    if (!charging) {
      still = settled(w) ? still + 1 : 0;
      charging = still >= STALL;
    }
    if (charging) charge(w);
  }
  const winner = w.unitCount[0] > w.unitCount[1] ? 0 : w.unitCount[1] > w.unitCount[0] ? 1 : -1;
  const left = winner === 0 ? w.unitCount[0] / na : winner === 1 ? w.unitCount[1] / nb : 0;
  return { winner, left };
}

/** All the fights, row by row, trial by trial: each depends only on its own armies and seed. */
const pairs = kinds.flatMap((a) => kinds.filter((b) => b !== a).flatMap((b) => Array.from({ length: trials }, (_, t) => ({ a, b, t }))));
const fights = await mapJobs(import.meta.url, pairs, ({ a, b, t }) => (t % 2 === 0 ? fight(a, b, 100 + t) : fight(b, a, 100 + t)));
let at = 0;
console.log(`equal ${budget}s armies, ${trials} trials each. Cell = row's win rate (avg survivors of winner)`);
console.log('            ' + names.map((n) => n.padEnd(14)).join(''));
for (const a of kinds) {
  const cells: string[] = [];
  for (const b of kinds) {
    if (a === b) {
      cells.push('—'.padEnd(14));
      continue;
    }
    let wins = 0, left = 0;
    for (let t = 0; t < trials; t++) {
      // alternate sides to cancel positional bias
      const r = fights[at++];
      const aWon = t % 2 === 0 ? r.winner === 0 : r.winner === 1;
      if (aWon) {
        wins++;
        left += r.left;
      }
    }
    cells.push(`${Math.round((wins / trials) * 100)}% (${wins ? Math.round((left / wins) * 100) : 0}%)`.padEnd(14));
  }
  console.log(names[a].padEnd(12) + cells.join(''));
}
