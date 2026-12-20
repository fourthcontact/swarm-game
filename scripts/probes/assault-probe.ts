// Mixed against mono at an enemy nest (#529), headless: mix-probe fights in the
// open, where unit jobs never fire, so this one puts a defended, spawning
// level-1 Hive in the way. A mixed army (SHIELDS Shields, SPEARS Spears, the
// rest Swarmers) and a Swarmer army of the same production time each attack it
// from 420 px off, orders re-sent every 2 s as bots do, against DEFENCE
// defenders (Swarmers,Shields) standing 90 px in front of the nest:
//   nest:  the order is onto the nest
//   field: the order is onto the defenders, short of the ring
// Prints, per army and order, how often the nest falls (to unowned or taken) in
// 60 s, the median time, attackers left, and defenders left (the nest spawns
// while it is uncontested). Compare RULES=tactical with RULES='{"jobs":true}'.
// Usage: [RULES=...] [JOBS=...] npx vite-node scripts/probes/assault-probe.ts [trials=40] [budget s=93]
// Games run on WORKERS threads (default 8, threads.ts).
import { RULES_NAME } from '../env';
import { mapJobs } from './threads';
import { JOBS, Kind, TICK_HZ, UNIT_STATS } from '../../src/sim/constants';
import type { Command } from '../../src/sim/commands';
import { step } from '../../src/sim/step';
import { World, spawnUnit, type Nest } from '../../src/sim/world';

const trials = Number(process.argv[2] ?? 40);
const BUDGET = Number(process.argv[3] ?? 93);
const SHIELDS = Number(process.env.SHIELDS ?? 10), SPEARS = Number(process.env.SPEARS ?? 14);
const [DS, DT_] = (process.env.DEFENCE ?? '34,6').split(',').map(Number);
const NX = 640, NY = 280, R = 26;
const LIMIT = 60 * TICK_HZ;

function world(seed: number): { w: World; n: Nest } {
  const w = new World(seed, 900, 560);
  for (const f of [0, 1]) {
    w.factions[f].active = true;
    w.setTeam(f, f);
  }
  const n: Nest = {
    id: 0, x: NX, y: NY, r: R, type: 0, owner: 1, level: 1, control: 1, controller: 1, spawnAcc: 0,
    rallyX: NX - 90, rallyY: NY, feedProgress: 0, feedIncoming: 0, lastSpawn: 0, contested: false, capital: false,
    lockedUntil: 0, garrison: 0, visited: 0,
  };
  w.nests.push(n);
  // Far-off homes that never spawn, so neither side is eliminated.
  for (const [f, x] of [[0, 30], [1, 870]]) w.nests.push({ ...n, id: w.nests.length, x, y: 30, rallyX: x, rallyY: 30, owner: f, controller: f, spawnAcc: -1e9 });
  return { w, n };
}

function lcg(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}

/** `k` units of faction `f` of `kind` in a loose block centred on (x, y). */
function block(w: World, f: number, kind: number, k: number, x: number, y: number, rng: () => number): number[] {
  const cols = Math.ceil(Math.sqrt(k));
  return Array.from({ length: k }, (_, j) => {
    const px = x + ((j % cols) - cols / 2) * 9 + rng() * 2, py = y + (Math.floor(j / cols) - cols / 2) * 9 + rng() * 2;
    return spawnUnit(w, f, kind, px, py, px, py, 0);
  });
}

const swarmers = (secs: number) => Math.round(secs / UNIT_STATS[Kind.Dot].interval);
const MIX_SW = swarmers(BUDGET - SHIELDS * UNIT_STATS[Kind.Tank].interval - SPEARS * UNIT_STATS[Kind.Lancer].interval);
const armies = [
  ['mixed', [[Kind.Tank, SHIELDS], [Kind.Dot, MIX_SW], [Kind.Lancer, SPEARS]]],
  ['Swarmers', [[Kind.Dot, swarmers(BUDGET)]]],
] as const;
const orders = ['nest', 'field'] as const;

interface Res {
  fell: number;
  left: number;
  def: number;
  /** seconds a Shield stood on a Doorstop, a Spear fired on the march */
  door: number;
  march: number;
}

function play({ a, o, k }: { a: number; o: number; k: number }): Res {
  const rng = lcg(300 + k);
  const { w, n } = world(300 + k);
  block(w, 1, Kind.Dot, DS, NX - 90, NY, rng);
  block(w, 1, Kind.Tank, DT_, NX - 90, NY, rng);
  const ay = NY + (rng() - 0.5) * 120;
  const mine = armies[a][1].flatMap(([kind, c], j) => block(w, 0, kind, c, 220 - j * 30, ay, rng));
  const res: Res = { fell: -1, left: 0, def: 0, door: 0, march: 0 };
  while (w.tick < LIMIT && !w.over) {
    const out: Command[] = [];
    if (w.tick % (2 * TICK_HZ) === 1) {
      const units = mine.filter((s) => w.alive[s]).map((s) => w.uid[s]);
      if (units.length) out.push(orders[o] === 'nest' ? ({ t: 'move', p: 0, units, x: NX, y: NY, nest: 0 } as Command) : ({ t: 'move', p: 0, units, x: NX - 90, y: NY, nest: -1 } as Command));
    }
    step(w, out);
    w.fx = [];
    w.deaths = [];
    for (const s of mine) if (w.alive[s] && w.job[s]) w.kind[s] === Kind.Tank ? res.door++ : res.march++;
    if (res.fell < 0 && n.owner !== 1) res.fell = w.tick / TICK_HZ;
  }
  res.left = mine.filter((s) => w.alive[s]).length;
  for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === 1) res.def++;
  res.door /= TICK_HZ;
  res.march /= TICK_HZ;
  return res;
}

const list = armies.flatMap((_, a) => orders.flatMap((_, o) => Array.from({ length: trials }, (_, k) => ({ a, o, k }))));
const played = await mapJobs(import.meta.url, list, play);

const median = (xs: number[]) => (xs.length ? [...xs].sort((x, y) => x - y)[xs.length >> 1] : NaN);
console.log(`assault-probe: rules ${RULES_NAME}, JOBS ${JSON.stringify({ door: JOBS.door, march: JOBS.march })}, ${trials} trials, budget ${BUDGET} s: mixed ${SHIELDS} Shields + ${MIX_SW} Swarmers + ${SPEARS} Spears, or ${swarmers(BUDGET)} Swarmers; defence ${DS} Swarmers + ${DT_} Shields`);
armies.forEach(([name], a) =>
  orders.forEach((order, o) => {
    const rs = played.filter((_, i) => list[i].a === a && list[i].o === o);
    const fell = rs.filter((r) => r.fell >= 0);
    const avg = (f: (r: Res) => number) => (rs.reduce((s, r) => s + f(r), 0) / rs.length).toFixed(1);
    console.log(`${name.padEnd(9)} ${order.padEnd(6)} nest falls ${String(Math.round((100 * fell.length) / rs.length)).padStart(3)}%  median ${Number.isNaN(median(fell.map((r) => r.fell))) ? '—' : median(fell.map((r) => r.fell)).toFixed(1) + ' s'}  attackers left ${median(rs.map((r) => r.left))}  defenders left ${median(rs.map((r) => r.def))}  job-seconds: Doorstop ${avg((r) => r.door)}, march ${avg((r) => r.march)}`);
  }),
);
