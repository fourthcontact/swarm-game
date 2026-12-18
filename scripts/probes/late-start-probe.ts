// A bot that does nothing until `wake`, then plays normally (Expander, Normal).
// Compares its finishing place with an identical bot that plays from the start.
// Games run on WORKERS threads (default 8, threads.ts).
import { mapJobs } from './threads';
import { CAVES, EVENTS, LAYOUT, TERRAIN } from '../env';
import { PERSONALITIES } from '../../src/sim/ai/bot';
import { createWorld } from '../../src/sim/setup';
import { step } from '../../src/sim/step';
import { BALANCE, TICK_HZ } from '../../src/sim/constants';

const games = Number(process.argv[2] ?? 40);
const wakeMin = Number(process.argv[3] ?? 2.5);
const base = { ...BALANCE };
const econ: [string, Partial<typeof BALANCE>][] = [
  ['steeper width penalty (exp .75)', { nestExponent: 0.75 }],
  ['current economy', {}],
];
/** One game under economy row `e`: the bot's finishing place. */
function playOne({ e, late, g }: { e: number; late: boolean; g: number }) {
  Object.assign(BALANCE, base, econ[e][1]); // a worker plays many rows: set this one's constants, restore after
  const w = createWorld({ terrain: TERRAIN, caves: CAVES, layout: LAYOUT, events: EVENTS, 
    seed: 8000 + g, size: 'medium',
    players: [0, 1, 2, 3].map((f, i) => ({ faction: f, team: f, human: false, bot: { difficulty: 1, personality: i === 0 ? 'expander' : PERSONALITIES[(i + g) % 4] } })),
  });
  const me = w.bots.find((b) => b.faction === 0)!;
  if (late) {
    const orig = me.update.bind(me);
    me.update = (ww) => { if (ww.tick >= wakeMin * 60 * TICK_HZ) orig(ww); };
  }
  while (!w.over && w.tick < 15 * 60 * TICK_HZ) { step(w, []); w.fx = []; w.deaths = []; }
  const f0 = w.factions[0];
  let place: number;
  if (w.winnerTeam === 0) place = 1;
  else if (f0.eliminated) place = 1 + [1, 2, 3].filter((f) => !w.factions[f].eliminated || w.factions[f].eliminatedTick > f0.eliminatedTick).length;
  else place = 2;
  Object.assign(BALANCE, base);
  return place;
}
const rowsOf = econ.flatMap((_, e) => [false, true].map((late) => ({ e, late })));
const played = await mapJobs(import.meta.url, rowsOf.flatMap((r) => Array.from({ length: games }, (_, g) => ({ ...r, g }))), playOne);
rowsOf.forEach(({ e, late }, i) => {
  let placeSum = 0, wins = 0;
  for (const place of played.slice(i * games, (i + 1) * games)) {
    placeSum += place;
    if (place === 1) wins++;
  }
  console.log(`${econ[e][0].padEnd(36)} ${late ? `idle until ${wakeMin}m` : 'plays from start '}  wins ${String(wins).padStart(2)}/${games}  avg place ${(placeSum / games).toFixed(2)}`);
});
