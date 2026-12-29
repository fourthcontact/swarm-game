// The `varied` rule (#456): a generated map's rocks become crags, split rocks and ridges, and its rifts
// burns with ragged edges, in the same places. A chunk of its own: importing it registers it (playtest.ts).
import { registerVaried } from '../playtest';
import type { MatchSetup } from '../setup';
import { teamSectors, type MapSpec } from '.';
import { variedRifts } from './rifts';
import { variedRocks } from './rocks';

/** Copies of each rock on a setup's map: one a player, or one a team where a layout puts teams together (#409). */
function copies(setup: MatchSetup, map: MapSpec): number {
  const teams = map.layout === 'sides' || map.layout === 'strip' ? teamSectors(setup.players.map((p) => p.team), setup.players.length) : null;
  return teams ? teams.length : Math.max(2, setup.players.length);
}

export function varied(map: MapSpec, setup: MatchSetup): MapSpec {
  const P = copies(setup, map);
  return variedRifts(variedRocks(map, setup.seed, P), setup.seed, P);
}

registerVaried(varied);
