/**
 * Run saves. Each active run lives under its own versioned key, so one bad
 * save can't break the others; finished runs move to a short history.
 */

import { PLAYTEST } from './playtest';
import { difficultyOf, FINALE_RULES, RUN_DIFFICULTY, RUN_VERSION, type RunState, type RunStatus } from './run';
import { readJson, removeKey, storedKeys, writeJson } from '../common/storage';

const PREFIX = `swarm.run.v${RUN_VERSION}.`;
/** every run version's saves start with this (the history key doesn't) */
const OLD_PREFIX = 'swarm.run.v';
const HISTORY = 'swarm.runHistory';

export interface PastRun {
  seedText: string;
  status: RunStatus;
  turns: number;
  biomass: number;
  ended: number;
}

export function saveRun(run: RunState): void {
  // Playtest runs (?playtest) are throwaway.
  if (run.id.startsWith(PLAYTEST)) return;
  writeJson(PREFIX + run.id, run);
}

export function loadRun(id: string): RunState | null {
  // The migrations below run inside readJson's catch: a save they can't read loads as nothing.
  return readJson(PREFIX + id, (run: RunState | null): RunState | null => {
    if (!run || run.v !== RUN_VERSION) return null;
    // Saves from before rewards (#64) have no perks or strains.
    run.perks ??= [];
    // Saves from before the following Bloom (#88): their front stays where it stopped, and the Bloom follows from here.
    run.bloom.time ??= 0;
    run.bloom.seeds ??= [];
    for (const b of run.broods) b.strains ??= [];
    // The finale's rivals are copied into the map when a run starts. A run from
    // before #252 gets today's, once: later changes to the node are kept.
    if ((run.finaleRules ?? 0) < FINALE_RULES) {
      for (const n of run.nodes) if (n.kind === 'finale') Object.assign(n, RUN_DIFFICULTY[difficultyOf(run)].finale);
      run.finaleRules = FINALE_RULES;
    }
    return run;
  }, null);
}

/** Active runs, most recently played first. Unreadable saves are skipped; older versions' are deleted. */
export function listRuns(): RunState[] {
  const out: RunState[] = [];
  const stale: string[] = [];
  for (const key of storedKeys()) {
    if (key.startsWith(OLD_PREFIX) && !key.startsWith(PREFIX)) stale.push(key);
    if (!key.startsWith(PREFIX)) continue;
    const run = loadRun(key.slice(PREFIX.length));
    if (run && run.status === 'active') out.push(run);
  }
  for (const key of stale) removeKey(key);
  return out.sort((a, b) => b.updated - a.updated);
}

export function deleteRun(id: string): void {
  removeKey(PREFIX + id);
}

export function loadHistory(): PastRun[] {
  // Always an array (#324): finishRun spreads it outside any catch.
  return readJson(HISTORY, (h): PastRun[] => (Array.isArray(h) ? h : []), []);
}

/** A run ended: drop its save and remember it (newest first, last 12). */
export function finishRun(run: RunState): void {
  if (run.id.startsWith(PLAYTEST)) return;
  deleteRun(run.id);
  const past: PastRun = { seedText: run.seedText, status: run.status, turns: run.turn, biomass: run.biomass, ended: run.updated };
  writeJson(HISTORY, [past, ...loadHistory()].slice(0, 12));
}
