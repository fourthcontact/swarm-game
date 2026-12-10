/**
 * The side colours setting (#410 trial): draw a match in three colours (you,
 * allies, enemies) instead of the player colours. Per device, off by default.
 * Y toggles it in a match; Settings and the team list have a switch too.
 */
import { readKey, writeKey } from '../common/storage';

const KEY = 'swarm.sideColors';

// read once: the game view asks every frame
let cached: boolean | null = null;

export function sideColors(): boolean {
  return (cached ??= readKey(KEY) === '1');
}

export function setSideColors(on: boolean): void {
  cached = on;
  writeKey(KEY, on ? '1' : '0');
}

/** Flip it and return the new value. */
export function toggleSideColors(): boolean {
  const on = !sideColors();
  setSideColors(on);
  return on;
}
