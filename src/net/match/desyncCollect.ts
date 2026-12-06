// After a desync (#165): gather every player's world at the tick it
// happened, find what differs, tell everyone, and resync from the majority's
// world when the host asks.
import { decodeSnap, hashBytes, restoreWorld } from '../../sim/snapshot';
import { encodeMsg } from '../wire/codec';
import { analyzeDesync } from '../lockstep/desync';
import type { Msg } from '../wire/protocol';
import { oddOnes, type Sequencer } from '../lockstep/sequencer';
import { chunkSnap, packSnap, settle, unpackSnap } from '../wire/snapwire';
import { HOST_SELF } from '../transport/transport';
import type { MatchCtx } from './context';

/** a desync report with no agreed world to resync from */
const NO_WORLD = 'no world to compare with came in';

/** Run the match with this sequencer: keep the hashes it hears, and collect the worlds when it halts. */
export function adoptSeq(c: MatchCtx, seq: Sequencer): void {
  c.seq_ = seq;
  seq.onHashes = (tick, hs) => {
    for (const [s, h] of hs) {
      const rows = c.reported.get(s) ?? [];
      rows.push([tick, h]);
      if (rows.length > 600) rows.shift();
      c.reported.set(s, rows);
    }
  };
  seq.onDesync = (tick, hashes, odd) => startCollect(c, tick, hashes, odd);
}

/**
 * Host, after a desync (#165): send everyone the majority's world at the
 * tick it happened, have every client re-run its turns since on it, and
 * resume. False when there's no agreed world to send.
 */
export function resync(c: MatchCtx): boolean {
  const r = c.report;
  const seq = c.seq_;
  if (!r || r.ref < 0 || !seq) return false;
  const bytes = r.snaps.get(r.ref)!;
  const meta = { tick: r.tick, pausedBy: -1, seqBase: 0, resync: true };
  // everyone else first, then ourselves; then watch for the next mismatch, and resume
  for (const s of Object.keys(r.hashes).map(Number)) {
    const peer = seq.peerOfSeat(s);
    if (!peer || peer === HOST_SELF) continue;
    settle(packSnap(meta, bytes, c.gzip), (packed) => chunkSnap(r.tick, packed).forEach((ch) => c.seqSend(peer, ch)), () => undefined);
  }
  c.session.adopt(restoreWorld(c.session.setup, decodeSnap(bytes)), meta, { restep: true });
  seq.clearDesync();
  c.report = null;
  // on the host's behalf: the host may be someone else (#190), and only the host's seat may resume
  seq.resume();
  return true;
}

/**
 * Halted by a desync the host before us found (#166): its report didn't
 * come with hosting, so look again from everyone's kept worlds at that
 * tick; then we can resync or resume from here.
 */
export function recollect(c: MatchCtx, tick: number): void {
  const seats = c.peers.filter((p) => p.peer === c.self || !c.gone.has(p.peer)).map((p) => p.seat);
  startCollect(c, tick, new Map(), [], seats);
}

function startCollect(c: MatchCtx, tick: number, hashes: Map<number, number>, odd: number[], seats = [...hashes.keys()]): void {
  const col = { tick, seats, hashes, odd, derive: !hashes.size, got: new Map<number, Uint8Array>(), until: c.clock() + 5000 };
  c.collect = col;
  const own = c.session.keptSnap(tick);
  if (own) col.got.set(c.mySeat, own);
  for (const s of seats) {
    const peer = c.seq_?.peerOfSeat(s);
    if (peer && peer !== HOST_SELF) c.seqSend(peer, { k: 'snapreq', tick });
  }
  checkCollect(c);
}

/** A piece of a player's world, sent for the desync we're collecting. */
export function snapIn(c: MatchCtx, peer: string, msg: Extract<Msg, { k: 'snap' }>): void {
  const whole = c.snaps.add(peer, msg);
  const col = c.collect;
  if (!whole || !col || msg.tick !== col.tick) return;
  const seat = c.seq_?.seatOfPeer(peer) ?? -1;
  settle(
    unpackSnap(whole),
    (s) => {
      if (c.collect !== col || seat < 0) return;
      col.got.set(seat, s.world);
      checkCollect(c);
    },
    () => undefined,
  );
}

/** Every world in, or the wait ran out: the report, to us and to everyone. */
export function checkCollect(c: MatchCtx): void {
  const col = c.collect;
  if (!col) return;
  if (!col.seats.every((s) => col.got.has(s)) && c.clock() < col.until) return;
  c.collect = null;
  if (col.derive) {
    // each world's hash is the hash of its bytes; the odd ones out are those outside the largest group
    for (const [s, b] of col.got) col.hashes.set(s, hashBytes(b));
    col.odd.push(...oddOnes(col.hashes));
  }
  const report = analyzeDesync(col.tick, col.hashes, col.odd, col.got, c.mySeat);
  c.report = report;
  c.events.onDesyncReport?.(report);
  const text = report.first ?? (report.ref < 0 ? NO_WORLD : 'no field differs (only the hash)');
  for (const s of col.seats) {
    const peer = c.seq_?.peerOfSeat(s);
    if (peer && peer !== HOST_SELF) c.seqSend(peer, { k: 'desync', tick: col.tick, text });
  }
  // the host asked while we were still collecting (#190)
  if (c.resyncAsked) {
    const host = c.peers.find((p) => p.seat === c.owner)?.peer;
    if (host) askedResync(c, host);
  }
}

/**
 * Runner: the host asked for a resync (#190). Done now if we can; if the
 * report is still coming, once it's in; if there's no agreed world, the
 * host is told why (on its card), and can resume instead.
 */
export function askedResync(c: MatchCtx, host: string): void {
  c.resyncAsked = false;
  if (resync(c)) return;
  const r = c.report;
  if (!r && c.collect) c.resyncAsked = true;
  // no agreed world: say so. No report and nothing halted: a second ask after the first one worked
  else if (host !== c.self && (r || c.session.halted >= 0)) {
    const tick = r?.tick ?? c.session.halted;
    c.remote?.send(host, encodeMsg({ k: 'desync', tick, text: r ? NO_WORLD : 'nothing to resync from' }));
  }
}
