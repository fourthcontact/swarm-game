import type { Ctrl, Entry, LatRow, SeatBot, SeatState, Turn } from '../../wire/protocol';

/**
 * A Sequencer's options and its state as it hands over (#166), split out of
 * the Sequencer in #348: what a successor carries on from, `rebuildState` to
 * build it from the turn log alone, and `oddOnes` to judge a hash round.
 */

export interface SequencerOptions {
  /**
   * minimum delay in ticks, for every seat including the host's: one tick
   * (#198), so an order runs in the turn after the one open when it came
   */
  dMin: number;
  /**
   * most delay in ticks a seat is ever given: 1 s, enough to even out a
   * 300 ms friend on a lossy link (whose jitter buffer runs ~8 ticks)
   */
  dMax: number;
  /** D moves one tick at most this often */
  dStepMs: number;
  /**
   * most a seat is held back to even out PvP delays, ms (#198): fair for
   * ordinary differences, but a laggy player can't make everyone's game slow
   */
  holdMaxMs: number;
  /** commands per seat: bucket size and refill per second */
  burst: number;
  refill: number;
  /** silence before a seat is away, and away time before its bot takes over */
  awayMs: number;
  botMs: number;
  /** the bot a dropped seat gets */
  seatBot: SeatBot;
  /** pauses each seat may call, and their total length */
  pauses: number;
  pauseMs: number;
  /** the seats that may pause and resume the match (null: every human seat); a networked match passes only the host's (#162) */
  pausers: number[] | null;
  /** countdown between a resume and the next turn: everyone sees it, so nobody is caught mid-click (2 s since #198) */
  resumeMs: number;
  /** how often clients hear `status` while paused */
  statusMs: number;
  /** hash reports for a tick are compared at the latest this many ticks later */
  hashTicks: number;
  /** how often everyone hears the latency table (`lat`, #161) */
  latMs: number;
  /** stop the match at the first hash mismatch, until resumed or resynced (#165) */
  haltOnDesync: boolean;
  /** closed turns held for resends and a successor, at least (#316); up to twice this between trims */
  keepTurns: number;
}

/**
 * Closed turns a sequencer or a session holds (#316): five minutes. Resends
 * and a successor only ever need the last few seconds; the whole match's
 * record is the session's `log` and `ctrlLog` (docs/net-history.md).
 */
export const KEEP_TURNS = 5 * 60 * 30;

export const SEQUENCER_DEFAULTS: SequencerOptions = {
  dMin: 1,
  dMax: 30,
  dStepMs: 500,
  holdMaxMs: 100,
  burst: 60,
  refill: 30,
  awayMs: 5000,
  botMs: 60000,
  seatBot: { difficulty: 0, personality: 'expander' },
  pauses: 3,
  pauseMs: 120000,
  pausers: null,
  resumeMs: 2000,
  statusMs: 1000,
  hashTicks: 300,
  latMs: 2000,
  haltOnDesync: true,
  keepTurns: KEEP_TURNS,
};

/** A human seat in the match, and the peer that plays it (null: nobody yet). */
export interface SeatConfig {
  seat: number;
  team: number;
  peer: string | null;
}

/** How far back `seen` remembers a seat's seqs. */
export const SEQ_WINDOW = 512;
export interface SeatRec {
  seat: number;
  team: number;
  peer: string | null;
  state: SeatState;
  /** ms since the peer was last heard / since the seat went away (aged on export) */
  heardAt: number;
  awayAt: number;
  highSeq: number;
  seen: number[];
  tokens: number;
  tokensAt: number;
  /** current delay, and when it last moved */
  d: number;
  dAt: number;
  lastExec: number;
  /** what the client last reported */
  rtt: number;
  buffer: number;
  ackTick: number;
  pausesLeft: number;
  pauseMsLeft: number;
}

/** Everything a successor needs to carry on (#166). Times are ages in ms, not clock readings. */
export interface SequencerState {
  epoch: number;
  /** the next turn to close */
  next: number;
  pending: [number, Entry[]][];
  ctrlNext: Ctrl[];
  seats: SeatRec[];
  /** resumeIn -1: not resuming yet; after ≥ 0: the turn carrying the pause hasn't closed yet */
  pause: { by: number; since: number; resumeIn: number; after: number } | null;
}

/**
 * A successor's state built from the turn log alone (#166), when the old
 * sequencer vanished without handing over: what it knew that matters can be
 * read back from the closed turns.
 *
 * - Each seat's seen seqs (the dedupe window) come from its entries, so a
 *   resent order that already landed isn't run twice.
 * - Seat states and a pause or halt come from the control entries; pauses
 *   called count against their allowance. Those come from `ctrl`, the whole
 *   match's, when given: `history` holds only recent turns (#316).
 * - A seat with no order in `history` starts its dedupe window empty: its
 *   client numbers on above its own old seqs, and a resend is never older
 *   than a few seconds.
 * - Orders the old sequencer took but hadn't closed are gone: their clients
 *   see them unlanded and resend them.
 */
export function rebuildState(o: {
  epoch: number;
  /** the first turn the successor closes */
  next: number;
  /** every human seat, with the peer that plays it (HOST_SELF for the successor's own) */
  seats: SeatConfig[];
  history: { first: number; turns: Turn[] };
  /** every control entry since the match started, up to the last closed turn (default: those in `history`) */
  ctrl?: readonly { tick: number; ctrl: Ctrl }[];
  opts?: Partial<SequencerOptions>;
  /** the latest latency table, for each seat's round trip */
  lat?: LatRow[];
  /** what's left of each seat's pause allowance, as last heard (default: all of it) */
  pauseMsLeft?: ReadonlyMap<number, number>;
}): SequencerState {
  const opts = { ...SEQUENCER_DEFAULTS, ...o.opts };
  const high = new Map<number, number>();
  const seqs = new Map<number, number[]>();
  const state = new Map<number, SeatState>();
  const pausesUsed = new Map<number, number>();
  let pause: SequencerState['pause'] = null;
  const lastTick = o.history.first + o.history.turns.length - 1;
  const ctrl: { tick: number; ctrl: Ctrl }[] = o.ctrl ? o.ctrl.filter((c) => c.tick <= lastTick) : [];
  o.history.turns.forEach((turn, i) => {
    const tick = o.history.first + i;
    for (const e of turn.entries) {
      high.set(e.seat, Math.max(high.get(e.seat) ?? 0, e.seq));
      (seqs.get(e.seat) ?? seqs.set(e.seat, []).get(e.seat)!).push(e.seq);
    }
    if (!o.ctrl) for (const c of turn.ctrl ?? []) ctrl.push({ tick, ctrl: c });
  });
  for (const { tick, ctrl: c } of ctrl) {
    if (c.k === 'seat') state.set(c.seat, c.state);
    else if (c.k === 'pause') {
      pausesUsed.set(c.seat, (pausesUsed.get(c.seat) ?? 0) + 1);
      pause = { by: c.seat, since: 0, resumeIn: -1, after: tick === lastTick ? -1 : tick };
    } else if (c.k === 'resume') pause = null;
    // a halt holds only if nothing closed after it (a resumed halt has no entry of its own)
    else if (c.k === 'desync') pause = tick === lastTick ? { by: -1, since: 0, resumeIn: -1, after: -1 } : pause;
  }
  // a pause whose turn closed with more after it was resumed (or the log would end there)
  if (pause && (pause as { after: number }).after >= 0) pause = null;
  return {
    epoch: o.epoch,
    next: o.next,
    pending: [],
    ctrlNext: [],
    pause,
    seats: o.seats.map((c) => {
      const h = high.get(c.seat) ?? 0;
      const rtt = o.lat?.find((r) => r.seat === c.seat)?.rtt ?? 0;
      return {
        seat: c.seat,
        team: c.team,
        peer: c.peer,
        state: state.get(c.seat) ?? 'human',
        heardAt: 0,
        awayAt: 0,
        highSeq: h,
        seen: (seqs.get(c.seat) ?? []).filter((s) => s > h - SEQ_WINDOW),
        tokens: opts.burst,
        tokensAt: 0,
        d: opts.dMin,
        dAt: 0,
        lastExec: o.next - 1,
        rtt,
        buffer: 0,
        ackTick: o.next - 1,
        pausesLeft: Math.max(0, opts.pauses - (pausesUsed.get(c.seat) ?? 0)),
        pauseMsLeft: Math.min(opts.pauseMs, o.pauseMsLeft?.get(c.seat) ?? opts.pauseMs),
      };
    }),
  };
}

/**
 * The seats outside the majority's hash (#165): every seat when no hash is
 * held by more seats than any other (with two seats there never is a
 * majority), none when they all agree.
 */
export function oddOnes(hashes: ReadonlyMap<number, number>): number[] {
  const counts = new Map<number, number>();
  for (const h of hashes.values()) counts.set(h, (counts.get(h) ?? 0) + 1);
  if (counts.size <= 1) return [];
  const top = Math.max(...counts.values());
  const tops = [...counts].filter(([, n]) => n === top);
  return (tops.length === 1 ? [...hashes].filter(([, h]) => h !== tops[0][0]).map(([s]) => s) : [...hashes.keys()]).sort((a, b) => a - b);
}
