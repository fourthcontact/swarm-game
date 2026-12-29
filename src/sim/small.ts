import { registerSmall } from './rules';

/** The small scale's shares of the usual sizes (the `small` rule, #456). An order onto a crystal or a drop goes to its middle then (zoneAt in commands.ts). */
export const SMALL = {
  /** the distance dots keep from each other */
  spacing: 0.45,
  /** how fast dots walk in Hold the line, which has no slower pace: PACE.move has its own share of this */
  walk: 0.6,
  /** how far dots shoot, and Spears, whose reach is their strength: with equal cuts Raiders beat them */
  range: 0.65,
  spear: 0.85,
  /** the least a guard behind a drawn wall reaches */
  guard: 0.5,
  /** how far turrets and a Bastion's armor reach */
  turret: 0.7,
  /** the zone to stand on */
  crystal: 0.6,
  drop: 0.6,
  /** how far drawn walls keep from nests; a segment's length and thickness, and the guards' rows behind it */
  clear: 0.5,
  wall: 0.65,
  /** how far from a nest's middle its first dots, its guards and new dots stand */
  home: 0.7,
  /** Convert's machine, and how far out it stands */
  machine: 0.5,
  /** their radius */
  nova: 0.6,
  barrage: 0.6,
  /** how far from a nest a Barrage may land */
  launch: 0.5625,
  /** how far it jumps: it loses the least, as nests are a longer way apart at this scale */
  blink: 0.8,
  /** a map gate's ring, and how far from a nest a cast one stands; and a cast one's ring */
  warp: 0.6,
  gate: 0.5,
};

registerSmall(SMALL);
