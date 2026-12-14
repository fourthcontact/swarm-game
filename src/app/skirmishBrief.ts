/**
 * A skirmish's first briefing for its match type (#218). Its own chunk
 * (#493): the briefings and the coach's mission runner are text and steps the
 * menu never needs. main.ts prefetches it, so a match normally gets it at once.
 */

import { briefingFor, briefsSeen, markBriefSeen, type BattleType } from '../campaign/briefings';
import { MissionRun } from '../game/tutorial/run';
import type { World } from '../sim/world';

/** The briefing to run, and what to do when it ends; null if this type was briefed before or has none. */
export function skirmishBrief(w: World, type: BattleType): { run: MissionRun; done: () => void } | null {
  // seen apart from the campaign's: its briefings name the warlord, and a skirmish's mustn't use them up
  const seen = `skirmish:${type}`;
  if (briefsSeen().includes(seen)) return null;
  const m = briefingFor(w, type === 'stronghold' ? 'conquest' : type);
  return m ? { run: new MissionRun(m, 0), done: () => markBriefSeen(seen) } : null;
}
