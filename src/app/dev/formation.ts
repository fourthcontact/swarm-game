/**
 * `?formation` (#505): formation moves are on; `?formation=off` turns them
 * off to compare, and
 * `?formation=ahead:10,behind:10,width:0.5,wing:12,lane:10,stage:20,sync:200,from:0.9,floor:0.5,quickFloor:1,form:3,lag:0,near:100`
 * sets each knob. It changes the sim on this page only, so in a room every
 * player needs the same flag or the match desyncs.
 */
import { FORMATION } from '../../sim/constants';

const KEYS: Record<string, keyof typeof FORMATION> = {
  ahead: 'shieldAhead',
  behind: 'spearBehind',
  width: 'width',
  wing: 'wing',
  lane: 'perLane',
  travel: 'minTravel',
  clear: 'clear',
  stage: 'stage',
  sync: 'sync',
  from: 'from',
  floor: 'floor',
  quickFloor: 'quickFloor',
  form: 'form',
  lag: 'lag',
  near: 'near',
};

/** Read the flag's value into FORMATION. null (no flag) leaves it alone. Returns the settings it applied. */
export function applyFormation(flag: string | null): Partial<typeof FORMATION> | null {
  if (flag === null) return null;
  const set: Record<string, number | boolean> = { on: flag !== 'off' };
  for (const part of flag.split(',')) {
    const [key, raw] = part.split(':');
    const v = Number(raw);
    if (!raw || !Number.isFinite(v) || !KEYS[key]) continue;
    set[KEYS[key]] = v;
  }
  Object.assign(FORMATION, set);
  return set as Partial<typeof FORMATION>;
}
