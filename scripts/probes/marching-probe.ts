// Marching speed (#526): where does the time go in Tactical, and what does quick march change? Runs each
// config in CONFIGS (a ruleset, plus FORMATION knobs) through one or both parts:
//   cross: a mixed army sent across an empty medium or giant field, to open ground ("own") or onto an
//          undefended enemy nest ("attack"). Seconds until 10%, 50%, 90% and all of the army are near
//          the order point, the spread (t90 - t10), and in an attack, seconds until the nest falls.
//   match: 4-bot Hard matches on medium, and the human proxy against 3 Hard bots on medium. Median
//          length, the first nest any player takes, the first enemy nest taken, and how units march:
//          the share of moving unit-ticks spent on a formation schedule, and their speed there as a
//          share of their own.
// Usage: npx vite-node scripts/probes/marching-probe.ts [cross|match|all] [games per config, default 24]
//   CONFIGS=rush,tactical,noform (default: every config below), SIZE=giant for the match part (default medium)
// Games run on WORKERS threads (default 8, threads.ts).
import { mapJobs } from './threads';
import { DT, FORMATION, Kind, NEUTRAL, TICK_HZ, UNIT_STATS } from '../../src/sim/constants';
import { groupArrive } from '../../src/sim/commands';
import { createWorld, type MatchSetup } from '../../src/sim/setup';
import { step } from '../../src/sim/step';
import { RULESETS, type Rules } from '../../src/sim/rules';
import { spawnUnit, type World } from '../../src/sim/world';
import { PERSONALITIES } from '../../src/sim/ai/bot';
import { Proxy } from '../../src/proxy/proxy';
import { arena, nest } from '../../tests/helpers';

interface Config {
  rules: Partial<Rules> & { base: 'rush' | 'tactical' };
  form?: Partial<typeof FORMATION>;
}
const CONFIG: Record<string, Config> = {
  rush: { rules: { base: 'rush' } },
  tactical: { rules: { base: 'tactical' } },
  // Tactical as it was before quick march (#526): the slowest member's pace, and units ahead wait
  slowMarch: { rules: { base: 'tactical', quickMarch: false } },
  // quick march's mean pace, but units ahead still wait (FORMATION.floor)
  meanOnly: { rules: { base: 'tactical' }, form: { quickFloor: 0.5 } },
  // quick march with units ahead slowing to 80% of the pace, so the rows sort out on the way
  floor08: { rules: { base: 'tactical' }, form: { quickFloor: 0.8 } },
  noform: { rules: { base: 'tactical', formation: false } },
  nopos: { rules: { base: 'tactical', positioning: false } },
  noelbow: { rules: { base: 'tactical', elbow: false } },
  // Tactical with Spear siege (#468), which it had until it was turned off
  siege: { rules: { base: 'tactical', siege: true } },
};
const FORM0 = { ...FORMATION };
const rulesFor = (c: Config): Rules => {
  const { base, ...set } = c.rules;
  return { ...RULESETS[base], ...set, startPick: false };
};
const apply = (c: Config) => Object.assign(FORMATION, FORM0, c.form ?? {});

const mode = process.argv[2] ?? 'all';
const games = Number(process.argv[3] ?? 24);
/** match map size: SIZE=medium (default) or giant */
const SIZE = (process.env.SIZE ?? 'medium') as 'medium' | 'giant';
const names = (process.env.CONFIGS ?? Object.keys(CONFIG).join(',')).split(',');

// ---- cross ----
const ARMIES: Record<string, [number, number][]> = {
  mix: [[Kind.Dot, 40], [Kind.Tank, 12], [Kind.Lancer, 12], [Kind.Swift, 8]],
  noShield: [[Kind.Dot, 48], [Kind.Lancer, 12], [Kind.Swift, 8]],
  big: [[Kind.Dot, 100], [Kind.Tank, 30], [Kind.Lancer, 30], [Kind.Swift, 16]],
};
const FIELDS = { medium: [1650, 1040], giant: [2970, 1870] } as const;
interface CrossJob { kind: 'cross'; cfg: string; army: string; field: keyof typeof FIELDS; attack: boolean; seed: number }
interface CrossRes { t10: number; t50: number; t90: number; t100: number; take: number }

function cross(j: CrossJob): CrossRes {
  const c = CONFIG[j.cfg];
  apply(c);
  const [W, H] = FIELDS[j.field];
  const w = arena(j.seed, W, H);
  w.rules = rulesFor(c);
  // far-off homes so nobody is knocked out; they never spawn
  nest(w, 0, 60, 60, { spawnAcc: -1e9 });
  nest(w, 1, W - 60, H - 60, { spawnAcc: -1e9 });
  const tx = W - 160, ty = H / 2;
  const target = j.attack ? nest(w, 1, tx, ty, { spawnAcc: -1e9 }) : null;
  let s = j.seed * 9301 + 49297;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const slots: number[] = [];
  const n = ARMIES[j.army].reduce((a, [, k]) => a + k, 0);
  const spread = groupArrive(n) * 1.3;
  for (const [kind, k] of ARMIES[j.army]) {
    for (let q = 0; q < k; q++) {
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * spread;
      const x = 160 + Math.cos(a) * r, y = H / 2 + Math.sin(a) * r;
      slots.push(spawnUnit(w, 0, kind, x, y, x, y, 6));
    }
  }
  const units = slots.map((i) => w.uid[i]);
  step(w, [{ t: 'move', p: 0, units, x: tx, y: ty, nest: target ? target.id : -1 }]);
  const near = groupArrive(n) * 1.2 + (target ? target.r : 0) + 40;
  const at: number[] = [];
  const done = new Uint8Array(slots.length);
  let take = -1;
  for (let t = 0; t < 240 * TICK_HZ; t++) {
    step(w, []);
    w.fx = [];
    w.deaths = [];
    slots.forEach((i, k) => {
      if (!done[k] && (w.x[i] - tx) ** 2 + (w.y[i] - ty) ** 2 < near * near) (done[k] = 1), at.push(w.tick / TICK_HZ);
    });
    if (target && take < 0 && target.owner !== 1) take = w.tick / TICK_HZ;
    if (at.length === slots.length && (!target || take >= 0)) break;
  }
  const q = (f: number) => at[Math.min(at.length - 1, Math.ceil(f * slots.length) - 1)] ?? NaN;
  return { t10: q(0.1), t50: q(0.5), t90: q(0.9), t100: at.length === slots.length ? at[at.length - 1] : NaN, take };
}

// ---- match ----
interface MatchJob { kind: 'match'; cfg: string; proxy: boolean; size: 'medium' | 'giant'; g: number }
interface MatchRes { min: number; firstNest: number; firstEnemy: number; marchShare: number; marchSpeed: number; paceShare: number; waitShare: number }
const CAP = 20 * 60 * TICK_HZ;

function match(j: MatchJob): MatchRes {
  const c = CONFIG[j.cfg];
  apply(c);
  const seat = j.g % 4;
  const setup: MatchSetup = {
    seed: 7000 + j.g,
    size: j.size,
    rules: rulesFor(c),
    players: [0, 1, 2, 3].map((i) =>
      j.proxy && i === seat ? { faction: i, team: i, human: true } : { faction: i, team: i, human: false, bot: { difficulty: 2, personality: PERSONALITIES[(i + j.g) % 4] } },
    ),
  };
  const w: World = createWorld(setup);
  const proxy = j.proxy ? new Proxy(seat, {}) : null;
  const owners = w.nests.map((n) => n.owner);
  // the last player to hold each nest: a nest knocked unowned, then taken by another, was taken from an enemy
  const held = w.nests.map((n) => n.owner);
  let firstNest = -1, firstEnemy = -1, moving = 0, marching = 0, speedSum = 0, paceSum = 0, waiting = 0;
  while (!w.over && w.tick < CAP) {
    step(w, proxy ? proxy.think(w) : []);
    w.fx = [];
    w.deaths = [];
    for (const n of w.nests) {
      const was = owners[n.id];
      // owner -1: unowned; NEUTRAL: a wild garrison
      const player = (o: number) => o >= 0 && o !== NEUTRAL;
      if (n.owner !== was && player(n.owner)) {
        if (firstNest < 0) firstNest = w.tick / TICK_HZ;
        const last = held[n.id];
        if (firstEnemy < 0 && player(last) && last !== n.owner) firstEnemy = w.tick / TICK_HZ;
      }
      owners[n.id] = n.owner;
      if (player(n.owner)) held[n.id] = n.owner;
    }
    if (w.tick % 15 === 0) {
      for (let i = 0; i < w.n; i++) {
        if (!w.alive[i] || w.owner[i] === NEUTRAL) continue;
        const v = Math.hypot(w.vx[i], w.vy[i]);
        if (v < 1) continue;
        moving++;
        if (w.march[i] > 0) {
          marching++;
          const own = UNIT_STATS[w.kind[i]].speed * w.factions[w.owner[i]].mods.kind[w.kind[i]].speed;
          speedSum += v / own;
          // the schedule's pace against the unit's own speed: what marching with slower kinds costs it
          paceSum += Math.min(1, w.march[i] / own);
          // ahead of the schedule (as in marchSpeed): slowed to wait for the rest
          const left = w.march[i] * Math.max(0, w.marchEnd[i] - w.tick) * DT;
          if (Math.hypot(w.ox[i] - w.x[i], w.oy[i] - w.y[i]) - w.arrive[i] - left < -5) waiting++;
        }
      }
    }
  }
  return { min: w.tick / TICK_HZ / 60, firstNest, firstEnemy, marchShare: marching / Math.max(1, moving), marchSpeed: speedSum / Math.max(1, marching), paceShare: paceSum / Math.max(1, marching), waitShare: waiting / Math.max(1, marching) };
}

type Job = CrossJob | MatchJob;
const jobs: Job[] = [];
for (const cfg of names) {
  if (!CONFIG[cfg]) throw new Error(`no config ${cfg}: ${Object.keys(CONFIG).join(', ')}`);
  if (mode === 'cross' || mode === 'all')
    for (const army of Object.keys(ARMIES))
      for (const field of ['medium', 'giant'] as const) for (const attack of [false, true]) for (let seed = 1; seed <= 3; seed++) jobs.push({ kind: 'cross', cfg, army, field, attack, seed });
  if (mode === 'match' || mode === 'all') for (const proxy of [false, true]) for (let g = 0; g < games; g++) jobs.push({ kind: 'match', cfg, proxy, size: SIZE, g });
}
const out = await mapJobs(import.meta.url, jobs, (j: Job): CrossRes | MatchRes => (j.kind === 'cross' ? cross(j) : match(j)));

const median = (xs: number[]) => {
  const v = xs.filter((x) => x >= 0 && Number.isFinite(x)).sort((a, b) => a - b);
  return v.length ? v[Math.floor((v.length - 1) / 2)] : NaN;
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const f1 = (x: number) => (Number.isFinite(x) ? x.toFixed(1) : '–');
const res = jobs.map((j, k) => ({ j, r: out[k] }));
if (mode === 'cross' || mode === 'all') {
  console.log('\n## cross (seconds; mean of 3 seeds): t10 / t50 / t90 / all | spread t90-t10 | nest falls');
  for (const army of Object.keys(ARMIES))
    for (const field of ['medium', 'giant'] as const)
      for (const attack of [false, true]) {
        console.log(`\n${army} on ${field}, ${attack ? 'attack an enemy nest' : 'to open ground'}`);
        for (const cfg of names) {
          const rs = res.filter(({ j }) => j.kind === 'cross' && j.cfg === cfg && j.army === army && j.field === field && j.attack === attack).map(({ r }) => r as CrossRes);
          const m = (k: keyof CrossRes) => mean(rs.map((r) => r[k]));
          console.log(`  ${cfg.padEnd(11)} ${f1(m('t10'))} / ${f1(m('t50'))} / ${f1(m('t90'))} / ${f1(m('t100'))} | ${f1(m('t90') - m('t10'))}${attack ? ` | ${f1(m('take'))}` : ''}`);
        }
      }
}
if (mode === 'match' || mode === 'all') {
  for (const proxy of [false, true]) {
    console.log(`\n## match, ${SIZE}, ${proxy ? 'proxy vs 3 Hard bots' : '4 Hard bots'}, ${games} games: median length (min) | first nest taken (s) | first enemy nest (s) | march share | march speed | pace / own speed | ahead of schedule`);
    for (const cfg of names) {
      const rs = res.filter(({ j }) => j.kind === 'match' && j.cfg === cfg && j.proxy === proxy).map(({ r }) => r as MatchRes);
      console.log(`  ${cfg.padEnd(11)} ${median(rs.map((r) => r.min)).toFixed(2)} | ${f1(median(rs.map((r) => r.firstNest)))} | ${f1(median(rs.map((r) => r.firstEnemy)))} | ${(100 * mean(rs.map((r) => r.marchShare))).toFixed(0)}% | ${(100 * mean(rs.map((r) => r.marchSpeed))).toFixed(0)}% | ${(100 * mean(rs.map((r) => r.paceShare))).toFixed(0)}% | ${(100 * mean(rs.map((r) => r.waitShare))).toFixed(0)}%`);
    }
  }
}
