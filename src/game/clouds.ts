/**
 * How thick the clouds over the map are from high up (#456). Looks only, per
 * device. Full until it's picked, on phones too: with Low's cheap noise a Pixel 8a
 * held 60 fps with them at every zoom. Offered with the coloured ground
 * (render/groundColors.ts), only while a look can draw it.
 */
import { readKey, writeKey } from '../common/storage';

export type CloudLevel = 'off' | 'thin' | 'full';
export const CLOUD_LEVELS: readonly CloudLevel[] = ['off', 'thin', 'full'];

const KEY = 'swarm.clouds';
let picked = CLOUD_LEVELS.find((c) => c === readKey(KEY));

/** held at one level while a look is being timed */
export const cloudTrial: { level: CloudLevel | null } = { level: null };

export const cloudLevel = (): CloudLevel => cloudTrial.level ?? picked ?? 'full';
export function setCloudLevel(c: CloudLevel): void {
  picked = c;
  writeKey(KEY, c);
}
