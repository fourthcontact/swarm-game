// What a bot's think steps share (#344): the one scratch buffer for spatial
// queries, and the state of one think, built by `assess` and filled in as the
// steps run in order.
import type { Nest } from '../../world';
import type { Mouth } from '../chokes';

/** Query results for every step and every bot. Each use reads it right after its own query. */
export const scratch: number[] = [];

export interface ThinkCtx {
  me: number;
  myTeam: number;
  /** idle units: arrived at their order point and not fighting */
  idle: number[];
  /** all of this bot's units */
  total: number;
  /** hostile and friendly strength around each nest, by nest id */
  hostile: number[];
  friendly: number[];
  /** nests this bot owns */
  mine: Nest[];
  /** each nest's mouths, on maps with walls for a bot that plays chokes */
  mouths: Mouth[][] | null;
  /** idle units some step has already given an order or kept back */
  used: Set<number>;
  /** the `count` nearest unused idle units within `maxDist` of a point, marked used */
  take: (cx: number, cy: number, count: number, maxDist: number) => number[];
  /** order units onto a nest */
  send: (slots: number[], nest: Nest) => void;
  /** the citadel a warlord holds (#100), set by `defend` */
  cit: Nest | null;
  /** any owned nest has enemies near it, set by `defend` */
  threatened: boolean;
  /** home: the middle of this bot's nests (or idle units), set by `attack` */
  hx: number;
  hy: number;
  /** the opening (everyone expands first), set by `attack` */
  opening: boolean;
  /** units kept home, and those kept at the citadel, set by `attack` */
  reserve: number;
  guard: number;
  /** Domination (#401): the key nest to break an enemy's hold at (-1: none) and how urgently, 0–1, set by `contestKeys` */
  keyFocus: number;
  keyUrgency: number;
  /** Warp (#407): this think already opened a gate */
  warped: boolean;
  /** allies' Danger flags this think heeds (#451), and the dots it kept at its nests by them, set by `heedDanger` */
  danger: DangerSpot[];
  guarded: number;
}

/** An ally's Danger flag (#451): where it is, and the enemy strength within `FLAG_BOT.dangerNear` of it. */
export interface DangerSpot {
  x: number;
  y: number;
  h: number;
}
