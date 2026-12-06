import { NEUTRAL } from '../../src/sim/constants';
import { initEvents } from '../../src/sim/events';
import type { EventParams } from '../../src/sim/mapgen';
import { initHeart } from '../../src/sim/modes/heart';
import type { TerrainSpec } from '../../src/sim/terrain';
import { spawnUnit, type HeartRule, type World } from '../../src/sim/world';
import { arena as field, nest } from '../helpers';

// The heart's field, shared by heart.test.ts and the proxy's ward cases in proxy.test.ts.

// Events must be on for the heart; nothing else should fire during a test.
const QUIET: EventParams = { swarm: null, drop: { first: 1e6, every: 1e6 }, colossus: [], regrow: 0 };

/** Faction 0 (human) and 1 (bot) on a 1200 × 900 field, two neutral nests near the middle. */
export function arena(rule: HeartRule = 'heart', strength = 0, terrain?: TerrainSpec): World {
  const w = field(5, 1200, 900, terrain);
  w.factions[0].human = true;
  for (const [x, y, owner] of [[400, 450, NEUTRAL], [800, 450, NEUTRAL], [100, 100, 0], [1100, 800, 1]]) nest(w, owner, x, y);
  initEvents(w, { params: QUIET, swarmSpawns: [[600, 880]], dropSpots: [], colossusPaths: [] });
  initHeart(w, strength, rule);
  return w;
}

export function units(w: World, f: number, kind: number, n: number, x: number, y: number): number[] {
  const out: number[] = [];
  for (let k = 0; k < n; k++) out.push(spawnUnit(w, f, kind, x + (k % 4) * 7, y + Math.floor(k / 4) * 7, x, y, 30));
  return out;
}
