// Where each army comes from (#511): every unit spawned in 4-player Conquest
// FFAs (one blob proxy against three bots, seat rotated, as plan-probe ffa),
// tagged by the nest that made it:
//   capital: the seat's own start nest (always a Hive)
//   home:    a nest by its own start (naturals, flanking Hives): nearest start is
//            its own and closer than HOME x the shortest start-to-start distance
//   centre:  the middle nest
//   rival:   another seat's start nest, taken from it
//   field:   everything else (neutral nests further out, rivals' homes)
// Shares are by units and by production time (units x spawn interval), in time bins.
//   npx vite-node scripts/probes/origin-probe.ts [games=16] [minutes=12] [sizes=medium,large] [difficulty=2]
// HOME_R=0.4 sets the home radius. Single-threaded: 16 games take a few minutes.
import { CAVES, EVENTS, TERRAIN } from '../env';
import { PERSONALITIES } from '../../src/sim/ai/bot/config';
import { Kind, NEST_KIND, NEUTRAL, NestType, TICK_HZ, UNIT_STATS } from '../../src/sim/constants';
import { createWorld, type MatchSetup } from '../../src/sim/setup';
import { peekStartKind } from '../../src/sim/starts';
import { step } from '../../src/sim/step';
import { applyMode } from '../../src/game/matchSetup';
import { Proxy, preset } from '../../src/proxy/proxy';

const games = Number(process.argv[2] ?? 16);
const minutes = Number(process.argv[3] ?? 12);
const sizes = (process.argv[4] ?? 'medium,large').split(',') as MatchSetup['size'][];
const difficulty = Number(process.argv[5] ?? 2);
const HOME = Number(process.env.HOME_R ?? 0.4);
const ORIGINS = ['capital', 'home', 'centre', 'rival', 'field'] as const;
const TYPES = ['Hive', 'Forge', 'Spire', 'Den', 'Bastion'];
const KINDS = ['Swarmer', 'Shield', 'Spear', 'Raider'];
const BINS = [0, 4, 8, minutes].filter((b, i, a) => b <= minutes && a.indexOf(b) === i);

type Seat = MatchSetup['players'][number];
/** [who: 0 proxy, 1 bots][bin][origin][kind] -> units and production seconds */
const units = [0, 1].map(() => BINS.slice(1).map(() => ORIGINS.map(() => [0, 0, 0, 0])));
const secs = [0, 1].map(() => BINS.slice(1).map(() => ORIGINS.map(() => [0, 0, 0, 0])));
/** home nests' types, to check the radius catches the naturals and flanking Hives */
const homeTypes = [0, 0, 0, 0, 0];
const takenTypes = [0, 0, 0, 0, 0];
const knobs = preset(process.env.PRESET ?? 'default');

for (let g = 0; g < games; g++) {
  const si = g % sizes.length, turn = Math.floor(g / sizes.length) % 4, round = Math.floor(g / (4 * sizes.length));
  const players = [0, 1, 2, 3].map((i): Seat => (i === turn ? { faction: i, team: i, human: true } : { faction: i, team: i, human: false, bot: { difficulty, personality: PERSONALITIES[(i + round) % 4] } }));
  const setup = applyMode({ seed: 8100 + round * 7 + si * 1000, size: sizes[si], terrain: TERRAIN, caves: CAVES, events: EVENTS, players }, 'conquest');
  const w = createWorld(setup);
  const proxy = new Proxy(turn, { skill: 1, knobs });
  // Starts, and each nest's origin for each seat.
  const caps = w.nests.filter((n) => n.owner >= 0 && n.owner !== NEUTRAL);
  let gap = Infinity;
  for (const a of caps) for (const b of caps) if (a !== b) gap = Math.min(gap, Math.hypot(a.x - b.x, a.y - b.y));
  const cx = w.width / 2, cy = w.height / 2;
  const origin = (nid: number, owner: number): number => {
    const n = w.nests[nid];
    const own = caps.find((c) => c.owner === owner);
    if (own && own.id === n.id) return 0;
    if (Math.hypot(n.x - cx, n.y - cy) < 1 && !caps.includes(n)) return 2;
    if (caps.includes(n)) return 3;
    let best = caps[0], bd = Infinity;
    for (const c of caps) {
      const d = Math.hypot(n.x - c.x, n.y - c.y);
      if (d < bd) (bd = d), (best = c);
    }
    return own && best.id === own.id && bd < HOME * gap ? 1 : 4;
  };
  for (const n of w.nests) {
    if (caps.includes(n)) continue;
    const near = caps.some((c) => Math.hypot(n.x - c.x, n.y - c.y) < HOME * gap);
    (near ? homeTypes : takenTypes)[n.type]++;
  }
  while (!w.over && w.tick < minutes * 60 * TICK_HZ) {
    // the kind each nest spawns this tick (a mixed start, #514, picks its own)
    const next = w.nests.map((n) => (n.owner < 0 || n.owner === NEUTRAL ? -1 : peekStartKind(w, n) >= 0 ? peekStartKind(w, n) : w.factions[n.owner].nestTypes & (1 << n.type) ? NEST_KIND[n.type] : Kind.Dot));
    step(w, proxy.think(w));
    w.fx = [];
    w.deaths = [];
    const b = BINS.findIndex((x, i) => i > 0 && w.tick <= x * 60 * TICK_HZ) - 1;
    for (const n of w.nests) {
      if (n.lastSpawn !== w.tick || n.owner < 0 || n.owner === NEUTRAL) continue;
      const kind = next[n.id] >= 0 ? next[n.id] : NEST_KIND[n.type];
      const who = n.owner === turn ? 0 : 1, o = origin(n.id, n.owner);
      units[who][b][o][kind]++;
      secs[who][b][o][kind] += UNIT_STATS[kind].interval / (n.type === NestType.Bastion ? 0.5 : 1);
    }
  }
  console.error(`game ${g + 1}/${games} ${sizes[si]} ${(w.tick / TICK_HZ / 60).toFixed(1)} min${w.over ? ' (over)' : ''}`);
}

const pc = (x: number, t: number) => `${t ? Math.round((100 * x) / t) : 0}%`.padStart(4);
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const nm = (c: number[], names: string[]) => names.map((n, i) => `${n} ${c[i]}`).join(', ');
console.log(`origin-probe: ${games} games, ${sizes.join(',')}, ${minutes} min cap, blob proxy vs 3 bots (difficulty ${difficulty}), home radius ${HOME} x start gap`);
console.log(`home nests by type: ${nm(homeTypes, TYPES)}; others: ${nm(takenTypes, TYPES)}`);
for (const [label, t] of [['units', units], ['production time', secs]] as const) {
  console.log(`\nBy ${label}. Per origin: its share of the army, then that origin's Swarmer/Shield/Spear/Raider split`);
  for (const who of [0, 1]) {
    for (let b = 0; b < BINS.length - 1; b++) {
      const rows = t[who][b];
      const all = sum(rows.map(sum));
      const kinds = [0, 1, 2, 3].map((k) => sum(rows.map((r) => r[k])));
      const cells = ORIGINS.map((o, i) => `${o} ${pc(sum(rows[i]), all)} (${rows[i].map((x) => pc(x, sum(rows[i])).trim()).join('/')})`);
      console.log(`${who ? 'bots ' : 'proxy'} ${BINS[b]}-${BINS[b + 1]}m  ${cells.join('  ')}  | all: ${KINDS.map((k, i) => `${k} ${pc(kinds[i], all).trim()}`).join(' ')}`);
      console.log(`             Swarmers from: ${ORIGINS.map((o, i) => `${o} ${pc(rows[i][0], kinds[0]).trim()}`).join('  ')}`);
    }
  }
}
