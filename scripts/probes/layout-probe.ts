// Map layouts in bot team matches (#409): how long matches run, how many end,
// and whether a team or a seat in a team wins more than its share. Seats in
// a team stand in different places on the sides and strip layouts, so a
// seat skew shows as one seat's units surviving to the end more often.
// Usage: npx vite-node scripts/probes/layout-probe.ts [games] [difficulty] [layouts] [cases]
//   e.g. npx vite-node scripts/probes/layout-probe.ts 10 2 classic,sides,strip large:2v2,large:3v3
// MINUTES caps a game (default 30). TERRAIN, CAVES and EVENTS as in scripts/env.ts.
// NOGATES=1 takes a map's fixed gates (#408) away, to compare with them.
import { CAVES, EVENTS, TERRAIN } from '../env';
import { PERSONALITIES } from '../../src/sim/ai/bot';
import { TICK_HZ } from '../../src/sim/constants';
import type { MapLayout, MapSize } from '../../src/sim/mapgen';
import { createWorld, type MatchSetup } from '../../src/sim/setup';
import { step } from '../../src/sim/step';

const games = Number(process.argv[2] ?? 10);
const difficulty = Number(process.argv[3] ?? 2);
const layouts = (process.argv[4] ?? 'classic,sides,strip,hubs,rim').split(',') as MapLayout[];
const cases = (process.argv[5] ?? 'large:2v2,large:3v3').split(',');
const MINUTES = Number(process.env.MINUTES ?? 30);

function setupOf(size: MapSize, split: string, seed: number, layout: MapLayout): MatchSetup {
  const players: MatchSetup['players'] = [];
  split.split('v').map(Number).forEach((k, team) => {
    for (let i = 0; i < k; i++) {
      const f = players.length;
      // The same personalities seat for seat on every team: a skew is the map's, not the bots'.
      players.push({ faction: f, team, human: false, bot: { difficulty, personality: PERSONALITIES[(seed + i) % PERSONALITIES.length] } });
    }
  });
  return { seed, size, terrain: TERRAIN, events: EVENTS, caves: CAVES, layout, players };
}

for (const c of cases) {
  const [size, split] = c.split(':') as [MapSize, string];
  const sizes = split.split('v').map(Number);
  console.log(`\n${size} ${split}, ${games} games, difficulty ${difficulty}, terrain ${TERRAIN}`);
  console.log('layout    minutes  ended  wins by team        seat in team: alive at end');
  for (const layout of layouts) {
    const wins = sizes.map(() => 0), seatAlive = Array.from({ length: Math.max(...sizes) }, () => 0);
    let ended = 0, minutes = 0, gates = 0;
    for (let g = 0; g < games; g++) {
      const setup = setupOf(size, split, 1000 + g, layout);
      const w = createWorld(setup);
      if (process.env.NOGATES) w.gates = [];
      gates += w.gates.length;
      while (!w.over && w.tick < MINUTES * 60 * TICK_HZ) {
        step(w, []);
        w.fx = [];
      }
      minutes += w.tick / TICK_HZ / 60;
      if (w.over) {
        ended++;
        const alive = setup.players.find((p) => !w.factions[p.faction].eliminated);
        if (alive) wins[alive.team]++;
      }
      // each team's k-th seat (its place in its team), alive at the end
      const seen = new Map<number, number>();
      for (const p of setup.players) {
        const k = seen.get(p.team) ?? 0;
        seen.set(p.team, k + 1);
        if (!w.factions[p.faction].eliminated) seatAlive[k]++;
      }
    }
    console.log(`${layout.padEnd(9)} ${(minutes / games).toFixed(1).padStart(7)}  ${`${ended}/${games}`.padEnd(5)}  ${wins.join(' / ').padEnd(18)}  ${seatAlive.join(' / ')}${gates ? `  (${(gates / games).toFixed(1)} map gates)` : ''}`);
  }
}
