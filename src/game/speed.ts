/**
 * Game speed for single player (#458): skirmish, campaign and tutorial run the
 * sim slower in real time. Presentation only: the sim steps the same ticks, so
 * hashes and replays don't change. Per device, 1x by default (and for saves
 * from before it existed). A networked match ignores it.
 */
import { readKey, writeKey } from '../common/storage';
import type { Session } from './session';

export const SPEEDS = [0.5, 0.75, 1] as const;
const KEY = 'swarm.speed';

const valid = (v: number): boolean => (SPEEDS as readonly number[]).includes(v);
/** this page's pick: kept for the session when storage can't hold it */
let picked: number | null = null;

/** The chosen speed: 1 if none was saved, or the saved one is not a choice. */
export function gameSpeed(): number {
  const v = picked ?? Number(readKey(KEY));
  return valid(v) ? v : 1;
}

export function setGameSpeed(v: number): void {
  if (!valid(v)) return;
  picked = v;
  writeKey(KEY, String(v));
}

/** Run a single-player session at `v` (default: the chosen speed). A networked one keeps its own pace. */
export function applySpeed(s: Session, v = gameSpeed()): void {
  if (!s.net) s.speed = v;
}

/** The HUD's mark by the clock (#458): the speed while slowed, nothing at 1x or in a networked match. */
export const speedMark = (s: Session): string => (s.net || s.speed === 1 ? '' : `${s.speed}×`);
