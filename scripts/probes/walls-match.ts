// One walls-probe game (#534): bots only, each seat's personality given,
// played to the end or `cap` minutes. Counts walls, breaks, retypes and
// sheltered time per seat. The rules come from the RULES env option.
import { CAVES, EVENTS, LAYOUT, TERRAIN } from '../env';
import type { Personality } from '../../src/sim/ai/bot';
import type { MapSize } from '../../src/sim/mapgen';
import { createWorld } from '../../src/sim/setup';
import { step } from '../../src/sim/step';
import { TICK_HZ } from '../../src/sim/constants';

export interface WallsGame {
  seed: number;
  size: MapSize;
  difficulty: number;
  pers: Personality[];
  /** minutes before a game counts as capped */
  cap: number;
}

export interface WallsResult {
  /** seconds played, and whether the cap ended it */
  secs: number;
  capped: boolean;
  /** winner's seat, -1 when capped */
  winner: number;
  /** per seat: walls drawn, segments of theirs broken by enemies, retypes, sheltered nest-seconds, nests lost */
  walls: number[];
  broken: number[];
  retypes: number[];
  shelter: number[];
  lost: number[];
}

export function playWalls(g: WallsGame): WallsResult {
  const n = g.pers.length;
  const w = createWorld({
    terrain: TERRAIN, caves: CAVES, layout: LAYOUT, events: EVENTS, seed: g.seed, size: g.size,
    players: g.pers.map((p, i) => ({ faction: i, team: i, human: false, bot: { difficulty: g.difficulty, personality: p } })),
  });
  const z = () => new Array<number>(n).fill(0);
  const walls = z(), broken = z(), retypes = z(), shelter = z(), lost = z();
  const end = g.cap * 60 * TICK_HZ;
  while (!w.over && w.tick < end) {
    step(w, []);
    for (const e of w.fx) {
      if (e.f < 0 || e.f >= n) continue;
      if (e.type === 'wall') walls[e.f]++;
      else if (e.type === 'wallBreak') broken[e.f]++;
      else if (e.type === 'attune') retypes[e.f]++;
      else if ((e.type === 'capture' || e.type === 'neutralize') && e.prev >= 0 && e.prev < n) lost[e.prev]++;
    }
    if (w.shelter && w.tick % TICK_HZ === 0) for (const nest of w.nests) if (w.shelter[nest.id] > 0 && nest.owner >= 0 && nest.owner < n) shelter[nest.owner]++;
    w.fx = [];
    w.deaths = [];
  }
  const winner = w.over ? g.pers.findIndex((_, f) => w.factions[f].team === w.winnerTeam) : -1;
  return { secs: w.tick / TICK_HZ, capped: !w.over, winner, walls, broken, retypes, shelter, lost };
}
