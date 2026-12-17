// One personality-probe game (#461: split out so games run on worker threads):
// bots only, each seat's personality given, played to the end or 15 minutes.
import { CAVES, EVENTS, LAYOUT, TERRAIN } from '../env';
import type { Personality } from '../../src/sim/ai/bot';
import type { MapSize } from '../../src/sim/mapgen';
import { createWorld } from '../../src/sim/setup';
import { step } from '../../src/sim/step';
import { TICK_HZ } from '../../src/sim/constants';

export interface PersGame {
  seed: number;
  size: MapSize;
  difficulty: number;
  /** personality by seat */
  pers: Personality[];
}

export interface SeatResult {
  /** 0 = winner; then survivors by nests, then the eliminated by how long they lasted */
  place: number;
  spawned: number;
  kills: number;
  captured: number;
  /** attunes (#461), and the share of the match with a doctrine held */
  attuned: number;
  doctrine: number;
}

export function playPers(g: PersGame): SeatResult[] {
  const players = g.pers.length;
  const w = createWorld({
    terrain: TERRAIN, caves: CAVES, layout: LAYOUT, events: EVENTS, seed: g.seed, size: g.size,
    players: g.pers.map((p, i) => ({ faction: i, team: i, human: false, bot: { difficulty: g.difficulty, personality: p } })),
  });
  const attuned = new Array(players).fill(0), doctrine = new Array(players).fill(0);
  while (!w.over && w.tick < 15 * 60 * TICK_HZ) {
    step(w, []);
    for (const e of w.fx) if (e.type === 'attune' && e.f < players) attuned[e.f]++;
    for (let f = 0; f < players; f++) if ((w.factions[f].doctrine ?? -1) >= 0) doctrine[f]++;
    w.fx = [];
    w.deaths = [];
  }
  const nests = (f: number) => w.nests.filter((n) => n.owner === f).length;
  const order = g.pers.map((_, f) => f).sort((a, b) => {
    const fa = w.factions[a], fb = w.factions[b];
    const sa = fa.team === w.winnerTeam ? 1e9 : fa.eliminated ? fa.eliminatedTick : 1e8 + nests(a);
    const sb = fb.team === w.winnerTeam ? 1e9 : fb.eliminated ? fb.eliminatedTick : 1e8 + nests(b);
    return sb - sa;
  });
  return g.pers.map((_, f) => ({
    place: order.indexOf(f),
    spawned: w.factions[f].stats.spawned,
    kills: w.factions[f].stats.kills,
    captured: w.factions[f].stats.captured,
    attuned: attuned[f],
    doctrine: doctrine[f] / Math.max(1, w.tick),
  }));
}
