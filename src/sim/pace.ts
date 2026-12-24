// The slower pace for Tactical (the `pace` rule, a playtest key): time to form
// a plan and carry it out. It isn't a slower clock. Nests take longer to take,
// bots leave players alone at first, gather in the open before they strike and
// rest between strikes, and late in the match all of that gives way so it ends.
// Walking, damage and spawning stay as they are. Every number is here (PACE env
// option in probes) and is a proposal until the owner has played it.
// Reached through playtest.ts, and loaded with the other playtest rules' code.
import { TICK_HZ } from './constants';
import type { World } from './world';

export const PACE = {
  /** taking, draining and repairing a nest by standing on it runs at this share of the usual speed */
  capture: 0.3,
  /** the comeback rules start to fade at `start` and are gone `ramp` later (s); 300 and 180 without the pace */
  escalation: { start: 600, ramp: 180 },
  /**
   * The ending (s): over this window capture speed and the bots' rests go back
   * to the usual, and the share of nests that wins falls by `share`, though
   * never below `least`, which only one side can hold. Without it a quarter of
   * matches passed 30 minutes.
   */
  ending: { start: 900, ramp: 300, share: 0.15, least: 0.52 },
  bot: {
    /** bots leave rivals' nests alone this long after GO (s), plus up to `spread` by bot, so they don't all come at once */
    opening: { secs: 180, spread: 60 },
    /** after launching an attack on a rival's nest, a bot starts no other for this long (s) */
    rest: 30,
    /** ...except on a rival holding more than this many times its own nests: whoever is ahead gets no rest */
    lead: 1,
    /** an attack of `min` dots or more first gathers `out` px outside the nest's ring and stands there `secs`; `most` s after the order it goes anyway */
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
  capture: (w: World) => 1 - (1 - PACE.capture) * (1 - ending(w)),
  escalation: (w: World) => Math.max(0, Math.min(1, (w.tick / TICK_HZ - PACE.escalation.start) / PACE.escalation.ramp)),
  escalationAt: (k: number) => (PACE.escalation.start + PACE.escalation.ramp * k) * TICK_HZ,
  // Domination is won on key nests, on its own clock.
  winShare: (w: World, share: number) => (w.keys.length ? share : Math.max(Math.min(share, PACE.ending.least), share - PACE.ending.share * ending(w))),
};
