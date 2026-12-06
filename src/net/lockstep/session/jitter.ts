import { DT } from '../../../sim/constants';
import type { NetSessionOptions } from '.';

const DT_MS = DT * 1000;

/** The options the jitter buffer reads. It shares the session's object: `setFixed` writes `fixedBuffer` into it. */
export type JitterOptions = Pick<NetSessionOptions, 'minBuffer' | 'maxBuffer' | 'marginMs' | 'fixedBuffer' | 'jitterWindow' | 'lowerMs'>;

/**
 * The buffer, in ticks, that covers the p95 of these arrival offsets plus
 * `marginMs` (#198), before clamping. An offset is a turn's arrival time
 * minus its tick's nominal time; only their spread counts.
 */
export function jitterTicks(offsets: readonly number[], marginMs: number): number {
  let min = Infinity;
  for (const v of offsets) if (v < min) min = v;
  const j = offsets.map((v) => v - min).sort((a, b) => a - b);
  const p95 = j[Math.min(j.length - 1, Math.floor(j.length * 0.95))];
  return Math.ceil((p95 + marginMs) / DT_MS - 1e-9);
}

/**
 * A session's jitter buffer (#159, split out in #348): turn arrival offsets,
 * the buffer target they give, and a histogram of buffered-turn counts.
 */
export class Jitter {
  /** the buffer target in ticks */
  target: number;
  /** buffered-turn counts seen at each update, 0..maxBuffer*4 (the last bucket is "more") */
  readonly hist: number[];
  private offsets: number[] = [];
  private lowerAt = 0;
  private retargetAt = -Infinity;

  constructor(private readonly opts: JitterOptions) {
    this.target = opts.fixedBuffer ?? this.clamp(opts.minBuffer);
    this.hist = new Array(opts.maxBuffer * 4 + 1).fill(0);
  }

  clamp(v: number): number {
    return Math.min(this.opts.maxBuffer, Math.max(this.opts.minBuffer, v));
  }

  /** Turn `tick` came at `now`. A resume restarts the clock, so the old timing says nothing. */
  arrived(tick: number, now: number, resumed: boolean): void {
    if (resumed) this.offsets.length = 0;
    this.offsets.push(now - tick * DT_MS);
    if (this.offsets.length > this.opts.jitterWindow) this.offsets.shift();
  }

  /** Forget the timing seen so far (a new host, a resync). */
  clear(): void {
    this.offsets.length = 0;
  }

  record(buffered: number): void {
    this.hist[Math.min(buffered, this.hist.length - 1)]++;
  }

  /** A fixed target (`ticks`), or `null`: measured from jitter, starting afresh (#166, #198). */
  setFixed(ticks: number | null): void {
    if (ticks === null) {
      delete this.opts.fixedBuffer;
      this.offsets.length = 0;
      this.target = Math.max(this.target, this.clamp(this.opts.minBuffer));
    } else {
      this.opts.fixedBuffer = ticks;
      this.target = ticks;
    }
  }

  /** The buffer target from the p95 of recent arrival jitter: up at once, down a tick per lowerMs. */
  retarget(now: number): void {
    if (this.opts.fixedBuffer !== undefined) return;
    const o = this.offsets;
    if (o.length < 10 || now - this.retargetAt < 250) return;
    this.retargetAt = now;
    const want = this.clamp(jitterTicks(o, this.opts.marginMs));
    if (want > this.target) {
      this.target = want;
      this.lowerAt = now;
    } else if (want < this.target && now - this.lowerAt >= this.opts.lowerMs) {
      this.target--;
      this.lowerAt = now;
    }
  }
}
