// What NetMatch's parts share (#346): one peer's view of the match (who
// plays, who runs it, who hosts), the election's state, the desync
// collection's, and the plumbing every part sends through. `NetMatch` in
// `index.ts` owns one and coordinates; `election.ts`, `runner.ts`,
// `desyncCollect.ts` and `snapServe.ts` work on it.
import { encodeMsg } from '../wire/codec';
import type { DesyncReport } from '../lockstep/desync';
import type { NetSession } from '../lockstep/session';
import { netNote, short } from '../lockstep/netlog';
import type { Msg } from '../wire/protocol';
import type { Sequencer, SequencerOptions } from '../lockstep/sequencer';
import { canGzip, SnapAssembler } from '../wire/snapwire';
import { HOST_SELF, type Transport } from '../transport/transport';
import { SILENCE_MS, START_SILENCE_MS } from './ranking';
import type { MatchPeer, NetMatchEvents } from './types';

/**
 * The host's own session holds one turn (#198): its turns come in-process,
 * with no network jitter, so it never needs more; with none, its steps fall
 * out of phase with the turn clock and stutter.
 */
export const HOST_BUFFER = 1;
/**
 * The heartbeat that closes turns while hosting, ms (#198): often enough
 * that a turn goes out within a few ms of its time, even when frames are
 * slow; a beat with nothing due costs next to nothing.
 */
export const CLOCK_MS = 8;

/** A desync's worlds being gathered (#165). */
export interface Collect {
  tick: number;
  /** whose worlds we wait for */
  seats: number[];
  hashes: Map<number, number>;
  odd: number[];
  /** no hashes came with it (a halt we inherited), so read them off the worlds */
  derive: boolean;
  got: Map<number, Uint8Array>;
  until: number;
}

/** What `NetMatch`'s constructor takes (`create`, `local`). */
export interface MatchInit {
  session: (port: Transport) => NetSession;
  remote: Transport | null;
  seat: number;
  peers: MatchPeer[];
  leader: string;
  clock: () => number;
  cleanup: () => void;
  clockSync?: () => void;
  heartbeat?: boolean;
  seq?: Partial<SequencerOptions>;
  gzip?: boolean;
  resume?: boolean;
  owner?: number;
  ownerPeer?: string;
  pin?: number;
}

export class MatchCtx {
  /** set by NetMatch once the port it talks through exists */
  session!: NetSession;
  /** what the session talks through: to our own sequencer while we host, else to the host */
  port!: Transport;
  events: NetMatchEvents = {};
  seq_: Sequencer | null = null;
  beat: Worker | null = null;
  /** the first sequencer, made on the first update or heartbeat (see `NetMatch.tick`) */
  makeSeq: (() => Sequencer) | null = null;
  /** NetMatch's tick: the heartbeat's, and a rebind's before the first sequencer */
  tick: () => void = () => undefined;
  readonly heartbeat: boolean;
  readonly clockSync: (() => void) | null;
  readonly cleanup: () => void;
  readonly clock: () => number;

  // ---- the room's match (remote null: `local`)
  readonly remote: Transport | null;
  readonly self: string;
  readonly mySeat: number;
  peers: MatchPeer[];
  leaderId: string;
  leading_ = false;
  epoch = 0;
  /** the first tick this peer's own sequencer closed: the fork point it leads from */
  forkAt = 1;
  readonly seqOpts: Partial<SequencerOptions>;
  readonly gzip: boolean;

  // ---- choosing a host (#166)
  readonly started: number;
  /** how long the host may say nothing before its first word: long at a match's start, normal when rejoining one under way */
  readonly firstWordMs: number;
  heardAt = new Map<string, number>();
  beats = new Map<string, { at: number; epoch: number; ok: boolean; hidden: boolean; syncing: boolean }>();
  gone = new Set<string>();
  goneAt = new Map<string, number>();
  linkLost = new Set<string>();
  /** peers whose link dropped (not a goodbye), and when, until we hear from them again (#191) */
  dropped = new Map<string, number>();
  /** out of touch with everyone since (#191); -1: not */
  lonelySince = -1;
  lonely_ = false;
  botMs = 0;
  beatAt = -Infinity;
  suspect = false;
  stalled = false;
  hidden = false;
  /**
   * A phone (#193): hand the sequencer on as soon as our page is hidden, as
   * it freezes there. Any other page hands it on once its ticks show the
   * browser starving it.
   */
  handOffWhenHidden = false;
  /** we run the match and want to hand it on (hidden on a phone, throttled, about to be frozen; #193) */
  wantOut = false;
  wantOutTryAt = -Infinity;
  lastTickAt = -1;
  /** late ticks while hidden and running the match (#193) */
  lateTicks: number[] = [];
  candidate: { epoch: number; until: number } | null = null;
  awaiting: { epoch: number; until: number } | null = null;
  /** we handed hosting on and are about to leave: no more say in who hosts */
  leaving = false;

  // ---- roles and links (#190)
  /** the match's host: pause, restart, end, the room */
  owner: number;
  /** the seat the host chose to run the match (absent: Auto) */
  readonly pin: number | undefined;
  /** the latest published ranking: seats, best runner first (null: none yet) */
  rank: number[] | null = null;
  /** each peer's last beat stamp, and when it came */
  stamps = new Map<string, { t: number; at: number }>();
  /** round-trip samples to each peer, ms, newest last */
  samples = new Map<string, number[]>();
  linksAt = -Infinity;
  /** runner: each seat's reported round trips to the others*/
  reports = new Map<number, { at: number; rtt: Map<number, number> }>();
  rankAt = -Infinity;
  /** runner: the last ranking we put in the log */
  rankSent: number[] | null = null;
  /** runner, at the start: when to look for a better-placed runner (-1: done), and the latest we wait for everyone's links */
  settleAt = -1;
  settleBy = -1;
  settleEnd = -1;
  /** runner: the host asked for a resync before the desync report was ready (#190) */
  resyncAsked = false;
  /** host: the match's host by peer, until the list of players has them (#190) */
  ownerPeer: string | null = null;
  /** host: rejoiners' new connections, told to whoever runs the match until they're in (#190) */
  rebinds = new Map<number, string>();
  /** runner: rejoiners who asked for a snapshot before the host told us their new connection (#190) */
  snapWait = new Set<string>();

  // ---- desyncs (#165)
  readonly snaps: SnapAssembler;
  reported = new Map<number, [number, number][]>();
  collect: Collect | null = null;
  report: DesyncReport | null = null;
  /** seats already marked spectating (#183) */
  out = new Set<number>();

  constructor(o: MatchInit) {
    this.remote = o.remote;
    const ownerPeer = o.ownerPeer ?? o.leader;
    this.owner = o.owner ?? (ownerPeer === o.remote?.self ? o.seat : (o.peers.find((p) => p.peer === ownerPeer)?.seat ?? -1));
    // not in the list yet: found once it is
    if (this.owner < 0 && o.ownerPeer) this.ownerPeer = o.ownerPeer;
    this.pin = o.pin;
    this.firstWordMs = o.resume ? SILENCE_MS : START_SILENCE_MS;
    this.self = o.remote?.self ?? '';
    this.mySeat = o.seat;
    this.peers = o.peers;
    this.leaderId = o.leader;
    this.clock = o.clock;
    this.cleanup = o.cleanup;
    this.clockSync = o.clockSync ?? null;
    this.heartbeat = o.heartbeat ?? false;
    this.seqOpts = o.seq ?? {};
    this.gzip = o.gzip ?? canGzip;
    this.started = this.clock();
    this.snaps = new SnapAssembler(this.clock);
  }

  /**
   * We're the match's host (#190): ours are pause, restart, end and the
   * room, wherever the sequencer runs. A `?lag=` match is always ours.
   */
  get host(): boolean {
    return this.remote === null || this.owner === this.mySeat;
  }

  /** the seat whose player hosts now */
  get leaderSeat(): number {
    return this.peers.find((p) => p.peer === this.leaderId)?.seat ?? -1;
  }

  /** From our sequencer: to our own session in-process, or to a player. */
  seqSend(peer: string, msg: Msg): void {
    if (peer === HOST_SELF) this.port.onMessage?.(this.self, encodeMsg(msg));
    else this.remote?.send(peer, encodeMsg(msg));
  }

  seatOf(peer: string): number {
    return this.peers.find((p) => p.peer === peer)?.seat ?? -1;
  }

  /** every other player still connected */
  others(): string[] {
    return this.peers.map((p) => p.peer).filter((p) => p !== this.self && !this.gone.has(p));
  }

  broadcast(m: Msg): void {
    const bytes = encodeMsg(m);
    for (const p of this.others()) this.remote?.send(p, bytes);
  }

  setStalled(on: boolean): void {
    if (on === this.stalled) return;
    this.stalled = on;
    this.events.onStall?.(on);
  }

  /** The match has a new host (#190): only they may pause now. */
  setOwner(seat: number): void {
    if (seat === this.owner) return;
    this.owner = seat;
    this.seq_?.setPausers([seat]);
    const peer = this.peers.find((p) => p.seat === seat)?.peer ?? '';
    netNote(`== the host is seat ${seat} (${short(peer)}) now${this.session.world.over ? ', after the end' : ''}`);
    this.events.onOwner?.(seat, peer);
  }

  startHeartbeat(): void {
    if (this.beat || typeof Worker === 'undefined' || typeof Blob === 'undefined') return;
    try {
      const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${CLOCK_MS});`], { type: 'text/javascript' }));
      this.beat = new Worker(url);
      URL.revokeObjectURL(url);
      this.beat.onmessage = () => this.tick();
    } catch {
      this.beat = null; // no workers here: the frame loop alone drives it
    }
  }

  stopHeartbeat(): void {
    this.beat?.terminate();
    this.beat = null;
  }
}
