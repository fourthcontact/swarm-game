// A rejoining player (#164, #190): their new connection, told to whoever
// runs the match, and the world they start from.
import { serializeWorld } from '../../sim/snapshot';
import { encodeMsg } from '../wire/codec';
import { chunkSnap, packSnap, settle, type SnapMeta } from '../wire/snapwire';
import type { MatchCtx } from './context';

/**
 * Host: a player came back on a new connection (a reload, #164): their
 * seat now answers to `peer`. When someone else runs the match, they're
 * told (#190).
 */
export function rebind(c: MatchCtx, seat: number, peer: string): void {
  c.peers = c.peers.map((p) => (p.seat === seat ? { ...p, peer } : p));
  if (c.leading_ || !c.remote) {
    if (!c.seq_ && c.makeSeq) c.tick();
    if (c.seq_?.seatOfPeer(peer) !== seat) {
      c.seq_?.bindPeer(seat, peer);
      restate(c);
    }
    // their snapshot request may have beaten the host's word here (another channel)
    if (c.snapWait.delete(peer)) serveSnap(c, peer, 0);
  } else if (c.host) {
    // said again until they're in: whoever runs the match may go before it hears (they reloaded, or handed over)
    c.rebinds.set(seat, peer);
    c.remote.send(c.leaderId, encodeMsg({ k: 'rebind', seat, peer }));
  }
}

/**
 * Runner (#190): who hosts and the ranking, in the log again, for a
 * player whose world came from a snapshot taken after they were (a
 * rejoin, a fork healed): they'd never see them otherwise.
 */
export function restate(c: MatchCtx): void {
  const seq = c.seq_;
  if (!seq) return;
  if (c.rank) seq.addCtrl({ k: 'rank', seats: c.rank.slice() });
  if (c.owner >= 0) seq.addCtrl({ k: 'owner', seat: c.owner });
}

/** A rejoining or forked player's world: ours, which every client agrees on up to its tick, then the closed turns after it. */
export function serveSnap(c: MatchCtx, peer: string, tick: number): void {
  const seq = c.seq_;
  const seat = seq?.seatOfPeer(peer) ?? -1;
  if (!seq || tick !== 0) return;
  // a rejoiner the host hasn't told us about yet (#190): served once it does
  if (seat < 0) return void (c.remote && c.snapWait.add(peer));
  restate(c);
  const w = c.session.world;
  // after the end our world stays put while turns close (#233): the ones after it may be out of the window (#316)
  const next = Math.max(w.tick + 1, seq.oldest);
  const meta: SnapMeta = { tick: w.tick, pausedBy: c.session.pausedSeat, seqBase: seq.seatSeq(seat), ...(next > w.tick + 1 ? { next } : {}) };
  settle(
    packSnap(meta, serializeWorld(w), c.gzip),
    (packed) => {
      for (const ch of chunkSnap(meta.tick, packed)) c.seqSend(peer, ch);
      seq.sendRange(peer, next, seq.closed);
    },
    () => undefined,
  );
}
