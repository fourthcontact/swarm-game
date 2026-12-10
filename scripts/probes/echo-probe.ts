// Echoes (#443): how much a knocked-out player's drop vote swings a team match.
// Team 0's first seat (faction 0) is knocked out at minute 6 and, with Echoes
// on, votes every Omen by a policy. The pass bars from the design review:
// - "out, off" and "out, no vote" differ only by noise (the rule alone adds nothing);
// - the most one-sided policy moves team 0's win rate by at most 3 points;
// - going out never beats staying in: every "out" arm wins less than "idle"
//   (the seat alive, its dots and nests kept, but nobody playing it).
// Usage: EVENTS=normal npx vite-node scripts/probes/echo-probe.ts [perTeam] [size] [games] [difficulty]
import type { MapSize } from '../../src/sim/mapgen';
import { CAVES, EVENTS, LAYOUT, TERRAIN } from '../env';
import { PERSONALITIES } from '../../src/sim/ai/bot';
import { NEUTRAL, TICK_HZ } from '../../src/sim/constants';
import { ECHO, echoOf } from '../../src/sim/echoes';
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

type Arm = 'alive' | 'idle' | 'out, off' | 'out, no vote' | 'out, votes own team' | 'out, votes leader' | 'out, votes random';
const ARMS: Arm[] = ['alive', 'idle', 'out, off', 'out, no vote', 'out, votes own team', 'out, votes leader', 'out, votes random'];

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

/** The offered spot nearest (x, y). */
function nearest(w: World, spots: number[], at: [number, number] | null): number {
  if (!at) return spots[0];
  const ds = w.events!.spec.dropSpots;
  let best = spots[0], bd = Infinity;
  for (const j of spots) {
    const d = (ds[j][0] - at[0]) ** 2 + (ds[j][1] - at[1]) ** 2;
    if (d < bd) (bd = d), (best = j);
  }
  return best;
}

function play(g: number, arm: Arm): { win: boolean; drawn: boolean; minutes: number; drops: number; omens: number } {
  const players = Array.from({ length: perTeam * 2 }, (_, i) => ({
    faction: i,
    team: i < perTeam ? 0 : 1,
    human: false,
    bot: { difficulty, personality: PERSONALITIES[(i + g) % 4] },
  }));
  const echoes = arm.startsWith('out,') && arm !== 'out, off';
  const w = createWorld({ terrain: TERRAIN, caves: CAVES, layout: LAYOUT, events, seed: 9100 + g, size, players, ...(echoes ? { echoes: true } : {}) });
  const pick = new Rng(0xec0 + g);
  let drops = 0, voted = -1, omens = 0, counted = -1;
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
    const om = w.echoes?.omen;
    if (om && om.spots.length && om.at !== counted) (counted = om.at), omens++;
    if (om && om.spots.length && voted !== om.at && echoOf(w, 0) && arm !== 'out, no vote') {
      voted = om.at;
      const j =
        arm === 'out, votes own team' ? nearest(w, om.spots, teamHome(w, 0))
        : arm === 'out, votes leader' ? nearest(w, om.spots, teamHome(w, leaderTeam(w)))
        : om.spots[pick.int(om.spots.length)];
      const [x, y] = w.events!.spec.dropSpots[j];
      cmds.push({ t: 'echo', p: 0, x, y });
    }
    step(w, cmds);
    for (const e of w.fx) if (e.type === 'dropTaken' && e.f >= 0 && e.f < NEUTRAL && w.factions[e.f].team === 0) drops++;
    w.fx = [];
  }
  return { win: w.winnerTeam === 0, drawn: !w.over || w.winnerTeam < 0, minutes: w.tick / TICK_HZ / 60, drops, omens };
}

console.log(`${perTeam}v${perTeam} ${size}, events ${events}, terrain ${TERRAIN}, difficulty ${difficulty}, ${games} games per arm; faction 0 (team 0) out at minute ${OUT_AT / TICK_HZ / 60}; Omens from minute ${ECHO.from / TICK_HZ / 60}`);
const base: Record<string, number> = {};
for (const arm of ARMS) {
  let wins = 0, drawn = 0, minutes = 0, drops = 0, omens = 0;
  for (let g = 0; g < games; g++) {
    const r = play(g, arm);
    wins += +r.win;
    drawn += +r.drawn;
    minutes += r.minutes;
    drops += r.drops;
    omens += r.omens;
  }
  const rate = (100 * wins) / games;
  base[arm] = rate;
  const vs = arm.startsWith('out,') && arm !== 'out, off' ? `  (${rate - base['out, off'] >= 0 ? '+' : ''}${(rate - base['out, off']).toFixed(1)} vs out, off)` : '';
  console.log(`${arm.padEnd(22)} team 0 wins ${rate.toFixed(1).padStart(5)}%${vs}  undecided ${drawn}  avg ${(minutes / games).toFixed(1)} min  team 0 drops ${(drops / games).toFixed(2)}/game  Omens ${(omens / games).toFixed(2)}/game`);
}
