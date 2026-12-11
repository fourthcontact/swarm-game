/**
 * Echoes (#443) on the client, past the drawing: motes flying from a death
 * into a wisp (Gleaning), beams from voters to the spot a drop is coming to,
 * and the rise. Loaded with the room chunk, which hands it to Feedback
 * (sceneHooks), so the main chunk stays small.
 */
import { WHITE } from '../../content/factions';
import { MATCH_RGB } from '../../render/palette';
import { ECHO } from '../../sim/echoes';
import type { World } from '../../sim/world';
import type { Services } from './index';

/**
 * A mark the Echoes' drawing plays out (render/echoes.ts). `t` is when it
 * started, on the render clock, in seconds.
 */
export interface EchoMark {
  kind: 'mote' | 'beam';
  x: number;
  y: number;
  /** the Echo's faction: a mote flies into its wisp; a beam starts at it */
  p: number;
  t: number;
}
export const echoMarks: EchoMark[] = [];
/** how long a mark plays, s */
export const MARK_LIFE = { mote: 0.7, beam: 2.2 } as const;
/** at most this many marks at once: a big fight can kill hundreds of dots in a second */
const MAX_MARKS = 160;

export function addEchoMark(m: EchoMark): void {
  if (echoMarks.length >= MAX_MARKS) echoMarks.shift();
  echoMarks.push(m);
}

/** A dot died at (x, y): a mote for the nearest wisp in gleaning reach, as the sim counts it (gleanDeath). */
export function moteFor(w: World, x: number, y: number, t: number): void {
  const st = w.echoes;
  if (!st?.echoes.length) return;
  let best = -1, bd = ECHO.gleanRadius * ECHO.gleanRadius;
  for (const e of st.echoes) {
    const d = (e.x - x) ** 2 + (e.y - y) ** 2;
    if (d <= bd) {
      bd = d;
      best = e.p;
    }
  }
  if (best >= 0) addEchoMark({ kind: 'mote', x, y, p: best, t });
}

/** Play out this frame's deaths and Echo fx (Feedback calls this before it empties them). */
export function echoFeedback(w: World, human: number, now: number, s: Pick<Services, 'rings' | 'particles' | 'sfx'>): void {
  const d = w.deaths;
  for (let k = 0; k < d.length; k += 4) moteFor(w, d[k], d[k + 1], now);
  // one Attune chime per drop, however many voted
  let attuned = false;
  for (const e of w.fx) {
    const c = MATCH_RGB[e.f] ?? WHITE;
    if (e.type === 'echoRise') {
      // a wisp rises where its player fell
      s.rings.add({ x: e.x, y: e.y, r0: 6, r1: 90, dur: 1.2, c, thick: 3 });
      s.rings.add({ x: e.x, y: e.y, r0: 120, r1: 20, dur: 0.9, c: WHITE, thick: 2 });
      s.particles.burst(e.x, e.y, c, 40, 90, 2.2, 1.4);
      if (e.f === human) s.sfx.echoRise();
    } else if (e.type === 'attuned') {
      // a drop is coming where Echoes voted: a beam from each voter's wisp, and a ring in its colour
      addEchoMark({ kind: 'beam', x: e.x, y: e.y, p: e.f, t: now });
      s.rings.add({ x: e.x, y: e.y, r0: ECHO.voteRadius * 1.8, r1: 10, dur: 1.1, c, thick: 3 });
      if (!attuned) s.sfx.echoAttune();
      attuned = true;
    }
  }
}
