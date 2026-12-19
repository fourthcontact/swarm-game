// Warp (#407): what gates change in bot team matches. Each seed is played
// twice, with Warp on and off (the world's `warpOn`), on the splits given.
// Reports gates opened a match by reason (WARP_WHY), enemy dots that rode a
// gate, nests lost to an enemy a match, match length, and wins by team (each
// team's seats are the same on and off, so a skew shows as one team's share
// moving). To pass (the design note): Giant match length moves under 10%, no
// skew by seat, and few warp-rush wins.
// Usage: npx vite-node scripts/probes/warp-probe.ts [games] [difficulty] [cases]
//   e.g. npx vite-node scripts/probes/warp-probe.ts 12 2 large:3v3,giant:6v6,giant:4v4v4
// MINUTES caps a game (default 30); WARPBOT='{"far":700}' patches WARP_BOT (scripts/env.ts).
// Games run on WORKERS threads (default 8, threads.ts).
import { mapJobs } from './threads';
import { CAVES, EVENTS, LAYOUT, TERRAIN } from '../env';
import { PERSONALITIES } from '../../src/sim/ai/bot';
import { WARP_WHY } from '../../src/sim/ai/bot/config';
import { NEUTRAL, TICK_HZ } from '../../src/sim/constants';
import type { MapSize } from '../../src/sim/mapgen';
import { createWorld, type MatchSetup } from '../../src/sim/setup';
import { step } from '../../src/sim/step';

const games = Number(process.argv[2] ?? 12);
const difficulty = Number(process.argv[3] ?? 2);
const cases = (process.argv[4] ?? 'large:3v3,giant:6v6,giant:4v4v4').split(',');
const MINUTES = Number(process.env.MINUTES ?? 30);

function setupOf(size: MapSize, split: string, seed: number): MatchSetup {
  const players: MatchSetup['players'] = [];
  split.split('v').map(Number).forEach((k, team) => {
    for (let i = 0; i < k; i++) {
      const f = players.length;
      players.push({ faction: f, team, human: false, bot: { difficulty, personality: PERSONALITIES[(seed + f) % PERSONALITIES.length] } });
    }
  });
  return { seed, size, terrain: TERRAIN, events: EVENTS, caves: CAVES, layout: LAYOUT === 'random' ? undefined : LAYOUT, players };
}

interface Game {
  winner: number;
  end: number;
  casts: number[];
  /** enemy dots carried through a gate */
  riders: number;
  /** nests taken from a faction by an enemy of its team */
  lost: number;
}

function play(size: MapSize, split: string, seed: number, on: boolean): Game {
  const w = createWorld(setupOf(size, split, seed));
  w.warpOn = on && w.warpOn;
  const owner = w.nests.map((n) => n.owner);
  let riders = 0, lost = 0;
  // enemy dots headed into a gate, by uid: the gate's exit and team
  const enemy = new Map<number, { x: number; y: number }>();
  while (!w.over && w.tick < MINUTES * 60 * TICK_HZ) {
    enemy.clear();
    for (let i = 0; i < w.n; i++) {
      if (!w.alive[i] || !w.via[i]) continue;
      const g = w.gates.find((o) => o.id === Math.abs(w.via[i]));
      if (g && g.team !== w.teamOf[w.owner[i]]) enemy.set(w.uid[i], w.via[i] > 0 ? { x: g.bx, y: g.by } : { x: g.ax, y: g.ay });
    }
    step(w, []);
    w.fx = [];
    w.deaths = [];
    if (enemy.size) {
      for (let i = 0; i < w.n; i++) {
        const e = w.alive[i] ? enemy.get(w.uid[i]) : undefined;
        if (e && !w.via[i] && (w.x[i] - e.x) ** 2 + (w.y[i] - e.y) ** 2 < 60 * 60) riders++;
      }
    }
    // a capture passes through unowned, so compare with the last faction that held it
    for (const n of w.nests) {
      const was = owner[n.id];
      if (n.owner === was || n.owner < 0 || n.owner === NEUTRAL) continue;
      if (was >= 0 && was !== NEUTRAL && w.hostile(was, n.owner)) lost++;
      owner[n.id] = n.owner;
    }
  }
  const casts = WARP_WHY.map(() => 0);
  for (const b of w.bots) b.warps.forEach((k, i) => (casts[i] += k));
  return { winner: w.over ? w.winnerTeam : -1, end: w.tick / TICK_HZ, casts, riders, lost };
}

const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
const pct = (x: number) => `${Math.round(x * 100)}%`;

const jobs = cases.flatMap((c) => Array.from({ length: games }, (_, g) => [false, true].map((on) => ({ c, seed: 4070 + g * 13, on }))).flat());
const played = await mapJobs(import.meta.url, jobs, (j: { c: string; seed: number; on: boolean }) => {
  const [size, split] = j.c.split(':') as [MapSize, string];
  return play(size, split, j.seed, j.on);
});
cases.forEach((c, ci) => {
  const [size, split] = c.split(':') as [MapSize, string];
  const teams = split.split('v').length;
  const arms: Record<'off' | 'on', Game[]> = { off: [], on: [] };
  played.slice(ci * 2 * games, (ci + 1) * 2 * games).forEach((r, i) => arms[i & 1 ? 'on' : 'off'].push(r));
  console.log(`\n=== warp on ${size} ${split}, difficulty ${difficulty}: ${games} seeds`);
  for (const [name, list] of Object.entries(arms)) {
    const wins = Array.from({ length: teams }, (_, k) => list.filter((r) => r.winner === k).length);
    const open = list.filter((r) => r.winner < 0).length;
    const casts = WARP_WHY.map((why, i) => `${why} ${(avg(list.map((r) => r.casts[i]))).toFixed(1)}`).join(', ');
    console.log(`  warp ${name.padEnd(3)}: ${(avg(list.map((r) => r.end)) / 60).toFixed(1)}m on average; wins by team ${wins.map((k, i) => `${i}: ${k} (${pct(k / games)})`).join(', ')}; unfinished ${open}`);
    console.log(`    gates a match: ${casts}; enemy riders ${list.reduce((a, r) => a + r.riders, 0)}; nests lost to an enemy a match ${avg(list.map((r) => r.lost)).toFixed(1)}`);
  }
  const offEnd = avg(arms.off.map((r) => r.end)), onEnd = avg(arms.on.map((r) => r.end));
  let changed = 0;
  for (let g = 0; g < games; g++) if (arms.off[g].winner !== arms.on[g].winner) changed++;
  console.log(`  match length ${onEnd >= offEnd ? '+' : ''}${pct(onEnd / offEnd - 1)} with warp; ${changed} of ${games} seeds changed winner`);
});
