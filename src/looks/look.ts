/**
 * Prototype looks for the "tiny war" review (#456): `?look`. Dev only and
 * presentation only. A look sees what the renderer already sees (the world, its
 * deaths and fx events) and draws or sounds over the game's own calls.
 */
import type { AppContext } from '../app/context';
import type { EffectsLevel } from '../game/battleEffects';
import type { World } from '../sim/world';
import type { Memory } from './memory';

/** What a look costs: everything, or the cheap version. */
export type Level = EffectsLevel;

export interface Look {
  readonly id: string;
  readonly name: string;
  /** one line for the panel: what it should feel like */
  readonly blurb: string;
  /** Before the game's own feedback empties them: this frame's deaths and fx events. */
  tap(w: World): void;
  /** Draw the frame. `base` is the game's own draw. */
  draw(base: () => void, time: number, dt: number): void;
  /** The match jumped (a replay, another match): forget who was who. The ground's memory jumps by itself. */
  reset(): void;
  /** Switched off: let go of sounds and restore anything changed. */
  stop(): void;
  setLevel(l: Level): void;
  setSound(on: boolean): void;
}

export type MakeLook = (app: AppContext, mem: Memory, level: Level, sound: boolean) => Look;
