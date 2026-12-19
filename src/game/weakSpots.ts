/**
 * The weak spots setting (#523): a faint ring on a lightly held enemy nest
 * near your biggest group. Per device, off by default.
 */
import { readKey, writeKey } from '../common/storage';

const KEY = 'swarm.weakSpots';

// read once: the game view asks every frame
let cached: boolean | null = null;

export function weakSpots(): boolean {
  return (cached ??= readKey(KEY) === '1');
}

export function setWeakSpots(on: boolean): void {
  cached = on;
  writeKey(KEY, on ? '1' : '0');
}
