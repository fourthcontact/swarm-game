/** A run's turns (#350): where you can step, resolving a battle or a march, the Bloom's advance, and the checkpoint. */

import { MAX_ROSTER, RESCUE_SIZE, biomassFor, fighters, newBrood, settleBroods, type BattleReport, type BroodEvent } from '../broods';
import { TIER_WEIGHT, rollOffer } from '../rewards';
import { TROPHY } from '../warlords';
import { inBloom, pressure } from './bloom';
import { stranded } from './camp';
import { ahead, walk } from './graph';
import { maxFielded } from './rewards';
import { RUN_DIFFICULTY, difficultyOf, type RunState } from './types';
import { offerWeight, warlordFighting } from './warlords';

/** The heart never starts a finale with less than a tenth of its HP. */
export const HEART_WOUND_MAX = 0.9;

/** Nodes you can move to from where you stand: new battles only ahead of you (#128), but any node you've taken. */
export function moves(run: RunState): number[] {
  if (run.status !== 'active') return [];
  return run.nodes[run.at].links.filter((n) => canStep(run, run.at, n));
}

/**
 * One step along a link: never into the Bloom; a new battle only ahead, a node you took any way.
 * Never onto a node you lost at (#253), unless `sealedToo`: then it says whether paying would open it.
 */
export function canStep(run: RunState, from: number, to: number, sealedToo = false): boolean {
  if (!sealedToo && run.sealed?.includes(to)) return false;
  return !run.swallowed.includes(to) && (!needsBattle(run, to) || ahead(run.nodes, run.heart, from, to));
}

/**
 * Every node you could still reach from where you stand (#95), by the step rule
 * and the Bloom as it is now. Null when the run is over: nothing is missed then.
 */
export function reachable(run: RunState): Set<number> | null {
  if (run.status !== 'active') return null;
  const seen = walk(run.nodes.map((n) => n.links), run.at, (a, b) => canStep(run, a, b));
  return new Set(run.nodes.filter((n) => seen[n.id]).map((n) => n.id));
}

/** Moving onto a node you already took is a free march: no battle, but the Bloom still advances. */
export function needsBattle(run: RunState, id: number): boolean {
  return !run.visited.includes(id);
}

/** Every node in the Bloom now (the heart never falls). */
function swallowedNow(run: RunState): number[] {
  return run.nodes.filter((n) => n.id !== run.heart && inBloom(run.bloom, n.x, n.y)).map((n) => n.id);
}

/** What a turn did, for the debrief and the map. */
export interface TurnResult {
  /** nodes the Bloom newly swallowed */
  fresh: number[];
  events: BroodEvent[];
  biomass: number;
  checkpoint?: 'reached' | 'restored';
  /** a domain broken by your win, or a stronghold the Bloom ate */
  warlords: { id: number; what: 'broken' | 'eaten' }[];
}

/**
 * Resolve a turn: a battle for `id` (with `report`, fought by `fielded`), or a
 * march through a node you already took (`report` null). A win moves you
 * there; a loss leaves you in place. Then the Bloom advances. If that leaves
 * no broods or no route, the run ends, unless the checkpoint can save it.
 */
export function resolveTurn(run: RunState, id: number, report: BattleReport | null, fielded: number[] = [], now = Date.now()): TurnResult {
  const node = run.nodes[id];
  const won = report ? report.won : true;
  const res: TurnResult = { fresh: [], events: [], biomass: 0, warlords: [] };
  // Before the turn changes anything: whose ground this battle was on.
  const lord = report ? warlordFighting(run, id) : undefined;
  // Whatever ends the battle settles it (#266).
  delete run.fighting;
  run.turn++;
  run.updated = now;
  if (report) {
    run.log.push({ turn: run.turn, node: id, won });
    const fought = fighters(run.broods, fielded, maxFielded(run)).map((b) => b.id);
    run.fielded = fought.length ? fought : run.fielded;
    const before = run.broods.map((b) => ({ id: b.id, name: b.name, kind: b.kind }));
    res.events = settleBroods(run.broods, fought, report, RUN_DIFFICULTY[difficultyOf(run)].lossKeep);
    const gone = before.filter((b) => !run.broods.some((r) => r.id === b.id));
    // A lost battle still pays salvage: a share of the node's reward.
    const pay = report.won ? biomassFor(node.reward, report) : Math.round(node.reward * RUN_DIFFICULTY[difficultyOf(run)].salvage);
    res.biomass = pay * (run.perks.includes('hunger') ? 2 : 1);
    run.biomass += res.biomass;
    // Run history for the defeat screen (#271), on runs that have kept it from the start.
    if (run.gathered !== undefined) run.gathered += res.biomass;
    if (run.fallen) for (const id of gone) run.fallen.push(id);
  }
  // A lost battle seals its node (#253): only biomass reopens it. A won one is settled,
  // so a later retry somewhere else starts its price afresh.
  if (report && !won) {
    run.sealed = [...(run.sealed ?? []).filter((n) => n !== id), id];
  } else if (report && won) {
    run.sealed = (run.sealed ?? []).filter((n) => n !== id);
    if (run.tries) delete run.tries[id];
  }
  if (won) {
    if (report && node.rescue !== undefined) {
      const b = newBrood(run.nextBrood++, node.rescue, run.seed, run.broods.map((o) => o.name), RESCUE_SIZE);
      // A full roster (#134): it waits for a swap.
      if (run.broods.length < MAX_ROSTER) {
        run.broods.push(b);
        res.events.push({ name: b.name, kind: b.kind, what: 'rescued', size: b.size });
      } else run.recruit = b;
    }
    if (report && lord && lord.stronghold === id && !lord.broken) {
      lord.broken = true;
      run.perks.push(TROPHY + lord.trait);
      res.warlords.push({ id: lord.id, what: 'broken' });
    }
    if (!run.visited.includes(id)) run.visited.push(id);
    // The Bloom will grow from where you came.
    const from = run.nodes[run.at];
    if (id !== run.at) run.bloom.seeds.push({ x: from.x, y: from.y, born: run.bloom.time });
    run.at = id;
    if (id === run.heart) {
      run.status = 'won';
      return res;
    }
  }

  // A lost finale: the heart keeps a share of the wounds you dealt it.
  if (report && !report.won && id === run.heart && report.heart !== undefined) {
    const was = run.heartWound ?? 0;
    run.heartWound = Math.min(HEART_WOUND_MAX, was + RUN_DIFFICULTY[difficultyOf(run)].heartCarry * Math.max(0, report.heart - was));
  }

  // After a lost battle, Gentle's Bloom advances half a turn (#253).
  run.bloom.time += report && !report.won ? RUN_DIFFICULTY[difficultyOf(run)].lossStep : 1;
  res.fresh = swallowedNow(run).filter((n) => !run.swallowed.includes(n));
  run.swallowed.push(...res.fresh);
  for (const w of run.warlords ?? []) if (!w.broken && res.fresh.includes(w.stronghold)) res.warlords.push({ id: w.id, what: 'eaten' });

  const lost: RunState['lostTo'] = run.broods.length === 0 ? 'broods' : stranded(run) ? 'bloom' : undefined;
  if (lost) {
    res.checkpoint = endRun(run, lost, now);
    if (res.checkpoint || run.status === 'lost') return res;
  }
  if (node.checkpoint && won && !run.checkpointSave && !run.checkpointUsed) {
    run.checkpointSave = JSON.stringify({ ...run, checkpointSave: undefined, log: [], offer: undefined, recruit: undefined });
    res.checkpoint = 'reached';
  }
  // After the checkpoint snapshot, so a restore doesn't hand the same pick out twice.
  if (report?.won) {
    const weight = offerWeight(id, lord);
    const ids = rollOffer(run, 0, weight);
    run.offer = ids.length ? { ids, rerolls: 0, ...(weight === TIER_WEIGHT ? {} : { weight }) } : undefined;
  }
  return res;
}

/**
 * The run is lost: back to the checkpoint if it has one left ('restored'),
 * else over. The camp can strand a run too (spending the price of a retry),
 * so the map checks this as well as the turn.
 */
export function endRun(run: RunState, lostTo: NonNullable<RunState['lostTo']>, now = Date.now()): 'restored' | undefined {
  if (run.checkpointSave && !run.checkpointUsed) {
    restoreCheckpoint(run, now);
    return 'restored';
  }
  run.status = 'lost';
  run.lostTo = lostTo;
  return undefined;
}

/** Back to the checkpoint, once. The run keeps its id and history. */
function restoreCheckpoint(run: RunState, now: number): void {
  const saved = JSON.parse(run.checkpointSave!) as RunState;
  const log = run.log;
  // Retries are run-wide (#253): rewinding to the checkpoint doesn't give them back.
  // Nor the run's history (#271): what it gathered stays on the record. Broods the checkpoint brings back
  // are off the list of the fallen, so none is listed alive, or twice if it dies again.
  const fallen = run.fallen?.filter((f) => !saved.broods.some((b) => b.id === f.id));
  Object.assign(run, saved, { log, gathered: run.gathered, fallen, retried: run.retried, tries: run.tries, checkpointSave: undefined, checkpointUsed: true, updated: now, status: 'active', lostTo: undefined, offer: undefined, recruit: undefined });
}

/**
 * Nodes you know about: the ones you've taken and their neighbours. The rest
 * of the map is fogged until you get there (the heart is always marked).
 */
export function revealed(run: RunState): Set<number> {
  const out = new Set<number>();
  for (const v of run.visited) {
    out.add(v);
    for (const l of run.nodes[v].links) out.add(l);
  }
  return out;
}

/** How close the Bloom is to where you can go next (0..1): the run map's music darkens with it. */
export function mapBloom(run: RunState): number {
  return Math.max(0, ...moves(run).map((id) => pressure(run, id)), pressure(run, run.at));
}
