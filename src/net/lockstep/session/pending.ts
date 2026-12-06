import type { Command } from '../../../sim/commands';

export interface Pending {
  cmd: Command;
  issuedAt: number;
  sentAt: number;
  resends: number;
  /** the tick a turn put it on, once seen */
  tick: number;
}

/**
 * Our orders sent but not yet run, by seq (#159, split out in #348). An order
 * unseen in any turn is resent with the same seq (the sequencer drops dupes)
 * until it lands or runs out of tries.
 */
export class PendingOrders {
  private readonly map = new Map<number, Pending>();

  get size(): number {
    return this.map.size;
  }

  has(seq: number): boolean {
    return this.map.has(seq);
  }

  /** An order just sent. */
  add(seq: number, cmd: Command, now: number): void {
    this.map.set(seq, { cmd, issuedAt: now, sentAt: now, resends: 0, tick: -1 });
  }

  /** An order to send again at the next resend check, as if never sent (a fork lost it, #166). */
  requeue(seq: number, cmd: Command, issuedAt: number): void {
    this.map.set(seq, { cmd, issuedAt, sentAt: -Infinity, resends: 0, tick: -1 });
  }

  /** Turns from `next` on were never confirmed (#166): orders they carried are unlanded, and those go again at once. */
  unland(next: number): void {
    for (const p of this.map.values()) {
      if (p.tick >= next) p.tick = -1;
      if (p.tick < 0) {
        p.sentAt = -Infinity;
        p.resends = 0;
      }
    }
  }

  /** Order `seq` showed up in turn `tick`: it, the first time it does; otherwise undefined. */
  land(seq: number, tick: number): Pending | undefined {
    const p = this.map.get(seq);
    if (!p || p.tick >= 0) return undefined;
    p.tick = tick;
    return p;
  }

  /** Order `seq` ran: no longer pending. */
  take(seq: number): Pending | undefined {
    const p = this.map.get(seq);
    if (p) this.map.delete(seq);
    return p;
  }

  /**
   * Orders unseen in any turn for `late` ms since last sent go again, in the
   * order they were added. One resent `maxResends` times already is given up as lost
   * (the sequencer refused it: throttled, or our seat isn't ours right now).
   */
  resend(now: number, late: number, maxResends: number, send: (seq: number, cmd: Command) => void, lost: (seq: number) => void): void {
    for (const [s, p] of this.map) {
      if (p.tick >= 0 || now - p.sentAt < late) continue;
      if (p.resends >= maxResends) {
        this.map.delete(s);
        lost(s);
        continue;
      }
      p.resends++;
      p.sentAt = now;
      send(s, p.cmd);
    }
  }
}
