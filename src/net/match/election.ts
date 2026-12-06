// Choosing who runs the match (#166, #190, #193): beats and the round trips
// they measure, suspecting the runner, claims and leads, handing the
// sequencer on, and standing still when everyone is out of reach (#191).
import { limitsOf } from '../../sim/sanitize';
import { encodeMsg } from '../wire/codec';
import { MAX_TURNS_PER_MSG, type Msg } from '../wire/protocol';
import { rebuildState, Sequencer, SEQUENCER_DEFAULTS, type SequencerState } from '../lockstep/sequencer';
import { HOST_SELF } from '../transport/transport';
import { HOST_BUFFER, type MatchCtx } from './context';
import { adoptSeq, askedResync, recollect } from './desyncCollect';
import { ALIVE_MS, BEAT_MS, BYE_WAIT_MS, COLLECT_MS, epochFor, LEAD_WAIT_MS, LINKS_MS, LONELY_MS, rankOf, roundOf, SAMPLES, SILENCE_MS, THROTTLE_WINDOW_MS, THROTTLED_MS } from './ranking';
import { runnerChores, settleFrom } from './runner';
import { rebind } from './snapServe';

/** beating lately, shown, and not waiting for a snapshot: could run the sequencer */
export function canHost(c: MatchCtx, peer: string, now: number): boolean {
  const b = c.beats.get(peer);
  return !!b && now - b.at <= ALIVE_MS && !b.hidden && !b.syncing;
}

/** The first player in rank who could host now: connected, beating, shown, and with a world. */
export function successor(c: MatchCtx, now: number): string | undefined {
  return rankOf(c.peers, c.rank).find((p) => p !== c.self && !c.gone.has(p) && canHost(c, p, now));
}

/** A beat to every other player, each with its own timestamp echo (#190). */
export function beatNow(c: MatchCtx, now: number): void {
  c.beatAt = now;
  const t = Math.round(now) & 0xffff;
  for (const p of c.others()) {
    const st = c.stamps.get(p);
    const m: Msg = { k: 'beat', epoch: c.epoch, ok: !c.suspect, hidden: c.hidden, syncing: c.session.syncing, t, echo: st ? st.t : -1, held: st ? now - st.at : 0 };
    c.remote?.send(p, encodeMsg(m));
  }
}

/** Our round trip to `peer` lately, ms (#190): the median of the last few beats' echoes. */
export function rttTo(c: MatchCtx, peer: string): number | undefined {
  const s = c.samples.get(peer);
  if (!s?.length) return undefined;
  const sorted = [...s].sort((a, b) => a - b);
  return sorted[sorted.length >> 1];
}

/** Our measured round trip to each other seat's player, ms (#190). */
export function links(c: MatchCtx): Map<number, number> {
  const out = new Map<number, number>();
  for (const p of c.peers) {
    if (p.peer === c.self) continue;
    const ms = rttTo(c, p.peer);
    if (ms !== undefined) out.set(p.seat, ms);
  }
  return out;
}

/**
 * Runner, leaving on purpose (#166): hand the sequencer to the first
 * player in rank who is still here, with every turn it lacks. False when
 * there's nobody to hand it to. `to` (#190): hand it to this player, who
 * runs the match better, and stay on as a player (`stay`).
 */
export function handOff(c: MatchCtx, o: { to?: string; stay?: boolean } = {}): boolean {
  const seq = c.seq_;
  const remote = c.remote;
  if (!c.leading_ || !seq || !remote) return false;
  const now = c.clock();
  const succ = o.to ?? successor(c, now);
  const seat = succ ? c.seatOf(succ) : -1;
  if (!succ || seat < 0 || succ === c.self || c.gone.has(succ) || !canHost(c, succ, now)) return false;
  seq.sendRange(succ, seq.ackOf(succ) + 1, seq.closed);
  const epoch = epochFor(roundOf(c.epoch) + 1, seat);
  const state = JSON.stringify(seq.exportState());
  // no longer ours before it goes out: whatever answers it finds us a follower
  stepDown(c);
  // our epoch stays: if the successor has to claim instead, its claim is above ours, and we answer it with our turns
  c.leaderId = succ;
  c.heardAt.set(succ, c.clock());
  // on our way out: never suspect the successor in the moments before we go
  if (!o.stay) c.leaving = true;
  remote.send(succ, encodeMsg({ k: 'handoff', epoch, state }));
  return true;
}

/** Hand the match on, if we want out and still run it; tried again each beat while nobody can take it. */
export function tryOut(c: MatchCtx, now: number): boolean {
  if (!c.wantOut) return false;
  if (!c.leading_) return !(c.wantOut = false);
  if (now < c.wantOutTryAt) return false;
  c.wantOutTryAt = now + BEAT_MS;
  if (!handOff(c, { stay: true })) return false;
  c.wantOut = false;
  return true;
}

/** While we run the match with our page hidden (#193): ticks that come late mean the browser is starving it. */
export function watchThrottle(c: MatchCtx, now: number): void {
  const last = c.lastTickAt;
  c.lastTickAt = now;
  if (!c.hidden || !c.leading_ || last < 0 || now - last <= THROTTLED_MS) return;
  c.lateTicks = c.lateTicks.filter((t) => now - t <= THROTTLE_WINDOW_MS);
  c.lateTicks.push(now);
  if (c.lateTicks.length >= 2) c.wantOut = true;
}

/**
 * Every other player is out of reach (gone, link lost, or silent), and the
 * last of them to go out of reach dropped, rather than said goodbye or
 * went hidden: from here that's the same as our own connection dying.
 * (Players who dropped earlier, while the match went on without them,
 * don't count: their seats are handled.) For LONELY_MS, then the match
 * stands still: nobody takes over, no turns close, no seat goes to a bot,
 * and the app saves it. Anyone heard from again ends it.
 */
export function checkLonely(c: MatchCtx, now: number): void {
  // our own page hidden: we can't tell who's there (we're the one away), so nothing changes until it's shown
  if (c.hidden) return;
  const others = c.peers.filter((p) => p.peer !== c.self).map((p) => p.peer);
  let out = others.length > 0;
  let last = -Infinity;
  let dropped = false;
  for (const p of others) {
    if (!out) break;
    const b = c.beats.get(p);
    const heard = b?.at ?? c.started;
    const gone = c.gone.has(p);
    if (!gone && !c.linkLost.has(p) && now - heard <= ALIVE_MS) {
      out = false;
      break;
    }
    // when it went out of reach, and how: its link dropped, it said goodbye, or it went silent
    const lost = c.dropped.get(p);
    const at = lost ?? (gone ? (c.goneAt.get(p) ?? heard) : heard + ALIVE_MS);
    if (at < last) continue;
    last = at;
    // a page that went hidden is away, not dropped: a phone's frozen tab says nothing for a while
    dropped = !b?.hidden && (lost !== undefined || !gone);
  }
  const now_ = out && dropped;
  if (!now_) {
    c.lonelySince = -1;
    if (c.lonely_) setLonely(c, false);
    return;
  }
  if (c.lonelySince < 0) c.lonelySince = now;
  if (!c.lonely_ && now - c.lonelySince >= LONELY_MS) setLonely(c, true);
}

function setLonely(c: MatchCtx, on: boolean): void {
  c.lonely_ = on;
  c.seq_?.hold(on);
  if (on) {
    c.candidate = null;
    c.awaiting = null;
  }
  c.events.onLost?.(on);
}

export function elect(c: MatchCtx, now: number): void {
  if (!c.peers.length || c.leaving) return;
  c.epoch = Math.max(c.epoch, c.session.currentEpoch);
  if (now - c.beatAt >= BEAT_MS) beatNow(c, now);
  if (c.leading_) return runnerChores(c, now);
  // our round trips, for whoever runs the match to rank us by (#190)
  if (now - c.linksAt >= LINKS_MS && !c.gone.has(c.leaderId)) {
    c.linksAt = now;
    const rtt = [...links(c)];
    if (rtt.length) c.remote?.send(c.leaderId, encodeMsg({ k: 'links', rtt }));
    // a rejoiner beating with a world is in; until then, whoever runs the match hears again
    for (const [seat, peer] of c.rebinds) {
      const b = c.beats.get(peer);
      if (b && !b.syncing) c.rebinds.delete(seat);
      else c.remote?.send(c.leaderId, encodeMsg({ k: 'rebind', seat, peer }));
    }
  }
  // out of touch with everyone (#191), or about to be: nobody to elect with. We keep beating (above), to hear who's back
  if (c.lonelySince >= 0) return;
  if (c.candidate) {
    if (now < c.candidate.until) return;
    // a snapshot we were waiting for since claiming means our world can't be hosted from: give way
    if (c.session.syncing) c.candidate = null;
    else promote(c, c.candidate.epoch);
    return;
  }
  if (c.awaiting) {
    if (now < c.awaiting.until) return;
    c.awaiting = null; // whoever claimed never led: look again
  }
  const leader = c.leaderId;
  const heard = c.heardAt.get(leader);
  const quiet = now - (heard ?? c.started);
  const left = c.gone.has(leader) && now - (c.goneAt.get(leader) ?? now) >= BYE_WAIT_MS;
  // a player waiting for a snapshot still says whether it hears the host: it votes, but can't lead
  const suspect = !c.hidden && (left || c.linkLost.has(leader) || quiet > (heard === undefined ? c.firstWordMs : SILENCE_MS));
  if (suspect !== c.suspect) {
    c.suspect = suspect;
    beatNow(c, now);
  }
  c.setStalled(suspect);
  if (!suspect) return;
  // everyone but the host who could still take part: not gone, not hidden
  const electorate = c.others().filter((p) => p !== leader && !c.beats.get(p)?.hidden);
  const voters = [
    c.self,
    ...electorate.filter((p) => {
      const b = c.beats.get(p);
      return !!b && now - b.at <= ALIVE_MS && b.epoch === c.epoch && !b.ok;
    }),
  ];
  if (voters.length < Math.floor((electorate.length + 1) / 2) + 1) return;
  // the first-ranked voter with a world to host from takes over
  const rank = rankOf(c.peers, c.rank);
  const first = rank.find((p) => voters.includes(p) && (p === c.self ? !c.session.syncing : !c.beats.get(p)?.syncing));
  if (first !== c.self) return;
  const epoch = epochFor(roundOf(c.epoch) + 1, c.mySeat);
  c.candidate = { epoch, until: now + COLLECT_MS };
  c.broadcast({ k: 'claim', epoch, held: c.session.heldTick });
}

export function mesh(c: MatchCtx, peer: string, m: Msg, now: number): void {
  switch (m.k) {
    case 'beat': {
      c.beats.set(peer, { at: now, epoch: m.epoch, ok: m.ok, hidden: m.hidden, syncing: m.syncing });
      c.dropped.delete(peer);
      c.stamps.set(peer, { t: m.t, at: now });
      // our stamp, back: the round trip, less how long they held it (#190)
      if (m.echo >= 0) {
        const ms = ((Math.round(now) - m.echo) & 0xffff) - m.held;
        if (ms >= 0 && ms < 10_000) {
          const s = c.samples.get(peer) ?? [];
          s.push(ms);
          if (s.length > SAMPLES) s.shift();
          c.samples.set(peer, s);
        }
      }
      // a player still on an old epoch (back from a partition): tell it who hosts now
      if (c.leading_ && m.epoch < c.epoch) c.remote?.send(peer, encodeMsg({ k: 'lead', epoch: c.epoch, next: c.forkAt }));
      return;
    }
    case 'links': {
      const seat = c.seatOf(peer);
      if (c.leading_ && seat >= 0) c.reports.set(seat, { at: now, rtt: new Map(m.rtt) });
      return;
    }
    case 'ask':
      if (c.leading_ && c.seatOf(peer) === c.owner && m.what === 'resync') askedResync(c, peer);
      return;
    case 'rebind':
      if (c.leading_ && c.seatOf(peer) === c.owner && m.seat !== c.owner) rebind(c, m.seat, m.peer);
      return;
    case 'claim': {
      if (m.epoch <= c.epoch || m.epoch <= (c.candidate?.epoch ?? -1) || m.epoch <= (c.awaiting?.epoch ?? -1)) {
        if (c.leading_ && m.epoch <= c.epoch) c.remote?.send(peer, encodeMsg({ k: 'lead', epoch: c.epoch, next: c.forkAt }));
        return;
      }
      // someone ranked higher takes over: give them every closed turn we hold beyond theirs
      const log = c.leading_ && c.seq_ ? c.seq_.closedTurns() : c.session.closedTurns();
      const from = Math.max(m.held + 1, log.first);
      const turns = log.turns.slice(from - log.first);
      for (let i = 0; i < turns.length; i += MAX_TURNS_PER_MSG) {
        c.remote?.send(peer, encodeMsg({ k: 'turns', epoch: c.epoch, first: from + i, list: turns.slice(i, i + MAX_TURNS_PER_MSG) }));
      }
      if (c.leading_) {
        stepDown(c);
        // the claimant is the one to hear from now: if it never leads, it's the one suspected, not us
        c.leaderId = peer;
        c.heardAt.set(peer, now);
      }
      c.candidate = null;
      c.awaiting = { epoch: m.epoch, until: now + LEAD_WAIT_MS };
      return;
    }
    case 'lead':
      if (m.epoch <= c.epoch && !(c.awaiting && m.epoch >= c.awaiting.epoch)) return;
      // we claimed above it: that leader steps down when our claim reaches it, and we lead
      if (c.candidate && m.epoch < c.candidate.epoch) return;
      follow(c, peer, m.epoch, m.next);
      return;
    case 'handoff': {
      if (peer !== c.leaderId || m.epoch <= c.epoch) return;
      let state: SequencerState;
      try {
        state = JSON.parse(m.state) as SequencerState;
      } catch {
        return;
      }
      // no world to host from (rejoining, or resyncing after a fork): let it lapse; once the old host
      // is gone the others elect someone who has one
      if (c.session.syncing) return;
      // every turn it closed came first, on the same channel; if not, collect them the long way
      if (c.session.heldTick !== state.next - 1) {
        c.candidate = { epoch: m.epoch, until: now + COLLECT_MS };
        c.broadcast({ k: 'claim', epoch: m.epoch, held: c.session.heldTick });
        return;
      }
      promote(c, m.epoch, state);
      return;
    }
    default:
      return;
  }
}

/** Someone else hosts now. */
export function follow(c: MatchCtx, peer: string, epoch: number, next: number): void {
  if (c.leading_) stepDown(c);
  c.candidate = null;
  c.awaiting = null;
  c.leaderId = peer;
  c.epoch = epoch;
  c.heardAt.set(peer, c.clock());
  c.session.follow(peer, epoch, next);
  c.suspect = false;
  c.setStalled(false);
  c.events.onLeader?.(c.leaderSeat, peer);
}

/** We host now: a sequencer from the handed-over state, or rebuilt from our log. */
export function promote(c: MatchCtx, epoch: number, handed?: SequencerState): void {
  const old = c.leaderId;
  const hist = c.session.closedTurns();
  const next = hist.first + hist.turns.length;
  const seats = c.peers.map((p) => ({ seat: p.seat, team: p.team, peer: p.peer === c.self ? HOST_SELF : p.peer }));
  const state: SequencerState = handed
    ? {
        ...handed,
        epoch,
        // the old host's own seat was HOST_SELF there; ours is HOST_SELF here
        seats: handed.seats.map((r) => ({ ...r, peer: r.peer === HOST_SELF ? old : r.seat === c.mySeat ? HOST_SELF : r.peer })),
      }
    : rebuildState({ epoch, next, seats, history: hist, ctrl: c.session.closedCtrl(), opts: c.seqOpts, lat: c.session.lat, pauseMsLeft: pauseMsLeft(c) });
  const seq = new Sequencer({
    limits: limitsOf(c.session.world),
    seats: [],
    clock: c.clock,
    send: (peer, msg) => c.seqSend(peer, msg),
    opts: { ...c.seqOpts, pausers: [c.owner] },
    resume: { state, history: hist },
    epoch,
  });
  c.candidate = null;
  c.awaiting = null;
  // our own sequencer starts from the current list of players
  c.rebinds.clear();
  c.leading_ = true;
  c.leaderId = c.self;
  c.rankAt = c.clock();
  c.rankSent = null;
  // taken over by election (#190): whoever claimed first may not be the best placed (two claimed at once, or
  // rankings differed): look again a few seconds in, as at a match's start. Handed over: chosen already
  if (handed) c.settleAt = -1;
  else settleFrom(c, c.clock());
  c.epoch = epoch;
  c.forkAt = next;
  adoptSeq(c, seq);
  c.out.clear();
  // the old host's seat: away now, then the room's bot policy; unless it handed over and plays on (#190).
  // One that handed over on its way out drops off the mesh, and that's when its seat goes away
  if (old !== c.self && (!handed || c.gone.has(old))) seq.peerLost(old);
  c.session.follow(c.self, epoch, next);
  // our own turns come in-process now: no network jitter to buffer against (#198)
  c.session.setFixedBuffer(HOST_BUFFER);
  c.broadcast({ k: 'lead', epoch, next });
  if (c.heartbeat) c.startHeartbeat();
  c.suspect = false;
  c.setStalled(false);
  if (c.session.halted >= 0) recollect(c, c.session.halted);
  c.events.onLeader?.(c.mySeat, c.self);
}

/**
 * What's left of each seat's pause allowance, as the old host last said
 * while it counted down (#166). The pause still running (if any) has spent
 * more since.
 */
function pauseMsLeft(c: MatchCtx): Map<number, number> {
  const resumeMs = { ...SEQUENCER_DEFAULTS, ...c.seqOpts }.resumeMs;
  const now = c.clock();
  const left = new Map<number, number>();
  for (const [seat, s] of c.session.pauseSeen) {
    const spent = seat === c.session.pausedSeat ? now - s.at : 0;
    left.set(seat, Math.max(0, s.auto - resumeMs - spent));
  }
  return left;
}

/** We no longer host. */
export function stepDown(c: MatchCtx): void {
  c.leading_ = false;
  c.seq_ = null;
  // turns come over the network again: measure the buffer from their jitter
  c.session.setFixedBuffer(null);
  c.collect = null;
  c.resyncAsked = false;
  c.snapWait.clear();
  c.beat?.terminate();
  c.beat = null;
}
