// The match's public shapes (#346): its events, config, players and save.
import type { MatchSetup } from '../../sim/setup';
import type { DesyncReport } from '../lockstep/desync';
import type { NetSessionOptions, SessionSave } from '../lockstep/session';
import type { SequencerOptions } from '../lockstep/sequencer';

export interface NetMatchEvents {
  /** a seat went away, was taken by a bot, or came back */
  onSeat?: (seat: number, state: 'human' | 'away' | 'bot') => void;
  /** the host paused or resumed */
  onPause?: (paused: boolean) => void;
  /** another player runs the match now (#166): the seat they play, and their peer id (ours when it's us) */
  onLeader?: (seat: number, peer: string) => void;
  /** the match has a new host (#190: the old one left): their seat, and their peer id (ours when it's us) */
  onOwner?: (seat: number, peer: string) => void;
  /** no word from the host for a while (#166): the match waits while a new one is found; false when it goes on */
  onStall?: (stalled: boolean) => void;
  /** players' worlds stopped matching at `tick` (#165): the match halted for everyone */
  onDesync?: (tick: number) => void;
  /** host: what it found once every world came in (or the wait ran out) */
  onDesyncReport?: (report: DesyncReport) => void;
  /** guests: the host's word on it, the first field that differs */
  onDesyncNote?: (tick: number, text: string) => void;
  /**
   * We lost touch with every other player, and at least one of them dropped
   * rather than left (#191): the match stands still here, to be saved; false
   * when someone is back
   */
  onLost?: (lost: boolean) => void;
}

/** What a match picks up from after everyone lost touch (#191): `NetMatch.resume`. */
export interface MatchResume extends SessionSave {
  setup: MatchSetup;
  seat: number;
  /** every human seat, and the peer that played it then */
  peers: MatchPeer[];
  /** the epoch the match was on: a resumed one runs above it */
  epoch: number;
  /** a dropped seat's idle time before its Easy bot, ms */
  botMs: number;
}

/** A human seat in the match, and the peer that plays it. */
export interface MatchPeer {
  seat: number;
  team: number;
  peer: string;
  mobile: boolean;
  /** on mobile data, where the browser says (#190) */
  cell?: boolean;
}

export interface MatchConfig {
  setup: MatchSetup;
  /** our seat */
  seat: number;
  /** every human seat (ours included) */
  peers: MatchPeer[];
  /** the peer running the sequencer now (ours: we host) */
  leader: string;
  /** a dropped seat's idle time before its Easy bot, ms (#164) */
  botMs?: number;
  clock?: () => number;
  seq?: Partial<SequencerOptions>;
  net?: Partial<NetSessionOptions>;
  /** run the sequencer off a worker heartbeat while hosting (default true; off in tests) */
  heartbeat?: boolean;
  /** gzip the snapshots we send (default: where the browser can) */
  gzip?: boolean;
  /** rejoining a match under way (#164) */
  resume?: boolean;
  /** the match's host: pause, restart, end (#190). Default: the leader's seat */
  owner?: number;
  /** …or by peer, when the list of players doesn't have them yet (a rejoin before the lobby came in) */
  ownerPeer?: string;
  /** "Runs the match" (#190): the seat the host chose to run it; absent: Auto, by measured links */
  runnerSeat?: number;
}
