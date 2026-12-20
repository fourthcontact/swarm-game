import type { Command } from '../../sim/commands';
import type { Hint, StepCtx, Step, Mission } from './types';

const NO_COMMANDS: readonly Command[] = [];

/** Advances through one mission's steps as the match plays. */
export class MissionRun {
  step = 0;
  /** where in the order log the current step began (#115) */
  since = 0;
  /** the player pressed Next on a tour step */
  private acked = false;
  /** step-entry commands waiting to be issued */
  private queue: Command[] = [];
  private entered = -1;
  /** the step context, refilled on each ctx() call rather than spread anew (#313) */
  private readonly cx: StepCtx = { w: null!, human: -1, log: [], since: 0 };
  constructor(
    readonly mission: Mission,
    readonly index: number,
  ) {}

  /** Commands the current step wants issued when it begins (once). */
  take(c: StepCtx): readonly Command[] {
    if (this.entered !== this.step && !this.complete) {
      this.entered = this.step;
      this.queue.push(...(this.mission.steps[this.step].enter?.(c) ?? []));
    }
    // Most frames have nothing queued: hand back one shared empty list (#313).
    if (!this.queue.length) return NO_COMMANDS;
    const out = this.queue;
    this.queue = [];
    return out;
  }

  get complete(): boolean {
    return this.step >= this.mission.steps.length;
  }

  get current(): Step | null {
    return this.mission.steps[this.step] ?? null;
  }

  /**
   * The context for the current step: orders since it began. One shared
   * object, refilled each call: read it, don't keep it.
   */
  ctx(c: StepCtx): StepCtx {
    const x = this.cx;
    x.w = c.w;
    x.human = c.human;
    x.log = c.log;
    x.since = this.since;
    x.looks = c.looks;
    return x;
  }

  /** Next, on a tour step. */
  ack(): void {
    if (this.current?.next) this.acked = true;
  }

  /** Has the player done their part, so the step now waits on the world? */
  waiting(c: StepCtx): boolean {
    return !!this.current?.wait?.when(this.ctx(c));
  }

  /** The coach's line while waiting (null when not). */
  waitText(c: StepCtx): Hint | null {
    const w = this.current?.wait;
    if (!w || !this.waiting(c)) return null;
    return typeof w.text === 'function' ? w.text(this.ctx(c)) : w.text;
  }

  /** Check the current step (and any that are already satisfied). True if it moved on. */
  update(c: StepCtx): boolean {
    const before = this.step;
    while (!this.complete) {
      const s = this.mission.steps[this.step];
      if (!(s.next ? this.acked : s.done(this.ctx(c)))) break;
      this.step++;
      this.acked = false;
      this.since = c.log.length;
    }
    return this.step !== before;
  }
}
