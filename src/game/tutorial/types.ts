import type { MatchSetup } from '../../sim/setup';
import type { World } from '../../sim/world';
import type { DemoAction } from '../../ui/menu/demo';
import type { Command } from '../../sim/commands';
import type { TimedCommand } from '../session';


/** HUD actions a mission can hide to keep the lesson focused. */
export type Lock = 'surge' | 'nova' | 'upgrade' | 'fortify' | 'barrage' | 'blink' | 'lockdown';

/** A line of coach text, for mouse and for touch. */
export type Hint = { desktop: string; mobile: string };

export interface StepCtx {
  w: World;
  human: number;
  /** the player's orders so far */
  log: readonly TimedCommand[];
  /** where in `log` the current step began (#115): orders after it are this step's */
  since?: number;
  /** times the player looked at an attack alert (#523): the jump key, or a tap on a marker */
  looks?: number;
}

export interface Step {
  /** what to do now; mobile mode gets touch wording */
  text: { desktop: string; mobile: string };
  done: (c: StepCtx) => boolean;
  /** nests to pulse while this step is active */
  highlight?: (c: StepCtx) => number[];
  /** a ghost cursor acting the step out on the map (world coordinates) */
  demo?: (c: StepCtx) => DemoAction[];
  /** a HUD element to make glow (a selector inside the HUD), for steps about the HUD */
  pulse?: string;
  /** a live line under the instruction (a countdown, say) */
  status?: (c: StepCtx) => string | null;
  /** commands issued (as the player) when the step begins: summon its swarm, say */
  enter?: (c: StepCtx) => Command[];
  /**
   * Once you've done your part and the step waits on the world (#115): what
   * the coach says instead of the action hint ("your dots are on their way").
   */
  wait?: { text: Hint | ((c: StepCtx) => Hint); when: (c: StepCtx) => boolean };
  /** a tour step (#115): the game holds and the coach shows Next; `MissionRun.ack` moves on */
  next?: true;
  /** a HUD element brought to the middle of the screen, enlarged, while the step lasts (it goes home after) */
  spotlight?: string;
  /**
   * Where the camera goes when the step begins (#218): a world point, and how
   * far in (a multiple of the whole-map zoom; default as it is). Null shows the whole map; undefined leaves it be.
   */
  focus?: (c: StepCtx) => { x: number; y: number; zoom?: number } | null | undefined;
}

export interface Mission {
  id: string;
  title: string;
  /** one line for the briefing: what this mission teaches */
  teaches: string;
  /** debrief bullets */
  learned: string[];
  setup: () => MatchSetup;
  locked: Lock[];
  /** a real match (#147): the graduation 1v1. It can't be skipped, and finishing it graduates you */
  real?: true;
  /** dots move and capture faster than in a match, to save time on the basics (#207); the briefing says so */
  brisk?: true;
  /** hold the game for a few seconds whenever the instruction changes, so it can be read first */
  readPause?: boolean;
  steps: Step[];
}
