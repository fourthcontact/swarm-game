// Spear siege (#468), headless: how fast units break an enemy nest, and
// whether a Shield screen with Spears behind it takes a defended nest better
// than the same army moving onto it together.
// Usage: [SPEAR_SIEGE='{"drain":0.01}'] npx vite-node scripts/probes/nest-drain-probe.ts [trials]
// 1. Empty nest: seconds for 10 of a kind to knock a nest to unowned, by level
//    (and a capital). Spears either stand on it or stand off at its ring.
// 2. Defended nest: SCREEN Shields and SPEARS Spears (default 8 and 14)
//    against DEFENCE defenders on a level-LEVEL nest (default 28 Swarmers and 8
//    Shields, level 2: where the plain fight is close), sent together or as a screen with the Spears standing
//    off. Prints how often the nest is taken in 60 s, the median time, and
//    the attackers left.
// Games run on WORKERS threads (default 8, threads.ts).
import { mapJobs } from './threads';
import '../env';
import { Kind, SPEAR_SIEGE, TICK_HZ } from '../../src/sim/constants';
import type { Command } from '../../src/sim/commands';
import { step } from '../../src/sim/step';
import { World, spawnUnit, type Nest } from '../../src/sim/world';

const trials = Number(process.argv[2] ?? 20);
const NX = 600, NY = 280, R = 26;
const LIMIT = 60 * TICK_HZ;

function world(seed: number, o: Partial<Nest> = {}): { w: World; n: Nest } {
  const w = new World(seed, 900, 560);
  for (const f of [0, 1]) {
    w.factions[f].active = true;
    w.setTeam(f, f);
  }
  const n: Nest = {
    id: 0, x: NX, y: NY, r: R, type: 0, owner: 1, level: 1, control: 1, controller: 1, spawnAcc: -1e9,
    rallyX: NX, rallyY: NY, feedProgress: 0, feedIncoming: 0, lastSpawn: 0, contested: false, capital: false,
    lockedUntil: 0, garrison: 0, visited: 0, ...o,
  };
  w.nests.push(n);
  // Far-off homes that never spawn, so neither side is eliminated while it holds no other nest.
  for (const [f, x] of [[0, 30], [1, 870]]) w.nests.push({ ...n, id: w.nests.length, x, y: 30, rallyX: x, rallyY: 30, owner: f, controller: f, level: 1, capital: false });
  return { w, n };
}

/** `k` units of faction `f` of `kind` in a loose block centred on (x, y). */
function block(w: World, f: number, kind: number, k: number, x: number, y: number, rng: () => number): number[] {
  const cols = Math.ceil(Math.sqrt(k));
  return Array.from({ length: k }, (_, j) => {
    const px = x + ((j % cols) - cols / 2) * 9 + rng() * 2, py = y + (Math.floor(j / cols) - cols / 2) * 9 + rng() * 2;
    return spawnUnit(w, f, kind, px, py, px, py, 0);
  });
}

/** A small deterministic rng for jitter, so trials differ but repeat. */
function lcg(seed: number): () => number {
  let s = seed * 2654435761 >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

const uids = (w: World, slots: number[]) => slots.filter((s) => w.alive[s]).map((s) => w.uid[s]);
/** the stand-off point: on the line from (x, y) to the nest, `gap` past its ring */
const standoff = (x: number, y: number, gap: number): [number, number] => {
  const d = Math.hypot(NX - x, NY - y);
  return [NX - ((NX - x) / d) * (R + gap), NY - ((NY - y) / d) * (R + gap)];
};

const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[xs.length >> 1] : NaN);

const SCREEN = Number(process.env.SCREEN ?? 8), SPEARS = Number(process.env.SPEARS ?? 14);
const [DS, DT_] = (process.env.DEFENCE ?? '28,8').split(',').map(Number);
const LEVEL = Number(process.env.LEVEL ?? 2);
const cases: [string, Partial<Nest>][] = [['level 1', {}], ['level 2', { level: 2 }], ['level 3', { level: 3 }], ['capital', { capital: true }]];
const kinds: [string, number, boolean][] = [['Swarmers on it', Kind.Dot, false], ['Raiders on it', Kind.Swift, false], ['Spears on it', Kind.Lancer, false], ['Spears standing off', Kind.Lancer, true]];
const plans = ['together', 'screen'] as const;

/** Section 1, one cell: ticks for 10 units to knock the nest to unowned (-1: not in 60 s). */
function drain({ kind: ki, c }: { kind: number; c: number }): number {
  const [, kind, off] = kinds[ki];
  const { w, n } = world(1, cases[c][1]);
  const units = block(w, 0, kind, 10, 300, NY, lcg(1));
  const [x, y] = off ? standoff(300, NY, 36) : [NX, NY];
  while (w.tick < LIMIT && !w.over) {
    step(w, w.tick === 1 ? [{ t: 'move', p: 0, units: uids(w, units), x, y, nest: off ? -1 : 0 } as Command] : []);
    w.fx = [];
    w.deaths = [];
    if (n.owner !== 1) return w.tick;
  }
  return -1;
}

/** Section 2, one trial: ticks to take the defended nest (-1: not in 60 s) and the attackers left. */
function defended({ plan, k }: { plan: number; k: number }) {
  const rng = lcg(100 + k);
  const { w, n } = world(100 + k, { level: LEVEL });
  block(w, 1, Kind.Dot, DS, NX, NY, rng);
  block(w, 1, Kind.Tank, DT_, NX, NY, rng);
  const ay = NY + (rng() - 0.5) * 120;
  const shields = block(w, 0, Kind.Tank, SCREEN, 220, ay, rng);
  const spears = block(w, 0, Kind.Lancer, SPEARS, 180, ay, rng);
  const [sx, sy] = standoff(200, ay, 40);
  let t = -1;
  while (w.tick < LIMIT && !w.over) {
    // Orders re-sent every 2 s, as bots and the proxy do.
    const out: Command[] = [];
    if (w.tick % (2 * TICK_HZ) === 1) {
      if (plans[plan] === 'together') out.push({ t: 'move', p: 0, units: uids(w, [...shields, ...spears]), x: NX, y: NY, nest: 0 } as Command);
      else {
        out.push({ t: 'move', p: 0, units: uids(w, shields), x: NX, y: NY, nest: 0 } as Command);
        // Once the nest is down, the Spears join the screen on it to take it.
        if (n.owner === 1) out.push({ t: 'move', p: 0, units: uids(w, spears), x: sx, y: sy, nest: -1 } as Command);
        else out.push({ t: 'move', p: 0, units: uids(w, spears), x: NX, y: NY, nest: 0 } as Command);
      }
    }
    step(w, out.filter((c) => c.t !== 'move' || (c as { units: number[] }).units.length));
    w.fx = [];
    w.deaths = [];
    if (n.owner === 0) {
      t = w.tick;
      break;
    }
  }
  return { t, left: [...shields, ...spears].filter((s) => w.alive[s]).length };
}

type Job = { s: 1; kind: number; c: number } | { s: 2; plan: number; k: number };
const jobs: Job[] = [
  ...kinds.flatMap((_, kind) => cases.map((_, c): Job => ({ s: 1, kind, c }))),
  ...plans.flatMap((_, plan) => Array.from({ length: trials }, (_, k): Job => ({ s: 2, plan, k }))),
];
const played = await mapJobs(import.meta.url, jobs, (j) => (j.s === 1 ? drain(j) : defended(j)));

// 1. Empty nest.
console.log(`nest-drain-probe: SPEAR_SIEGE ${JSON.stringify(SPEAR_SIEGE)}, ${trials} trials\n`);
console.log('1. Empty nest: seconds for 10 units to knock it to unowned (— : not in 60 s)');
console.log(''.padEnd(22) + cases.map(([c]) => c.padStart(10)).join(''));
kinds.forEach(([name], ki) => {
  let row = name.padEnd(22);
  cases.forEach((_, c) => {
    const t = played[ki * cases.length + c] as number;
    row += (t < 0 ? '—' : (t / TICK_HZ).toFixed(1)).padStart(10);
  });
  console.log(row);
});

// 2. Defended nest.
console.log(`\n2. Defended level-${LEVEL} nest: ${SCREEN} Shields + ${SPEARS} Spears vs ${DS} Swarmers + ${DT_} Shields on it, ${trials} trials`);
plans.forEach((plan, pi) => {
  let taken = 0;
  const times: number[] = [], left: number[] = [];
  for (const r of played.slice(kinds.length * cases.length + pi * trials, kinds.length * cases.length + (pi + 1) * trials) as ReturnType<typeof defended>[]) {
    if (r.t >= 0) taken++, times.push(r.t / TICK_HZ);
    left.push(r.left);
  }
  console.log(`${plan.padEnd(10)} taken ${String(Math.round((100 * taken) / trials)).padStart(3)}%  median ${Number.isNaN(median(times)) ? '—' : median(times).toFixed(1) + ' s'}  attackers left ${median(left)}/${SCREEN + SPEARS}`);
});
