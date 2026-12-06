import { limitsOf } from '../../sim/sanitize';
import type { MatchSetup } from '../../sim/setup';
import { decodeMsg, encodeMsg, msgKind } from '../wire/codec';
import type { DesyncReport } from '../lockstep/desync';
import type { HostGo } from '../lobby';
import { NetSession, type NetSessionOptions } from '../lockstep/session';
import type { Ctrl, MsgKind } from '../wire/protocol';
import { Sequencer, type SequencerOptions } from '../lockstep/sequencer';
import { HOST_SELF, type Transport } from '../transport/transport';
import { HOST_BUFFER, MatchCtx, type MatchInit } from './context';
import { adoptSeq, checkCollect, recollect, resync, snapIn } from './desyncCollect';
import { beatNow, checkLonely, elect, handOff, links, mesh, promote, successor, tryOut, watchThrottle } from './election';
import { epochFor, rankOf, roundOf } from './ranking';
import { settleFrom } from './runner';
import { rebind, serveSnap } from './snapServe';
import type { MatchConfig, MatchPeer, MatchResume, NetMatchEvents } from './types';

export * from './ranking';
export type { MatchConfig, MatchPeer, MatchResume, NetMatchEvents } from './types';

/**
 * One networked match from this peer's side (#162): the local NetSession,
 * and while this peer hosts, the Sequencer too. The app calls `update()`
 * every frame, before the game view steps; a host also runs off a worker
 * heartbeat, so a hidden host tab keeps closing turns (browsers throttle a
 * hidden tab's own timers to 1 Hz, but not a worker's).
 *
 * Two roles (#190): the match's *host* (the room's host: pause, restart,
 * end, the room) and its *runner*, whose browser runs the sequencer. They
 * start out the same player. The runner is a performance choice: every
 * order's delay includes its sender's round trip to the runner, so a few
 * seconds in, once links are measured, the sequencer moves to the player
 * with the smallest worst round trip to the others (or the one the host
 * pinned). The host keeps its controls: its pause goes to the runner like
 * anyone's, and only its seat may pause. When the host leaves, the runner
 * becomes host.
 *
 * Running the sequencer moves (#166): when the runner leaves it hands its
 * state to a successor, and when it vanishes the players elect one, with no
 * voting round:
 *
 * - Every player beats to every other twice a second: the epoch it follows,
 *   whether it still hears the runner, whether its page is hidden, and a
 *   timestamp echo that measures the link (#190).
 * - Rank: the runner's published ranking (#190, a control entry in the turn
 *   log, so every peer ranks the same way), and before the first one,
 *   desktop before phone, then seat order.
 * - A player suspects the host after SILENCE_MS without a word from it (the
 *   host says something every second, even paused), or at once when its
 *   link drops. It claims only if a majority of the electorate (everyone
 *   but the host, minus the gone and the hidden) suspects it too, and it
 *   ranks first among them: an isolated player never takes over while the
 *   others are still reachable.
 * - The claimant collects the closed turns the others hold beyond its own,
 *   rebuilds the sequencer's state from the log, and leads from the first
 *   tick nobody holds. Epochs encode (round, seat), so no two claimants
 *   ever share one (even two that ranked differently, #190) and the highest
 *   always wins; a deposed host that hears it steps down,
 *   and a player that ran past the fork resyncs from the new host's world.
 */

/** what the host may get from a player */
const TO_SEQ = new Set<MsgKind>(['cmd', 'ack', 'ping', 'hash', 'pause', 'reclaim', 'away', 'snapreq', 'snap']);
/** players talking among themselves about who hosts (#166) */
const MESH = new Set<MsgKind>(['beat', 'claim', 'lead', 'handoff', 'links', 'ask', 'rebind']);
/**
 * what only a running sequencer sends: hearing these, and not a player's
 * beats, is what tells us the host still hosts (#166)
 */
const SEQ_OUT = new Set<MsgKind>(['turns', 'status', 'lat', 'pong', 'snap', 'snapreq', 'desync']);

export class NetMatch {
  readonly session: NetSession;
  /** what every part of the match shares (#346) */
  private readonly c: MatchCtx;

  /** Use `create`, `host`, `guest`, `resume`, or `localMatch` (`./local`). */
  constructor(o: MatchInit) {
    const c = (this.c = new MatchCtx(o));
    c.tick = () => this.tick();
    const remote = c.remote;
    c.port = {
      self: c.self,
      onMessage: null,
      onPeer: null,
      send: (peer, bytes) => {
        if (c.leading_ && peer === c.self) this.toSeq(HOST_SELF, bytes);
        else remote?.send(peer, bytes);
      },
      close: () => undefined,
    };
    this.session = c.session = o.session(c.port);
    if (remote) this.wire(remote);
    this.session.onCtrl = (_t, k: Ctrl) => {
      if (k.k === 'seat') c.events.onSeat?.(k.seat, k.state);
      else if (k.k === 'desync') {
        // a halt from the host before us reaching us now that we host: we need its report
        if (c.leading_ && c.collect?.tick !== k.tick && c.report?.tick !== k.tick) recollect(c, k.tick);
        c.events.onDesync?.(k.tick);
      } else if (k.k === 'rank') c.rank = k.seats.slice();
      else if (k.k === 'owner') c.setOwner(k.seat);
      else c.events.onPause?.(k.k === 'pause');
    };
    this.session.onDesyncNote = (t, text) => c.events.onDesyncNote?.(t, text);
  }

  /**
   * A match in a room (#162, #166): every player's side, hosting or not.
   * `leader` is whoever runs the sequencer at the start: us, when we host.
   */
  static create(remote: Transport, cfg: MatchConfig): NetMatch {
    const clock = cfg.clock ?? (() => performance.now());
    const m = new NetMatch({
      session: (port) =>
        new NetSession({ setup: cfg.setup, seat: cfg.seat, transport: port, host: cfg.leader, clock, opts: { ...cfg.net, ...(cfg.leader === remote.self ? { fixedBuffer: HOST_BUFFER } : {}) }, resume: cfg.resume }),
      remote,
      seat: cfg.seat,
      peers: cfg.peers,
      leader: cfg.leader,
      clock,
      cleanup: () => remote.close(),
      heartbeat: cfg.heartbeat !== false,
      seq: { ...(cfg.botMs ? { botMs: cfg.botMs } : {}), ...cfg.seq },
      gzip: cfg.gzip,
      resume: cfg.resume,
      owner: cfg.owner,
      ownerPeer: cfg.ownerPeer,
      pin: cfg.runnerSeat,
    });
    const c = m.c;
    c.botMs = cfg.botMs ?? 0;
    if (cfg.leader === remote.self) {
      // a few seconds in, once links are measured: is someone better placed to run it? (#190)
      if (!cfg.resume) {
        settleFrom(c, c.started);
      }
      c.leading_ = true;
      c.makeSeq = () =>
        new Sequencer({
          limits: limitsOf(m.session.world),
          seats: cfg.peers.map((p) => ({ seat: p.seat, team: p.team, peer: p.peer === remote.self ? HOST_SELF : p.peer })),
          clock,
          send: (peer, msg) => c.seqSend(peer, msg),
          // only the match's host stops it for everyone; guests' menus leave it running
          opts: { pausers: [c.owner], ...c.seqOpts },
        });
      // The sequencer is made on the first update or heartbeat, not here: its
      // turn clock starts then, once the game view is built, so the first
      // turns don't go out in a burst. The heartbeat starts now, so a host
      // that switches tabs right after Start still starts the match.
      if (c.heartbeat) c.startHeartbeat();
    }
    return m;
  }

  /** The room's host at the start (#162). */
  static host(
    remote: Transport,
    go: HostGo,
    o: { clock?: () => number; seq?: Partial<SequencerOptions>; net?: Partial<NetSessionOptions>; heartbeat?: boolean; gzip?: boolean } = {},
  ): NetMatch {
    const peers = go.seats.map((s) => ({ seat: s.seat, team: s.team, peer: s.peer ?? remote.self, mobile: s.mobile, ...(s.cell ? { cell: true } : {}) }));
    return NetMatch.create(remote, { setup: go.setup, seat: go.hostSeat, peers, leader: remote.self, botMs: go.botMs, owner: go.hostSeat, runnerSeat: go.runnerSeat, ...o });
  }

  /**
   * A match picked up from a save (#191), run from here: our world and log
   * as saved, a sequencer rebuilt from them under an epoch above the saved
   * one, and every other seat away until its player rejoins (the room's bot
   * policy meanwhile). We host it.
   */
  static resume(remote: Transport, save: MatchResume, o: { clock?: () => number; seq?: Partial<SequencerOptions>; net?: Partial<NetSessionOptions>; heartbeat?: boolean; gzip?: boolean } = {}): NetMatch {
    const old = save.peers.find((p) => p.seat === save.seat)?.peer;
    const peers = save.peers.map((p) => (p.seat === save.seat ? { ...p, peer: remote.self } : p));
    const m = NetMatch.create(remote, { setup: save.setup, seat: save.seat, peers, leader: remote.self, botMs: save.botMs, owner: save.seat, resume: true, ...o });
    const c = m.c;
    c.makeSeq = null;
    m.session.restore(save);
    // the others' old connections are gone: they come back on new ones, and nobody dropped here
    for (const p of peers) if (p.peer !== remote.self) c.gone.add(p.peer);
    if (old) c.gone.add(old);
    c.epoch = save.epoch;
    promote(c, epochFor(roundOf(save.epoch) + 1, save.seat));
    for (const p of peers) if (p.peer !== remote.self) c.seq_?.peerLost(p.peer);
    // who hosts, in the log: a rejoiner's snapshot carries it
    c.seq_?.addCtrl({ k: 'owner', seat: save.seat });
    return m;
  }

  /** A guest's side (#162). `resume`: rejoining a match under way (#164). `peers`: every human seat, to take over hosting (#166). */
  static guest(
    t: Transport,
    setup: MatchSetup,
    seat: number,
    host: string,
    o: { clock?: () => number; net?: Partial<NetSessionOptions>; seq?: Partial<SequencerOptions>; resume?: boolean; peers?: MatchPeer[]; botMs?: number; heartbeat?: boolean; gzip?: boolean; owner?: number; ownerPeer?: string; runnerSeat?: number } = {},
  ): NetMatch {
    return NetMatch.create(t, { setup, seat, peers: o.peers ?? [], leader: host, ...o });
  }

  /** `localMatch` (`./local`): the sequencer it runs, made on the first update. */
  set makeSeq(make: () => Sequencer) {
    this.c.makeSeq = make;
  }

  // ---- what the app sees ----------------------------------------------------

  /** set by the app; read by every part of the match */
  get events(): NetMatchEvents {
    return this.c.events;
  }
  set events(e: NetMatchEvents) {
    this.c.events = e;
  }

  /**
   * A phone (#193): hand the sequencer on as soon as our page is hidden, as
   * it freezes there. Any other page hands it on once its ticks show the
   * browser starving it.
   */
  get handOffWhenHidden(): boolean {
    return this.c.handOffWhenHidden;
  }
  set handOffWhenHidden(on: boolean) {
    this.c.handOffWhenHidden = on;
  }

  /**
   * We're the match's host (#190): ours are pause, restart, end and the
   * room, wherever the sequencer runs. A `?lag=` match is always ours.
   */
  get host(): boolean {
    return this.c.host;
  }

  /** We run the sequencer now (#166; a `?lag=` match always does). */
  get runner(): boolean {
    return this.c.leading_ || this.c.remote === null;
  }

  /** who runs the match now (#190): a player rejoining it talks to them */
  get runnerPeer(): string {
    return this.c.leaderId;
  }

  /** the match's host's seat (#190) */
  get ownerSeat(): number {
    return this.c.remote === null ? this.c.mySeat : this.c.owner;
  }

  /** Who'd run the match, best first (#190): the published ranking, as seats. */
  get ranking(): number[] {
    const c = this.c;
    return rankOf(c.peers, c.rank).map((peer) => c.peers.find((p) => p.peer === peer)!.seat);
  }

  /** Our measured round trip to each other seat's player, ms (#190). */
  links(): Map<number, number> {
    return links(this.c);
  }

  /** the sequencer, while we host and once the match has started */
  get seq(): Sequencer | null {
    return this.c.seq_;
  }

  /** The epoch of our claim to host while its answers come in (#166), or null. Read-only, for tests (#356). */
  get candidateEpoch(): number | null {
    return this.c.candidate?.epoch ?? null;
  }

  /** the seat whose player hosts now */
  get leaderSeat(): number {
    return this.c.leaderSeat;
  }

  /** The other players still connected (#166): who a room taken over starts with. */
  livePeers(): string[] {
    return this.c.others();
  }

  /** Who would take over hosting if we left now (#166): their seat, or -1. */
  successorSeat(): number {
    const c = this.c;
    const succ = successor(c, c.clock());
    return c.peers.find((p) => p.peer === succ)?.seat ?? -1;
  }

  /** The seats' players changed (a rejoin under a new peer id, #164): keep the election's list current. */
  updatePeers(peers: MatchPeer[]): void {
    const c = this.c;
    c.peers = peers;
    const seat = c.ownerPeer ? c.seatOf(c.ownerPeer) : -1;
    if (seat >= 0) {
      c.ownerPeer = null;
      c.setOwner(seat);
    }
  }

  /** Our page was hidden or shown (#164): our seat goes away, and we can't help elect a host meanwhile. */
  setHidden(on: boolean): void {
    const c = this.c;
    c.hidden = on;
    this.session.setHidden(on);
    if (on && c.remote) beatNow(c, c.clock());
    c.lateTicks = [];
    // a phone freezes when hidden: the match goes on with someone else running it (#193). Shown again, we stay a player
    c.wantOut = on && c.handOffWhenHidden && c.leading_;
    c.wantOutTryAt = -Infinity;
    tryOut(c, c.clock());
  }

  /**
   * The browser is about to freeze our page (#193, Page Lifecycle `freeze`):
   * whoever ranks next runs the match from here, and we stay a player.
   */
  handOffNow(): boolean {
    const c = this.c;
    if (!c.leading_) return false;
    c.wantOut = true;
    c.wantOutTryAt = -Infinity;
    return tryOut(c, c.clock());
  }

  /**
   * Host: a player came back on a new connection (a reload, #164): their
   * seat now answers to `peer`. When someone else runs the match, they're
   * told (#190).
   */
  rebind(seat: number, peer: string): void {
    rebind(this.c, seat, peer);
  }

  /**
   * Host, after a desync (#165): resync everyone from the majority's world.
   * True when it's done here; false when it's asked of whoever runs the
   * match (#190; the card goes once turns flow again), or can't be done.
   */
  requestResync(): boolean {
    const c = this.c;
    if (c.leading_ || !c.remote) return resync(c);
    if (c.host) c.remote.send(c.leaderId, encodeMsg({ k: 'ask', what: 'resync' }));
    return false;
  }

  /**
   * Runner, leaving on purpose (#166): hand the sequencer to the first
   * player in rank who is still here, with every turn it lacks. False when
   * there's nobody to hand it to. `to` (#190): hand it to this player, who
   * runs the match better, and stay on as a player (`stay`).
   */
  handOff(o: { to?: string; stay?: boolean } = {}): boolean {
    return handOff(this.c, o);
  }

  /** Host: the last desync's report, once the worlds came in (#165). */
  get desyncReport(): DesyncReport | null {
    return this.c.report;
  }

  /** Host: every hash each seat reported lately, for the report bundle. */
  reportedHashes(): Record<number, [number, number][]> {
    return Object.fromEntries(this.c.reported);
  }

  /**
   * Host, after a desync (#165): send everyone the majority's world at the
   * tick it happened, have every client re-run its turns since on it, and
   * resume. False when there's no agreed world to send.
   */
  resync(): boolean {
    return resync(this.c);
  }

  /** every frame, before the game view steps */
  update(): void {
    this.c.clockSync?.();
    this.tick();
  }

  close(): void {
    this.c.stopHeartbeat();
    this.session.dispose();
    this.c.cleanup();
  }

  /** We lost touch with every other player (#191): the match stands still here until someone is back. */
  get lonely(): boolean {
    return this.c.lonely_;
  }

  /**
   * What the match picks up from (#191), as it stands here: our world at
   * the last tick we stepped and the log up to it, who played each seat,
   * and the epoch.
   */
  exportSave(): MatchResume {
    const c = this.c;
    return { ...this.session.saveState(), setup: this.session.setup, seat: c.mySeat, peers: c.peers.map((p) => ({ ...p })), epoch: Math.max(c.epoch, this.session.currentEpoch), botMs: c.botMs };
  }

  // ---- plumbing ---------------------------------------------------------------

  /** One dispatcher owns the room's transport: the sequencer, the session and the election each get their part. */
  private wire(remote: Transport): void {
    const c = this.c;
    remote.onMessage = (peer, bytes) => {
      const k = msgKind(bytes);
      if (!k) return;
      const now = c.clock();
      if (SEQ_OUT.has(k)) c.heardAt.set(peer, now);
      if (MESH.has(k)) {
        const m = decodeMsg(bytes);
        if (m) mesh(c, peer, m, now);
        return;
      }
      if (c.leading_ && TO_SEQ.has(k)) return this.toSeq(peer, bytes);
      if (k === 'turns' && peer !== c.leaderId) {
        // turns another player forwards while we take over
        if (c.candidate) {
          const m = decodeMsg(bytes);
          if (m?.k === 'turns') this.session.absorb(m.first, m.list);
        }
        return;
      }
      c.port.onMessage?.(peer, bytes);
    };
    remote.onPeer = (peer, up) => {
      if (up) {
        c.gone.delete(peer);
        return;
      }
      c.gone.add(peer);
      c.goneAt.set(peer, c.clock());
      if (c.leading_) c.seq_?.peerLost(peer);
    };
    remote.onLink = (peer, state) => {
      if (state === 'lost') {
        c.linkLost.add(peer);
        if (!c.dropped.has(peer)) c.dropped.set(peer, c.clock());
      } else c.linkLost.delete(peer);
      if (state === 'back') c.dropped.delete(peer);
    };
  }

  /** To our sequencer: what the match answers itself (snapshots), or the sequencer's own business. */
  private toSeq(peer: string, bytes: Uint8Array): void {
    const seq = this.c.seq_;
    const m = decodeMsg(bytes);
    if (!seq || !m) return;
    if (m.k === 'snapreq') return serveSnap(this.c, peer, m.tick);
    if (m.k === 'snap') return snapIn(this.c, peer, m);
    seq.onMessage(peer, m);
  }

  /** Close any turns that are due (making the first sequencer, if this is the start), and keep an eye on the host. */
  private tick(): void {
    const c = this.c;
    if (c.remote) watchThrottle(c, c.clock());
    if (!c.seq_ && c.makeSeq && (c.leading_ || !c.remote)) {
      const seq = c.makeSeq();
      c.makeSeq = null;
      adoptSeq(c, seq);
    }
    if (c.remote) checkLonely(c, c.clock());
    c.seq_?.update();
    this.markSpectators();
    checkCollect(c);
    if (c.remote) elect(c, c.clock());
    if (c.remote) tryOut(c, c.clock());
  }

  /**
   * Host: a seat whose faction is out watches the rest (#183). Read from the
   * host's own world: every world agrees on who is eliminated, so the
   * sequencer can stay world-less.
   */
  private markSpectators(): void {
    const seq = this.c.seq_;
    if (!seq) return;
    for (const f of this.session.world.factions) {
      if (!f.eliminated || this.c.out.has(f.id) || seq.seatState(f.id) === undefined) continue;
      this.c.out.add(f.id);
      seq.setSpectating(f.id);
    }
  }
}
