/**
 * The names on hover setting (#410): with a mouse, the owner's name shows
 * above the nest or dots under the cursor. Per device, off by default.
 */
import { readKey, writeKey } from '../common/storage';

const KEY = 'swarm.ownerNames';

// read once: the game view asks every frame
let cached: boolean | null = null;

export function ownerNames(): boolean {
  return (cached ??= readKey(KEY) === '1');
}

export function setOwnerNames(on: boolean): void {
  cached = on;
  writeKey(KEY, on ? '1' : '0');
}
