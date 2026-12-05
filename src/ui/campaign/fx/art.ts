/** Per-node caches for the run map's art (#317): rival colours, icon sprites, battle maps and finale marks. */

import { nodeSetup } from '../../../campaign/battle';
import type { RunNode, RunState } from '../../../campaign/run';
import type { MapSpec } from '../../../sim/mapgen';
import { Lru } from '../../../common/lru';
import type { BattleMarks } from './battleMap';

/**
 * How many runs' worth of nodes the caches below keep (#317). A run has about
 * 30 nodes; without a bound they'd keep every run opened this session.
 */
const KEEP = 96;

interface NodeArt {
  rivals: number[];
}
/** Per battle seed: rival colours. */
const ART = new Lru<number, NodeArt>(KEEP);

export function artFor(run: RunState, n: RunNode): NodeArt {
  let a = ART.get(n.seed);
  if (!a) {
    const s = nodeSetup(run, n.id);
    a = { rivals: s.players.slice(1).map((p) => p.faction) };
    ART.set(n.seed, a);
  }
  return a;
}

/** Two styles at a size or two each, for a run's nodes. */
export const sprites = new Lru<string, HTMLCanvasElement>(KEEP * 4);

/** One finale per run, at a few Bloom strengths. */
export const HEARTS = new Lru<string, BattleMarks>(16);

/** The largest of these caches: a full MapSpec per node. */
export const CARD_MAPS = new Lru<string, MapSpec>(KEEP);
