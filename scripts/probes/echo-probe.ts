// Echoes (#443): how much a knocked-out player's Echo swings a team match.
// Team 0's first seat (faction 0) is knocked out at minute 6 and, with Echoes
// on, steers its wisp by a policy: park on a drop spot (Attune), or chase
// fights to glean deaths and bring drops sooner. The pass bars from the
// design reviews:
// - "out, off" and "out, idle wisp" differ only by noise (the rule alone adds nothing);
// - the most one-sided policy moves team 0's win rate by at most 3 points;
// - going out never beats staying in: every "out" arm wins less than "idle"
//   (the seat alive, its dots and nests kept, but nobody playing it).
// Usage: EVENTS=normal npx vite-node scripts/probes/echo-probe.ts [perTeam] [size] [games] [difficulty]
// Games run on WORKERS threads (default 8, threads.ts).
import { mapJobs } from './threads';
import type { MapSize } from '../../src/sim/mapgen';
import { CAVES, EVENTS, LAYOUT, TERRAIN } from '../env';
import { PERSONALITIES } from '../../src/sim/ai/bot';
import { NEUTRAL, TICK_HZ } from '../../src/sim/constants';
import { barredSpot, ECHO, echoOf } from '../../src/sim/echoes';
import type { Command } from '../../src/sim/commands';
import { Rng } from '../../src/sim/rng';
import { createWorld } from '../../src/sim/setup';
import { step } from '../../src/sim/step';
import { removeUnit, type World } from '../../src/sim/world';

const perTeam = Number(process.argv[2] ?? 3);
const size = (process.argv[3] ?? 'large') as MapSize;
const games = Number(process.argv[4] ?? 40);
const difficulty = Number(process.argv[5] ?? 2);
const OUT_AT = 6 * 60 * TICK_HZ;
const CAP = 25 * 60 * TICK_HZ;
const events = EVENTS === 'off' ? 'normal' : EVENTS;

type Arm = 'alive' | 'idle' | 'out, off' | 'out, idle wisp' | 'out, votes own team' | 'out, votes leader' | 'out, votes random' | 'out, chases fights';
const ARMS: Arm[] = ['alive', 'idle', 'out, off', 'out, idle wisp', 'out, votes own team', 'out, votes leader', 'out, votes random', 'out, chases fights'];
/** a policy looks again this often, ticks */
const RETHINK = 5 * TICK_HZ;

/** Centroid of the nests team t holds, or null. */
function teamHome(w: World, t: number): [number, number] | null {
  let x = 0, y = 0, n = 0;
  for (const nest of w.nests) {
    if (nest.owner < 0 || nest.owner >= NEUTRAL || w.factions[nest.owner].team !== t) continue;
    x += nest.x;
    y += nest.y;
    n++;
  }
  return n ? [x / n, y / n] : null;
}

/** The team with the biggest army. */
function leaderTeam(w: World): number {
  const by = new Map<number, number>();
  for (let f = 0; f < NEUTRAL; f++) if (w.factions[f].active) by.set(w.factions[f].team, (by.get(w.factions[f].team) ?? 0) + w.unitCount[f]);
  let best = -1, n = -1;
  for (const [t, c] of by) if (c > n) (best = t), (n = c);
  return best;
}

/** The drop spot the next drop may use nearest (x, y). */
function nearest(w: World, at: [number, number] | null): number {
  const ds = w.events!.spec.dropSpots, bar = barredSpot(w);
  let best = bar === 0 ? 1 : 0, bd = Infinity;
  if (!at) return best;
  ds.forEach(([x, y], j) => {
    const d = (x - at[0]) ** 2 + (y - at[1]) ** 2;
    if (j !== bar && d < bd) (bd = d), (best = j);
  });
  return best;
}

function play(g: number, arm: Arm): { win: boolean; drawn: boolean; minutes: number; drops: number; allDrops: number; steered: number; haste: number } {
  const players = Array.from({ length: perTeam * 2 }, (_, i) => ({
    faction: i,
    team: i < perTeam ? 0 : 1,
    human: false,
    bot: { difficulty, personality: PERSONALITIES[(i + g) % 4] },
  }));
  const echoes = arm.startsWith('out,') && arm !== 'out, off';
  const w = createWorld({ terrain: TERRAIN, caves: CAVES, layout: LAYOUT, events, seed: 9100 + g, size, players, ...(echoes ? { echoes: true } : {}) });
  const pick = new Rng(0xec0 + g);
  let drops = 0, allDrops = 0, steered = 0, haste = 0, random = -1;
  /** recent deaths, x and y, for "chases fights" */
  let deaths: number[] = [];
  while (!w.over && w.tick < CAP) {
    const cmds: Command[] = [];
    if (w.tick === OUT_AT && arm !== 'alive') {
      // the seat stops playing; "out" arms also lose everything, as a knockout would.
      // A probe-only stand-in for a human: the seat counts as human, so it gets an Echo.
      w.bots = w.bots.filter((b) => b.faction !== 0);
      if (arm !== 'idle') {
        for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === 0) removeUnit(w, i);
        for (const n of w.nests) if (n.owner === 0) n.owner = -1;
        w.factions[0].human = true;
      }
    }
    const e = echoOf(w, 0);
    if (e && w.tick % RETHINK === 0 && arm !== 'out, idle wisp') {
      const ds = w.events!.spec.dropSpots;
      let to: [number, number] | null = null;
      if (arm === 'out, votes own team') to = ds[nearest(w, teamHome(w, 0))];
      else if (arm === 'out, votes leader') to = ds[nearest(w, teamHome(w, leaderTeam(w)))];
      else if (arm === 'out, votes random') {
        // a fresh random spot after each drop
        if (random < 0 || random === barredSpot(w)) random = pick.int(ds.length);
        if (random !== barredSpot(w)) to = ds[random];
      } else if (deaths.length) {
        let x = 0, y = 0;
        for (let k = 0; k < deaths.length; k += 2) (x += deaths[k]), (y += deaths[k + 1]);
        to = [(2 * x) / deaths.length, (2 * y) / deaths.length];
      }
      deaths = [];
      if (to && (to[0] !== e.tx || to[1] !== e.ty || !e.steered)) cmds.push({ t: 'echo', p: 0, x: to[0], y: to[1] });
    }
    const spent = w.echoes?.spent ?? 0;
    step(w, cmds);
    if (w.echoes && w.echoes.spent > spent) haste += w.echoes.spent - spent;
    for (let k = 0; k < w.deaths.length; k += 4) deaths.push(w.deaths[k], w.deaths[k + 1]);
    w.deaths = [];
    let attuned = false;
    for (const f of w.fx) {
      if (f.type === 'dropTaken' && f.f >= 0 && f.f < NEUTRAL && w.factions[f.f].team === 0) drops++;
      if (f.type === 'dropIncoming') allDrops++;
      if (f.type === 'attuned') attuned = true;
    }
    if (attuned) steered++;
    w.fx = [];
  }
  return { win: w.winnerTeam === 0, drawn: !w.over || w.winnerTeam < 0, minutes: w.tick / TICK_HZ / 60, drops, allDrops, steered, haste: haste / TICK_HZ };
}

console.log(`${perTeam}v${perTeam} ${size}, events ${events}, terrain ${TERRAIN}, difficulty ${difficulty}, ${games} games per arm; faction 0 (team 0) out at minute ${OUT_AT / TICK_HZ / 60}; drops swayed from minute ${ECHO.from / TICK_HZ / 60}`);
const base: Record<string, number> = {};
const jobs = ARMS.flatMap((arm) => Array.from({ length: games }, (_, g) => ({ g, arm })));
const played = await mapJobs(import.meta.url, jobs, (j: { g: number; arm: Arm }) => play(j.g, j.arm));
ARMS.forEach((arm, ai) => {
  let wins = 0, drawn = 0, minutes = 0, drops = 0, allDrops = 0, steered = 0, haste = 0;
  for (const r of played.slice(ai * games, (ai + 1) * games)) {
    wins += +r.win;
    drawn += +r.drawn;
    minutes += r.minutes;
    drops += r.drops;
    allDrops += r.allDrops;
    steered += r.steered;
    haste += r.haste;
  }
  const rate = (100 * wins) / games;
  base[arm] = rate;
  const vs = arm.startsWith('out,') && arm !== 'out, off' ? `  (${rate - base['out, off'] >= 0 ? '+' : ''}${(rate - base['out, off']).toFixed(1)} vs out, off)` : '';
  const per = (n: number) => (n / games).toFixed(2);
  console.log(`${arm.padEnd(22)} team 0 wins ${rate.toFixed(1).padStart(5)}%${vs}  undecided ${drawn}  avg ${(minutes / games).toFixed(1)} min  drops ${per(allDrops)}/game, team 0 took ${per(drops)}, Echo-steered ${per(steered)}  haste ${(haste / games).toFixed(1)} s/game`);
});
