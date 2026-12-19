/**
 * The coach's side of a match (#17, #115, #218): steps a tutorial mission or
 * battle briefing, holds the game for reading, moves the camera to each step
 * and pulses the nests it is about. Split out of gameView.ts in #338.
 */
import { WHITE } from '../../content/factions';
import type { World } from '../../sim/world';
import type { Session } from '../session';
import type { Hint, MissionRun, StepCtx } from '../tutorial';
import type { Services } from './index';

/** Seconds the game holds when a tutorial instruction changes (missions with readPause). */
export const READ_PAUSE = 10;

export class Coach {
  /** reading pause: when it ends and began (seconds); see READ_PAUSE */
  readUntil = 0;
  readFrom = 0;
  /** the coach's waiting line this frame (#115), read by the HUD and the demo */
  waitHint: Hint | null = null;
  /** 0..1 of the reading pause left, for the coach's bar */
  readLeft = 0;
  /** the step whose camera focus was last applied */
  private focusStep = -1;
  private highlightAt = 0;
  /** the step the reading pause is for */
  private readStep = -1;
  /** orders issued when the reading pause began: one more ends it (#115) */
  private readIssued = 0;
  /** orders you gave while the game was held, still waiting when the pause began */
  private readHeld = false;
  // Per-frame scratch, reused so a frame allocates nothing for these (#313).
  private readonly stepBase: StepCtx = { w: null!, human: -1, log: [] };

  constructor(
    private readonly s: Pick<Services, 'camera' | 'rings' | 'sfx'>,
    private readonly session: Session,
    /** alert jumps so far (#523), for the step that teaches them */
    private readonly looks: () => number = () => 0,
  ) {}

  /**
   * Advance the run's steps, pulse the nests the current step is about.
   * True once the run is complete: the caller ends it.
   */
  update(m: MissionRun, w: World, human: number, time: number): boolean {
    const base = this.stepBase;
    base.w = w;
    base.human = human;
    base.log = this.session.log;
    base.looks = this.looks();
    let entered = 0;
    const enter = () => {
      for (const c of m.take(m.ctx(base))) {
        this.session.issue(c);
        entered++;
      }
    };
    enter();
    if (m.update(base)) {
      const c = this.s.camera;
      this.s.sfx.levelUp(c.cx, c.cy, true);
      // The new step's own commands (a summoned swarm) go out now, before its reading pause starts.
      entered = 0;
      enter();
    }
    if (m.complete) return true;
    // Hold the game briefly on each new instruction, so it can be read before things move.
    if (m.mission.readPause && this.readStep !== m.step) {
      this.readStep = m.step;
      this.readFrom = time;
      this.readUntil = time + READ_PAUSE;
      // The step's own commands don't count; orders you gave while held already do.
      this.readIssued = this.session.issued;
      this.readHeld = this.session.queued > entered;
    }
    // Your first order ends the pause and goes through (#115): no hint asks for what you can't do yet.
    if (this.readUntil > time && this.pendingOrders()) this.skipRead();
    // A tour step holds the game until Next.
    this.session.held = time < this.readUntil || !!m.current?.next;
    this.readLeft = this.session.held ? (this.readUntil - time) / READ_PAUSE : 0;
    this.waitHint = m.waitText(base);
    // After waitText: ctx() refills one shared object, so take it last (#313).
    const ctx = m.ctx(base);
    if (this.focusStep !== m.step) {
      this.focusStep = m.step;
      const f = m.current?.focus?.(ctx);
      const cam = this.s.camera;
      if (f === null) cam.fit();
      else if (f) cam.focus(f.x, f.y, f.zoom ? cam.fitZoom * f.zoom : cam.zoom);
      // Rings on the step's nests right away, not up to a second later.
      this.highlightAt = 0;
    }
    if (time - this.highlightAt < 1.1) return false;
    this.highlightAt = time;
    for (const id of m.current?.highlight?.(ctx) ?? []) {
      const n = w.nests[id];
      if (n) this.s.rings.add({ x: n.x, y: n.y, r0: n.r * 1.3, r1: n.r * 2.6, dur: 0.9, c: WHITE, thick: 3 });
    }
    return false;
  }

  /** Has the player given an order during the reading pause (still queued, or logged)? */
  private pendingOrders(): boolean {
    return this.readHeld || this.session.issued > this.readIssued;
  }

  /** End the reading pause now (the coach's Go button). */
  skipRead(): void {
    this.readUntil = 0;
    this.readLeft = 0;
    this.session.held = false;
  }

  /** A run ended: nothing held, nothing to say, and the next run's first step gets its camera. */
  end(): void {
    this.focusStep = -1;
    this.readUntil = 0;
    this.readLeft = 0;
    this.waitHint = null;
    this.session.held = false;
  }
}
