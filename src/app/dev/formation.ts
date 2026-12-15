/**
 * `?formation` (#505): turn on formation moves for a playtest, while they stay
 * off by default. `?formation` alone gives the proposed set;
 * `?formation=ahead:10,behind:10,width:0.5,wing:12,lane:10,stage:20,sync:200`
 * sets each one (and turns them on). It changes the sim on this page only,
 * so in a room every player needs the same flag or the match desyncs.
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
};

/** Read the flag's value into FORMATION. null (no flag) leaves it alone. Returns the settings it applied. */
export function applyFormation(flag: string | null): Partial<typeof FORMATION> | null {
  if (flag === null) return null;
  const set: Record<string, number | boolean> = { on: true };
  for (const part of flag.split(',')) {
    const [key, raw] = part.split(':');
    const v = Number(raw);
    if (!raw || !Number.isFinite(v) || !KEYS[key]) continue;
    set[KEYS[key]] = v;
  }
  Object.assign(FORMATION, set);
  return set as Partial<typeof FORMATION>;
}
