/**
 * What a look is (#456). Presentation only: it sees what the renderer already
 * sees (the world, its deaths and fx events) and draws or sounds over the game's
 * own calls.
 */
import type { AppContext } from '../app/context';
import type { EffectsLevel } from '../game/battleEffects';
import type { World } from '../sim/world';
import type { Memory } from './memory';

/** What a look costs: everything, or the cheap version. */
export type Level = Exclude<EffectsLevel, 'off'>;

export interface Look {
  /** Before the game's own feedback empties them: this frame's deaths and fx events. */
  tap(w: World): void;
  /** Draw the frame. `base` is the game's own draw. */
  draw(base: () => void, time: number, dt: number): void;
  /** The match jumped (a replay, another match): forget who was who. The ground's memory jumps by itself. */
  reset(): void;
  /** No match on screen: the menu keeps the game's own shapes and sounds. The next `draw` takes it up again. */
  rest(): void;
  /** Switched off: let go of everything. */
  stop(): void;
  /** Build the shaders again, for this level and the rock and rift styles picked now. */
  setLevel(l: Level): void;
  setSound(on: boolean): void;
}

export type MakeLook = (app: AppContext, mem: Memory, level: Level, sound: boolean) => Look;
