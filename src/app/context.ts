/**
 * What the app's flows share (#328, Phase 2 of #308). `main.ts` was one class
 * holding the campaign, the tutorial, multiplayer and the dev tools. Each flow
 * moves into `src/app/` and reaches the shell only through these two types, so
 * no flow imports `main.ts`, and #197 can load a flow with `import()`.
 *
 * A flow's hooks into the shell (the frame loop, the end screen, a match's
 * teardown) are named methods the shell calls at fixed points, so the order of
 * work in a frame is the same as before the move (#329).
 */

import type { AudioEngine } from '../audio/engine';
import type { RunState } from '../campaign/run';
import type { EndReason } from '../game/replay/recording';
import type { GameView } from '../game/view';
import type { InputController } from '../input/controller';
import type { NetMatch } from '../net/match';
import type { Camera } from '../render/camera';
import type { Renderer } from '../render/renderer';
import type { MatchSetup } from '../sim/setup';
import type { Fader } from '../ui/common/fade';
import type { Hud } from '../ui/hud';

/** The campaign run and node a battle belongs to. */
export interface RunBattle {
  state: RunState;
  node: number;
  fielded: number[];
  /** the battle's outcome is already saved to the run (#266) */
  noted?: boolean;
}

/** The app's state that more than one flow reads or changes. */
export interface AppState {
  game: GameView | null;
  hud: Hud | null;
  /** the networked match being played (#162) */
  match: NetMatch | null;
  /** the campaign run and node the current battle belongs to */
  run: RunBattle | null;
  endShown: boolean;
  /** a room's end screen while it's up, for its buttons to follow hosting (#233) */
  endEl: HTMLElement | null;
  /** an opaque modal (the run map #130, the room, the run's screens #270; see ui/common/cover.ts) hides the menu and the demo: both pause under it */
  covered: boolean;
  /** The campaign's fades between map, battle and debrief (#299): a veil over the whole page. */
  readonly fader: Fader;
}

export interface StartOpts {
  scenario?: string;
  record?: boolean;
  /** the local seat (#156), one of the setup's human factions; default: the first human */
  seat?: number;
  /** a networked match (#162), which brings its own session */
  match?: NetMatch;
  goal?: boolean;
  /** a quick match's difficulty, so "New map" rolls another one */
  quick?: number | null;
}

/** What a flow may ask of the shell. */
export interface AppContext {
  readonly state: AppState;
  readonly sfx: AudioEngine;
  readonly input: InputController;
  readonly camera: Camera;
  readonly renderer: Renderer;
  /** the page's UI layer, over the canvas */
  readonly ui: HTMLDivElement;
  setModal(m: HTMLElement | null): void;
  setScreen(s: HTMLElement | null): void;
  showMenu(): void;
  /** `prevEnd`: how the match this one replaces ended, for its recording */
  startGame(setup: MatchSetup, opts?: StartOpts, prevEnd?: EndReason): void;
  endGame(reason?: EndReason): void;
}
