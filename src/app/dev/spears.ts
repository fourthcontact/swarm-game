// The ?spears playtest flag (#456): change how Spears turn (PACE.spear), or try a proposal (PACE.trial), in Tactical matches at the slower
// pace. Loaded with Tactical's code (tactical.ts). It changes the sim on this page only, so in a room every player
// needs the same flag.
import { PACE } from '../../sim/pace';

type Trial = typeof PACE.trial;
const SET: Record<string, (t: Trial, v: number) => void> = {
  fire: (t, v) => void (t.dps = v),
  splash: (t, v) => void (t.splash = v),
  aim: (t, v) => void (t.aim = v),
  aimLate: (t, v) => void (t.aimLate = v),
  turn: (_, v) => void (PACE.spear.turn = v),
  front: (_, v) => void (PACE.spear.front = v),
  charge: (t, v) => void (t.charge = { speed: v, kinds: [1, 1, 0, 1] }),
};

/** `fire:0.85`, or several: `fire:0.8,aim:0.3`. Skips what it can't read. */
export function applySpears(flag: string | null): void {
  for (const part of (flag ?? '').split(',')) {
    const [k, v] = part.split(':');
    if (Object.hasOwn(SET, k) && v && Number.isFinite(Number(v))) SET[k](PACE.trial, Number(v));
  }
}

if (typeof location !== 'undefined') applySpears(new URLSearchParams(location.search).get('spears'));
