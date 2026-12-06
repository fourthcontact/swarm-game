// What the runner does besides closing turns (#190): take over as host when
// the host left, publish the ranking, and early on hand the match to a
// better-placed player.
import { netNote, short } from '../lockstep/netlog';
import type { MatchCtx } from './context';
import { handOff, rttTo } from './election';
import { BEAT_MS, BYE_WAIT_MS, LINKS_MS, OWNER_QUIET_AFTER_END_MS, OWNER_QUIET_MS, RANK_MS, rankByLinks, runnerScore, SETTLE_MS, SETTLE_TRY_MS, SETTLE_WAIT_MS, worthMoving, type RttOf } from './ranking';
import type { MatchPeer } from './types';

/** The round trip between two seats (#190): the larger of what either end measured lately. */
function rttBetween(c: MatchCtx, a: number, b: number, now: number): number | undefined {
  const one = (from: number, to: number): number | undefined => {
    if (from === c.mySeat) {
      const peer = c.peers.find((p) => p.seat === to)?.peer;
      return peer ? rttTo(c, peer) : undefined;
    }
    const r = c.reports.get(from);
    return r && now - r.at <= LINKS_MS * 3 ? r.rtt.get(to) : undefined;
  };
  const x = one(a, b), y = one(b, a);
  return x === undefined ? y : y === undefined ? x : Math.max(x, y);
}

/** The players still here (us included), ranked by measured links (#190). */
function measuredRank(c: MatchCtx, now: number): { order: number[]; live: MatchPeer[] } {
  const live = c.peers.filter((p) => p.peer === c.self || !c.gone.has(p.peer));
  const order = rankByLinks(live, (a, b) => rttBetween(c, a, b, now), c.rank, c.pin);
  // the ones gone keep their place after, in case they're back
  for (const s of c.rank ?? []) if (!order.includes(s)) order.push(s);
  return { order, live };
}

/**
 * Runner (#190): take over as host when the host left; publish the
 * ranking when it changes (looked at every RANK_MS); and, a few seconds
 * after taking over, hand the sequencer to a better-placed player.
 */
export function runnerChores(c: MatchCtx, now: number): void {
  const seq = c.seq_;
  if (!seq) return;
  const why = c.owner !== c.mySeat ? hostLeft(c, now) : null;
  if (why) {
    netNote(`== taking over as host: seat ${c.owner} ${why}${c.session.world.over ? ', after the end' : ''}`);
    // ours at once (a halted or paused match closes no turns: someone must be able to resume it); the rest hear it in the log
    seq.addCtrl({ k: 'owner', seat: c.mySeat });
    c.setOwner(c.mySeat);
  }
  if (now - c.rankAt >= RANK_MS) publishRank(c, now);
  if (c.settleAt >= 0 && now >= c.settleAt) settle(c, now);
}

/**
 * Whether the host is gone (#190), and how, for the net log: its
 * connection dropped, or it has been silent a while with its page shown
 * (frozen, or a link the transport never reports down): OWNER_QUIET_MS,
 * or OWNER_QUIET_AFTER_END_MS once the match is decided (#233). A hidden
 * host stays host. Null while it's host.
 */
function hostLeft(c: MatchCtx, now: number): string | null {
  const host = c.peers.find((p) => p.seat === c.owner);
  if (!host) return 'nobody holds the seat';
  if (host.peer === c.self) return null;
  const who = short(host.peer);
  if (c.gone.has(host.peer)) return now - (c.goneAt.get(host.peer) ?? now) >= BYE_WAIT_MS ? `(${who}) left` : null;
  const b = c.beats.get(host.peer);
  const quiet = c.session.world.over ? OWNER_QUIET_AFTER_END_MS : OWNER_QUIET_MS;
  return !b?.hidden && now - (b?.at ?? c.started) >= quiet ? `(${who}) went silent` : null;
}

/** Rank the players by their links and publish it if it changed (#190). */
function publishRank(c: MatchCtx, now: number): { order: number[]; live: MatchPeer[] } {
  c.rankAt = now;
  const r = measuredRank(c, now);
  // against the last one out, not yet back in a closed turn; none while no turns close (paused, halted)
  const last = c.rankSent ?? c.rank;
  const still = c.session.paused || c.session.halted >= 0;
  if (!still && (!last || r.order.length !== last.length || r.order.some((s, i) => s !== last[i]))) {
    c.rankSent = r.order;
    c.seq_?.addCtrl({ k: 'rank', seats: r.order });
  }
  return r;
}

/** Look for a better-placed runner from `at` on: a match's start, or a takeover (#190). */
export function settleFrom(c: MatchCtx, at: number): void {
  c.settleAt = at + SETTLE_MS;
  c.settleBy = at + SETTLE_WAIT_MS;
  c.settleEnd = c.settleBy + SETTLE_TRY_MS;
}

/**
 * Runner (#190): the host's choice runs the match, if they're here; else
 * the best-placed player, if it's worth the move. Once everyone's links
 * are in (or we've waited long enough); tried again while the one chosen
 * can't take it yet, until SETTLE_TRY_MS.
 */
function settle(c: MatchCtx, now: number): void {
  c.settleAt = now + BEAT_MS;
  if (now >= c.settleEnd) return void (c.settleAt = -1);
  if (c.session.halted >= 0) return;
  const others = c.peers.filter((p) => p.peer !== c.self && !c.gone.has(p.peer));
  const measured = others.every((p) => rttBetween(c, c.mySeat, p.seat, now) !== undefined && c.reports.has(p.seat));
  if (!measured && now < c.settleBy) return;
  const { order, live } = publishRank(c, now);
  const pinned = c.pin !== undefined ? live.find((p) => p.seat === c.pin) : undefined;
  let to: MatchPeer | undefined;
  if (pinned) to = pinned.peer === c.self ? undefined : pinned;
  else {
    const best = live.find((p) => p.seat === order[0]);
    const me = live.find((p) => p.peer === c.self)!;
    const rtt: RttOf = (a, b) => rttBetween(c, a, b, now);
    if (best && best.peer !== c.self && worthMoving(runnerScore(me, live, rtt), runnerScore(best, live, rtt))) to = best;
  }
  // nobody better: done. Else done once it's handed over; until then, again shortly
  if (!to || handOff(c, { to: to.peer, stay: true })) c.settleAt = -1;
}
