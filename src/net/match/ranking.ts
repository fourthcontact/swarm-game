// Who runs the match, and the election's timing (#190, split out in #346):
// pure functions of the players and their measured links.
import type { MatchPeer } from './types';

/** players beat to each other this often */
export const BEAT_MS = 500;

/**
 * A tick this late while our page is hidden (#193): the browser is starving
 * the page (the heartbeat beats every CLOCK_MS). Twice within
 * THROTTLE_WINDOW_MS while we run the match, and we hand it on.
 */
export const THROTTLED_MS = 250;
/** …late ticks within this many ms */
export const THROTTLE_WINDOW_MS = 5000;

/** a player beat within this is alive */
export const ALIVE_MS = 2000;
/** no word from the host this long: suspect it */
export const SILENCE_MS = 1500;
/**
 * before the host's first word: it may still be building its world (a big
 * map, a phone), so wait longer. A host that crashed meanwhile drops off the
 * mesh, and that is suspected at once.
 */
export const START_SILENCE_MS = 10_000;
/** a claimant waits this long for the others' turns */
export const COLLECT_MS = 400;
/** after someone claims: wait this long for their `lead` before looking again */
export const LEAD_WAIT_MS = 1000;
/** the host said goodbye: its handoff may still be on its way (another channel) */
export const BYE_WAIT_MS = 150;
/**
 * Out of touch with every other player this long, at least one of them
 * dropped (#191): the match stands still and is saved. Long enough for a
 * handover or a blip to pass.
 */
export const LONELY_MS = 3000;

/** players report their round trips to the runner this often (#190) */
export const LINKS_MS = 2000;
/** the runner publishes a new ranking at most this often (#190) */
export const RANK_MS = 10_000;
/** how far into a match the runner looks for a better-placed player (#190) */
export const SETTLE_MS = 3000;
/** …and how long it waits for everyone's measurements before deciding without them */
export const SETTLE_WAIT_MS = 8000;
/** …and how long after that it keeps trying to hand over, when the one it chose can't take it yet (hidden, syncing) */
export const SETTLE_TRY_MS = 30_000;
/**
 * The host silent this long, page not hidden (a frozen tab, a link the
 * transport never reports down): whoever runs the match becomes host (#190)
 */
export const OWNER_QUIET_MS = 5000;
/**
 * …once the match is decided (#233): a host on the end screen may sit in a
 * throttled window, and nothing hurries. Still finite, so a host that froze
 * for good (a sleeping laptop) doesn't keep everyone from the lobby.
 */
export const OWNER_QUIET_AFTER_END_MS = 60_000;
/** a better runner must beat the current one's worst round trip by this much, ms, and by RANK_GAIN of it (#190) */
export const RANK_MARGIN_MS = 20;
export const RANK_GAIN = 0.15;
/** scores within about this of each other count as a tie, ms (#190): measurement noise never reorders the ranking */
export const RANK_STEP_MS = 25;
/** a desync report with no agreed world to resync from */
/** what an unmeasured link counts as, ms (#190) */
export const UNKNOWN_MS = 1000;
/** what a phone, and a link on mobile data, add to a runner's score, ms (#190) */
export const MOBILE_MS = 60;
export const CELL_MS = 60;
/** round-trip samples kept per link (#190) */
export const SAMPLES = 8;

/**
 * Who takes over first. With a published ranking (#190): its order, seats
 * it doesn't name after; without: desktop before phone, then seat order.
 */
export function rankOf(peers: readonly MatchPeer[], order?: readonly number[] | null): string[] {
  const at = (s: number) => {
    const i = order ? order.indexOf(s) : -1;
    return i < 0 ? Infinity : i;
  };
  return [...peers].sort((a, b) => at(a.seat) - at(b.seat) || Number(a.mobile) - Number(b.mobile) || a.seat - b.seat).map((p) => p.peer);
}

/** A round-trip table between seats (#190): undefined where nobody measured. */
export type RttOf = (a: number, b: number) => number | undefined;

/** A would-be runner's score (#190), ms: the worst round trip it would give anyone, plus what a phone or mobile data costs. Lower is better. */
export function runnerScore(p: MatchPeer, peers: readonly MatchPeer[], rtt: RttOf): number {
  let worst = 0;
  for (const q of peers) if (q.seat !== p.seat) worst = Math.max(worst, rtt(p.seat, q.seat) ?? UNKNOWN_MS);
  return worst + (p.mobile ? MOBILE_MS : 0) + (p.cell ? CELL_MS : 0);
}

/**
 * The ranking by measured links (#190): seats, best runner first. It starts
 * from `prev` (then the default order), and a player moves ahead of one
 * before it only when it scores at least RANK_STEP_MS better, so
 * near-equal links never reorder it. A `pin` goes first.
 */
export function rankByLinks(peers: readonly MatchPeer[], rtt: RttOf, prev: readonly number[] | null, pin?: number): number[] {
  const order = rankOf(peers, prev).map((peer) => peers.find((p) => p.peer === peer)!.seat);
  const score = new Map(peers.map((p) => [p.seat, runnerScore(p, peers, rtt)]));
  // a bubble sort that swaps only on a clear gain: each swap removes an inversion of the scores, so it ends
  for (let swapped = true; swapped; ) {
    swapped = false;
    for (let i = 0; i + 1 < order.length; i++) {
      if (order[i] === pin) continue;
      const a = order[i], b = order[i + 1];
      if (b === pin || score.get(a)! - score.get(b)! >= RANK_STEP_MS) {
        order[i] = b;
        order[i + 1] = a;
        swapped = true;
      }
    }
  }
  return order;
}

/** Whether `to` would run the match enough better than `from` to move it (#190). */
export function worthMoving(from: number, to: number, margin = RANK_MARGIN_MS, gain = RANK_GAIN): boolean {
  return from - to >= Math.max(margin, from * gain);
}

/** Epochs per takeover round: one per seat (#190), 16 since seats reach 12 (#389). */
export const EPOCH_SEATS = 16;

/**
 * Epoch for a takeover: the round, then the claimant's seat (#190), so two
 * claimants never share one, even when they ranked each other differently;
 * the highest epoch always wins.
 */
export function epochFor(round: number, seat: number): number {
  return round * EPOCH_SEATS + (EPOCH_SEATS - 1 - Math.min(EPOCH_SEATS - 1, seat));
}

/** The takeover round an epoch belongs to. */
export const roundOf = (epoch: number) => Math.floor(epoch / EPOCH_SEATS);
