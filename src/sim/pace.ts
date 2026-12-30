// The slower pace for Tactical (the `pace` rule, a playtest key): time to form
// a plan and carry it out. It isn't a slower clock: dots walk slower, nests make
// them slower and take longer to capture, and energy comes slower, each by its
// own share. Fights run a little slower too. Bots gather in the open before they strike
// and rest between strikes. Late in the match most of that gives way so it ends.
// Every number is here (PACE env option in probes) and is a proposal until the
// owner has played it.
// Reached through playtest.ts, and loaded with the other playtest rules' code.
import { TICK_HZ } from './constants';
import { turning } from './facing';
import type { World } from './world';

export const PACE = {
  /** every dot moves at this share of the usual speed: 0.6 until dots were drawn at 0.38 of their size (#456), when it looked over twice as fast */
  move: 0.36,
  /** nests make dots at this share of the usual rate */
  spawn: 0.5,
  /** energy trickles in at this share of the usual rate, so powers don't outgrow the smaller armies */
  energy: 0.5,
  /**
   * a crystal charges at this share of its usual rate, as the trickle does. At the full rate, two
   * crystals paid for every power and there was nothing to choose (#456). It stays there in the
   * ending, when the trickle climbs: more from both would bring that back.
   */
  crystal: 0.5,
  /**
   * building up and repairing drawn walls costs this share of the usual energy, so a wall takes as
   * long to earn as at the usual pace (a ring of 12 Shields: 18 energy, 40 s of the trickle).
   * Bots still wait for the full WALL_BOT.energy before they draw one: that knob isn't scaled
   */
  wall: 0.5,
  /**
   * dots, turrets, the Colossus and dots breaking walls deal this share of their usual damage a
   * second, so fights last 1 / `fight` as long. Powers (Nova, Barrage) and rifts hit as usual.
   */
  fight: 0.7,
  /** taking, draining and repairing a nest by standing on it runs at this share of the usual speed. Nests are a few seconds apart, so this and not walking sets how fast the map is claimed */
  capture: 0.12,
  /**
   * Spears turn `turn` degrees a second and shoot only what is within `front` degrees of where they point
   * (facing.ts, #456). Dots walk at 0.36 but shoot at 0.7, so Spears shot about twice as long before anyone
   * reached them, and beat their counters: Swarmer-leaning armies won 12% against Spear-leaning ones, and 36%
   * with this. `turn: 0`: they shoot any way at once
   */
  spear: { turn: 90, front: 8 },
  /** Other proposals for the same thing, all off. Probes and ?spears set these; none is approved */
  trial: {
    /**
     * Charge: a dot of a kind marked in `kinds` (Swarmer, Shield, Spear, Raider) that has an enemy in sight and is
     * on its way to it runs at `speed` times the pace of the fight (`fight`), not of the march. 0: off
     */
    charge: { speed: 0, kinds: [1, 0, 0, 1] },
    /** what Spears deal, shot and splash */
    dps: 1,
    /** what their splash deals, on top of `dps`: 0.667 makes the usual 0.3 of the shot 0.2 */
    splash: 1,
    /** the second dot a splash hits takes this share of the first's */
    fade: 1,
    /** a Spear with an enemy in reach aims this long (s) before its first shot */
    aim: 0,
    /** ...and this long once the ending is complete, as dots walk faster by then; -1: the same all match */
    aimLate: -1,
  },
  /** the comeback rules start to fade at `start` and are gone `ramp` later (s); 300 and 180 without the pace */
  escalation: { start: 600, ramp: 180 },
  /**
   * The ending (s): over this window capture speed and the bots' rests go back
   * to the usual, walking and fighting to `move` and `fight`, spawning and energy to `spawn`, and the
   * share of nests that wins falls by `share`, though never below `least`, which only one side can hold. With dots still slow, the
   * defenders refilled before a late all-in got anywhere and even matches went on.
   */
  ending: { start: 900, ramp: 300, share: 0.15, least: 0.52, move: 0.6, fight: 1, spawn: 0.75 },
  bot: {
    /**
     * Bots leave rivals' nests alone this long after GO (s), plus up to `spread` by bot. Off: it left
     * them free to claim the map and save up, then strike together (first hits of about 16 dots, 12 without it).
     */
    opening: { secs: 0, spread: 0 },
    /** after launching an attack on a rival's nest, a bot starts no other for this long (s) */
    rest: 30,
    /** ...except on a rival holding more than this many times its own nests: whoever is ahead gets no rest */
    lead: 1,
    /**
     * A side of bots gives up once its strength (its army, and what its nests make in `ahead` s) has stayed
     * under `share` of the strongest rival side's for `hold` s, from `from` s on (resign.ts). Players still
     * standing against it are asked first: they have `ask` s to answer, and an unanswered bot asks again `again` s later.
     * Of 1,384 sides this far behind in probe matches, 6 went on to win. `share: 0` turns it off.
     */
    resign: { share: 0.33, ahead: 60, hold: 60, from: 240, ask: 30, again: 90 },
    /** an attack worth `min` Swarmers or more first gathers `out` px outside the nest's ring and stands there `secs`; `most` s after the order it goes anyway */
    gather: { min: 12, out: 190, secs: 8, most: 30 },
  },
};

/** How far into the ending the match is: 0 before it, 1 once it's complete. */
function ending(w: World): number {
  const e = PACE.ending;
  return Math.max(0, Math.min(1, (w.tick / TICK_HZ - e.start) / e.ramp));
}

/** How long a bot rests after launching an attack on a rival now, in ticks. */
export const restTicks = (w: World): number => Math.round(PACE.bot.rest * TICK_HZ * (1 - ending(w)));

/** The sim's side of the hooks in playtest.ts; ai/bot/pace.ts adds the bots' and registers them. */
export const paceSim = {
  move: (w: World) => PACE.move + (PACE.ending.move - PACE.move) * ending(w),
  spawn: (w: World) => PACE.spawn + (PACE.ending.spawn - PACE.spawn) * ending(w),
  energy: (w: World) => PACE.energy + (PACE.ending.spawn - PACE.energy) * ending(w),
  crystal: () => PACE.crystal,
  wall: () => PACE.wall,
  fight: (w: World) => PACE.fight + (PACE.ending.fight - PACE.fight) * ending(w),
  trial: () => PACE.trial,
  turning: () => turning(PACE.spear.turn, PACE.spear.front),
  aim: (w: World) => PACE.trial.aim + (PACE.trial.aimLate < 0 ? 0 : (PACE.trial.aimLate - PACE.trial.aim) * ending(w)),
  capture: (w: World) => 1 - (1 - PACE.capture) * (1 - ending(w)),
  escalation: (w: World) => Math.max(0, Math.min(1, (w.tick / TICK_HZ - PACE.escalation.start) / PACE.escalation.ramp)),
  escalationAt: (k: number) => (PACE.escalation.start + PACE.escalation.ramp * k) * TICK_HZ,
  // Domination is won on key nests, on its own clock.
  winShare: (w: World, share: number) => (w.keys.length ? share : Math.max(Math.min(share, PACE.ending.least), share - PACE.ending.share * ending(w))),
};
