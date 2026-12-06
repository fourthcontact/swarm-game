/** Tutorial progress (#17), kept in localStorage: split from the mission scripts (#329). */

import { readJson, writeJson } from '../../common/storage';
import { MISSION_LIST as MISSIONS } from './catalog';

export interface TutorialProgress {
  /** missions completed, by id */
  done: string[];
  /** finished the last mission */
  graduated: boolean;
  /** the first-launch offer was answered */
  offered: boolean;
  /** suggestion shown on the main menu after graduating */
  next?: NextStep;
}

/**
 * ffa: they won the graduation 1v1; rematch: they lost it. graduate is only in
 * saves from before the 1v1 was a mission (#147): graduated, but not played it yet.
 */
export type NextStep = 'graduate' | 'ffa' | 'rematch';

const KEY = 'swarm.tutorial';

export function loadProgress(): TutorialProgress {
  return readJson(
    KEY,
    (saved): TutorialProgress => {
      const p: TutorialProgress = { done: [], graduated: false, offered: false, ...saved };
      // Saved before the 1v1 was a mission (#147): having won it shows as 'ffa'.
      if (p.graduated && p.next === 'ffa' && !p.done.includes('final')) p.done.push('final');
      return p;
    },
    { done: [], graduated: false, offered: false },
  );
}

export function saveProgress(p: TutorialProgress): void {
  writeJson(KEY, p);
}

/**
 * Is mission `i` open to play (#115)? The first always; then once the one
 * before is done, or you've already reached it or beyond (or graduated).
 */
export const missionUnlocked = (p: TutorialProgress, i: number): boolean =>
  i === 0 || p.graduated || MISSIONS.slice(i - 1).some((m) => p.done.includes(m.id));

/** The first mission not yet completed (or 0 to start over). */
export function nextMission(p: TutorialProgress): number {
  const i = MISSIONS.findIndex((m) => !p.done.includes(m.id));
  return i < 0 ? 0 : i;
}
