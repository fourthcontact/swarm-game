/**
 * Coloured ground (#456): each player's colour soaked into the ground they hold.
 * Looks only, per device, on by default. Only the `?look` prototypes draw it so
 * far, so Settings offers it only while one can be picked (`offered`).
 */
import { readKey, writeKey } from '../common/storage';

const KEY = 'swarm.groundColors';
let on = readKey(KEY) !== '0';

export const groundColors = (): boolean => on;
export function setGroundColors(v: boolean): void {
  on = v;
  writeKey(KEY, v ? '1' : '0');
}
export const offered = { groundColors: false };
