/**
 * A procedural campaign run (#18; #62, #63): an organic map of territory
 * nodes, a Bloom front that rolls across it a little further every turn, your
 * broods, and the rules for moving, fighting and spending biomass. Pure and seeded: the same seed text
 * always gives the same map, and nothing here touches the DOM.
 *
 * Map space is MAP_W x MAP_H. You start at the left; the Bloom's heart (the
 * finale) is the rightmost node. The Bloom follows you (#88): it waits in a
 * band off the left edge, and every node you leave starts it growing, so it
 * spreads from where you came whichever way you went, and in time eats the
 * nodes you skipped.
 */

import { Rng, hashString } from '../../sim/rng';
import { Kind, NestType } from '../../sim/constants';
import type { CaveLevel, TerrainLevel } from '../../sim/mapgen';
import type { RulesetName } from '../../sim/rules';
import { PACKS, newBrood, type Brood, type PackId } from '../broods';
import { DOMAIN_RESCUE, DOMAIN_REWARD, STRONGHOLD_REWARD, placeWarlords } from '../warlords';
import { paceFor } from './bloom';
import { entryLinks, forwardLinks, frontShape, hops, intoCone, link, scatter } from './graph';
import { FINALE_RULES, RUN_DIFFICULTY, RUN_VERSION, type Bloom, type DifficultyRules, type RunDifficulty, type RunNode, type RunState } from './types';

// What importers of 'campaign/run' use (#350). The graph's and the warlords' other helpers are imported from their own files.
export * from './types';
export * from './bloom';
export { AHEAD_COS, ahead, frontShape, hops } from './graph';
export * from './turns';
export * from './camp';
export * from './rewards';
export { erosion, finaleWarlords, living, warlordAt, warlordFighting } from './warlords';

// ---- generation -----------------------------------------------------------

/** share of battle nodes that offer a brood to rescue */
const RESCUE_ODDS = 0.25;

/** Battle settings for a node, harder the further it is from the start. */
function battle(node: RunNode, t: number, rng: Rng, rules: DifficultyRules): void {
  if (node.kind === 'start') return;
  if (node.kind === 'finale') {
    Object.assign(node, { size: 'large', ...rules.finale, caves: rng.pick<CaveLevel>(['off', 'belt']), terrain: 'standard', reward: 0 });
    return;
  }
  // One step at a time: a second rival first (still Easy), then Normal bots, then Hard.
  // Raising both together made depth 3-4 a wall in the run probe (#68).
  node.difficulty = t < 0.4 ? 0 : t < 0.7 ? 1 : 2;
  node.rivals = t < 0.2 ? 1 : t < 0.7 ? 2 : 2 + rng.int(2);
  // Domination maps run one rival busier (a race for nests rather than a purge),
  // but only once the bots are Normal: three Easy racers early were their own wall.
  if (node.kind === 'domination' && node.difficulty >= 1) node.rivals = Math.min(3, node.rivals + 1);
  // Only Normal eases: in an FFA, Hard bots fight each other harder and leave more
  // openings, so easing Hard nodes to Normal made Gentle runs harder in the probe.
  if (rules.bots < 0 && node.difficulty === 1) node.difficulty = 0;
  // Brutal: Brutal bots on the Hard nodes, but at most two of them (three won 9% in the run probe).
  if (rules.bots > 0 && node.difficulty === 2) (node.difficulty = 3), (node.rivals = Math.min(2, node.rivals));
  // Gentle: one rival until the bots turn Normal, and never three (after the draw, so the stream stays the same).
  if (rules.bots < 0) node.rivals = t < 0.4 ? 1 : Math.min(2, node.rivals);
  node.size = node.rivals <= 1 ? 'small' : 'medium';
  node.caves = rng.pick<CaveLevel>(['off', 'off', 'off', 'belt', 'belt', 'full']);
  node.terrain = rng.pick<TerrainLevel>(['light', 'standard', 'standard', 'heavy']);
  node.reward = Math.round(10 + 20 * t + node.rivals * 4 + (node.kind === 'domination' ? 4 : 0));
}

/** Hold the line (#67): at most one per depth, past the first, outside domains. Its own stream. */
const HOLD_ODDS = 0.45;
function placeHolds(seed: number, nodes: RunNode[], far: number): void {
  const rng = new Rng(hashString(`${seed}:holds`));
  for (let d = 2; d < far; d++) {
    const pool = nodes.filter((n) => n.depth === d && (n.kind === 'conquest' || n.kind === 'domination') && !n.checkpoint && n.domain === undefined);
    if (!pool.length || rng.next() >= HOLD_ODDS) continue;
    const n = rng.pick(pool);
    const t = Math.min(1, d / far);
    // No rival (#67 playtest: it took the field while you held the walls): just you and the Bloom.
    Object.assign(n, { kind: 'hold', rivals: 0, size: 'medium', caves: 'off', reward: Math.round(10 + 20 * t + 8) });
  }
}

export function newRun(seedText: string, color: number, pack: PackId = 'swarm', now = Date.now(), difficulty: RunDifficulty = 'standard', ruleset: RulesetName = 'tactical'): RunState {
  const rules = RUN_DIFFICULTY[difficulty];
  const seed = hashString(`run:${seedText.trim() || 'swarm'}`);
  const rng = new Rng(seed);
  const lobes: [number, number, number][] = [1, 2, 3].map((k) => [rng.range(0.03, 0.09), k + 1, rng.range(0, Math.PI * 2)]);
  const pts = scatter(rng, 24 + rng.int(8), lobes);

  let start = 0, heart = 0;
  pts.forEach((p, i) => {
    if (p.x < pts[start].x) start = i;
    if (p.x > pts[heart].x) heart = i;
  });
  intoCone(rng, pts, start, heart, lobes);
  // A node with no way in but a crossing link is moved, and the links built again (#273).
  // The last round takes a crossing link instead.
  const ROUNDS = 24;
  let links: number[][] = [];
  for (let round = 0; round <= ROUNDS; round++) {
    links = link(pts);
    // On the rounded positions the nodes keep, so the rules hold exactly as play checks them.
    const rounded = pts.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
    forwardLinks(rounded, links, heart);
    const stuck = entryLinks(rounded, links, heart, start, round === ROUNDS);
    if (stuck < 0) break;
    if (round < ROUNDS) intoCone(rng, pts, start, heart, lobes, [stuck]);
  }
  const nodes: RunNode[] = pts.map((p, i) => ({
    id: i,
    x: Math.round(p.x),
    y: Math.round(p.y),
    links: links[i],
    kind: i === start ? 'start' : i === heart ? 'finale' : rng.next() < 0.35 ? 'domination' : 'conquest',
    depth: 0,
    seed: hashString(`${seed}:${i}`),
    size: 'small',
    caves: 'off',
    terrain: 'standard',
    rivals: 1,
    difficulty: 0,
    reward: 0,
  }));
  const depth = hops(nodes, start);
  const far = Math.max(1, depth[heart]);
  for (const n of nodes) {
    n.depth = depth[n.id];
    battle(n, Math.min(1, n.depth / far), rng, rules);
  }
  // One checkpoint about halfway to the heart; rescues scattered over the rest.
  const mid = nodes.filter((n) => n.kind !== 'start' && n.kind !== 'finale' && n.depth === Math.max(1, Math.round(far / 2)));
  if (mid.length) rng.pick(mid).checkpoint = true;
  for (const n of nodes) {
    if (n.kind === 'start' || n.kind === 'finale' || n.checkpoint) continue;
    if (rng.next() < RESCUE_ODDS) n.rescue = rng.pick([Kind.Dot, Kind.Tank, Kind.Lancer, Kind.Swift]);
  }
  // Warlords (#66), on their own seeded streams so the map above is unchanged.
  const warlords = placeWarlords(seed, nodes, far, color, (from) => hops(nodes, from));
  const wr = new Rng(hashString(`${seed}:domains`));
  for (const w of warlords) {
    for (const id of w.nodes) {
      const n = nodes[id];
      n.domain = w.id;
      if (id === w.stronghold) {
        n.reward = Math.round(n.reward * STRONGHOLD_REWARD);
        // The fortress is what makes it harder (#100): the bots stay at the node's
        // level, and only the warlord and one rival hold it.
        n.rivals = Math.min(n.rivals, 2);
      } else n.reward = Math.round(n.reward * DOMAIN_REWARD);
      if (n.rescue === undefined && wr.next() < DOMAIN_RESCUE) n.rescue = wr.pick([Kind.Dot, Kind.Tank, Kind.Lancer, Kind.Swift]);
    }
  }
  placeHolds(seed, nodes, far);

  // The Bloom: starts just behind everything, and moves at a pace the
  // shortest route to the heart keeps ahead of with room for a lost battle or
  // two (a loss means staying put while it advances).
  const bloom: Bloom = {
    front: 0,
    step: 0,
    time: 0,
    seeds: [],
    bulge: rng.range(90, 150),
    waves: [
      [rng.range(14, 26), rng.range(0.008, 0.014), rng.range(0, Math.PI * 2)],
      [rng.range(6, 12), rng.range(0.025, 0.04), rng.range(0, Math.PI * 2)],
    ],
  };
  bloom.front = Math.min(...nodes.map((n) => n.x - frontShape(bloom, n.y))) - 40;
  bloom.step = paceFor(nodes, start, heart, bloom, 1 / rules.pace);

  return {
    v: RUN_VERSION,
    finaleRules: FINALE_RULES,
    id: `${now.toString(36)}-${(seed % 46656).toString(36)}`,
    seedText: seedText.trim() || 'swarm',
    seed,
    color,
    nodes,
    start,
    heart,
    at: start,
    visited: [start],
    swallowed: [],
    bloom,
    turn: 0,
    difficulty,
    rules: ruleset,
    ...startBroods(seed, pack),
    biomass: 0,
    perks: [],
    warlords,
    status: 'active',
    checkpointUsed: false,
    created: now,
    updated: now,
    log: [],
    gathered: 0,
    fallen: [],
  };
}

function startBroods(seed: number, pack: PackId): Pick<RunState, 'broods' | 'nextBrood' | 'fielded' | 'unlocks'> {
  const p = PACKS[pack];
  const broods: Brood[] = [];
  p.kinds.forEach((kind, i) => broods.push(newBrood(i, kind, seed, broods.map((b) => b.name))));
  const nests = (1 << NestType.Hive) | (typeof p.unlock === 'number' ? 1 << p.unlock : 0);
  return { broods, nextBrood: broods.length, fielded: broods.map((b) => b.id), unlocks: { nests, nova: p.unlock === 'nova' } };
}
