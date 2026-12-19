// Start types in a round robin (#514): 4-player Conquest FFAs of bots with start
// picks on, each seat's start set to a different type by a `start` command
// just after the bots' own picks, types rotated through the seats
// and personalities rotated apart from them, so neither seat nor personality biases
// a type. Prints each start type's win rate (a capped game goes to the most nests),
// average place and its army's kind mix. If free choice is to stay a choice, no type
// should win much more than a quarter.
//   npx vite-node scripts/probes/start-probe.ts [games=32] [sizes=medium,large] [difficulty=2] [first game=0] [minutes=15]
// TYPES='[0,1,3,0]' (the default) sets the four start types, repeats allowed. Types outside
// START_PICK.types are refused, so to test one add it there first, e.g. in a scratch edit.
// LOCK=8 locks powers for every seat (a POWER_LOCK bitmask: 8 Barrage), to see where a type's edge comes from.
// Prints a `#json` line of raw counts, so shards (first game) can be added up.
import { RULES_DEFAULT } from '../../src/sim/rules';
import { CAVES, EVENTS, TERRAIN } from '../env';
import { PERSONALITIES } from '../../src/sim/ai/bot/config';
import { NEST_NAMES, TICK_HZ } from '../../src/sim/constants';
import { createWorld, type MatchSetup } from '../../src/sim/setup';
import { step } from '../../src/sim/step';
import { applyMode } from '../../src/game/matchSetup';
import { defaultMods } from '../../src/sim/mods';

const games = Number(process.argv[2] ?? 32);
const sizes = (process.argv[3] ?? 'medium,large').split(',') as MatchSetup['size'][];
const difficulty = Number(process.argv[4] ?? 2);
const first = Number(process.argv[5] ?? 0);
const minutes = Number(process.argv[6] ?? 15);
const types: number[] = process.env.TYPES ? JSON.parse(process.env.TYPES) : [0, 1, 3, 0];
const lock = Number(process.env.LOCK ?? 0);

/** by slot in `types`: games, wins (a capped game's leader counts), place sum, units spawned by kind */
const stat = types.map(() => ({ games: 0, wins: 0, place: 0, kinds: [0, 0, 0, 0, 0] }));
let mins = 0, capped = 0;
for (let g = first; g < first + games; g++) {
  const si = g % sizes.length, rot = Math.floor(g / sizes.length) % 4, round = Math.floor(g / (4 * sizes.length));
  // seat i gets slot (i + rot) % 4 and personality (i + round) % 4
  const slot = [0, 1, 2, 3].map((i) => (i + rot) % 4);
  const players = [0, 1, 2, 3].map((i): MatchSetup['players'][number] => ({ faction: i, team: i, human: false, bot: { difficulty, personality: PERSONALITIES[(i + round) % 4] }, ...(lock ? { mods: { ...defaultMods(), lockedPowers: lock } } : {}) }));
  const w = createWorld({ ...applyMode({ seed: 9100 + round * 7 + si * 1000, size: sizes[si], terrain: TERRAIN, caves: CAVES, events: EVENTS, players }, 'conquest'), rules: { ...RULES_DEFAULT, startPick: true } });
  const kinds = [0, 1, 2, 3].map(() => [0, 0, 0, 0, 0]);
  const seen = new Uint8Array(w.alive.length);
  while (!w.over && w.tick < minutes * 60 * TICK_HZ) {
    // tick 1: the bots pick; tick 2: each seat's type for this game
    step(w, w.tick === 1 ? slot.map((s, i) => ({ t: 'start' as const, p: i, type: types[s] })) : []);
    w.fx = [];
    w.deaths = [];
    // count each new unit once by its owner and kind
    if (w.tick % 10 === 0)
      for (let u = 0; u < w.n; u++) {
        if (!w.alive[u]) seen[u] = 0;
        else if (!seen[u] && w.owner[u] < 4) (seen[u] = 1), kinds[w.owner[u]][w.kind[u]]++;
      }
  }
  mins += w.tick / TICK_HZ / 60;
  if (!w.over) capped++;
  const nests = (f: number) => w.nests.filter((n) => n.owner === f).length;
  const order = [0, 1, 2, 3].sort((a, b) => {
    const fa = w.factions[a], fb = w.factions[b];
    const sa = fa.team === w.winnerTeam ? 1e9 : fa.eliminated ? fa.eliminatedTick : 1e8 + nests(a);
    const sb = fb.team === w.winnerTeam ? 1e9 : fb.eliminated ? fb.eliminatedTick : 1e8 + nests(b);
    return sb - sa;
  });
  order.forEach((f, place) => {
    const s = stat[slot[f]];
    s.games++;
    s.place += place + 1;
    if (place === 0) s.wins++;
    kinds[f].forEach((c, k) => (s.kinds[k] += c));
  });
  console.error(`game ${g + 1} ${sizes[si]} ${(w.tick / TICK_HZ / 60).toFixed(1)} min, winner ${NEST_NAMES[types[slot[order[0]]]]}`);
}
const KINDS = ['Swarmer', 'Shield', 'Spear', 'Raider'];
console.log(`start-probe: ${games} games from ${first}, ${sizes.join(',')}, difficulty ${difficulty}, ${minutes} min cap (${capped} capped), average length ${(mins / games).toFixed(1)} min`);
stat.forEach((s, i) => {
  const all = s.kinds.slice(0, 4).reduce((a, b) => a + b, 0) || 1;
  console.log(`${NEST_NAMES[types[i]].padEnd(8)} win ${((100 * s.wins) / s.games).toFixed(0).padStart(3)}%  place ${(s.place / s.games).toFixed(2)}  army ${KINDS.map((k, j) => `${k} ${Math.round((100 * s.kinds[j]) / all)}%`).join(' ')}`);
});
console.log('#json ' + JSON.stringify({ types, games, capped, mins, stat }));
