/**
 * Fades between the campaign's screens (#299): the run map, a battle, the debrief and the picks.
 * A dark veil over the whole UI fades in, the screens swap while it is opaque, then it fades out.
 * The veil takes taps while it shows, so a button can't fire twice mid-fade.
 * With reduced motion the swap happens at once.
 */
import { stillMotion } from './motion';

/** How long each kind of change takes, in ms: the veil coming in, then going out. */
export interface FadeTimes {
  out: number;
  in: number;
}

export const FADE = {
  /** The march has played; the battle fades up slower, so the field reads as a new place. */
  battle: { out: 350, in: 500 },
  /** The battle's end has had its victory pause: a slower close, then the debrief. */
  debrief: { out: 500, in: 350 },
  /** Between the run's own screens: debrief, picks, map, hub. */
  screen: { out: 180, in: 260 },
} as const satisfies Record<string, FadeTimes>;

/** The parts of the veil element the fader touches; a plain object in tests. */
export interface Veil {
  style: { opacity: string; transition: string; pointerEvents: string; visibility: string };
}

export class Fader {
  private pending: (() => void) | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly veil: Veil,
    private readonly still: () => boolean = stillMotion,
  ) {
    this.rest();
  }

  /** True while the veil is up or going down. */
  get busy(): boolean {
    return this.timer !== undefined;
  }

  /** How long the next fade-in takes, ms: 0 with reduced motion. Screens that animate on arrival wait this long. */
  arrival(t: FadeTimes = FADE.screen): number {
    return this.still() ? 0 : t.in;
  }

  /**
   * Fade out, run `swap` under the veil, fade back in, then `then`. A new call while one is running
   * runs that call's swap at once (each swap runs exactly once) and drops its `then`.
   */
  through(swap: () => void, t: FadeTimes = FADE.screen, then?: () => void): void {
    this.flush();
    if (this.still()) {
      this.rest();
      swap();
      then?.();
      return;
    }
    this.pending = swap;
    this.set('1', t.out, true);
    this.timer = setTimeout(() => {
      this.pending = null;
      try {
        swap();
      } finally {
        // Never leave the screen dark, even if the swap failed.
        this.set('0', t.in, true);
        this.timer = setTimeout(() => {
          this.timer = undefined;
          this.rest();
          then?.();
        }, t.in);
      }
    }, t.out);
  }

  /** Finish a fade now: a swap still waiting runs, and the veil goes. */
  private flush(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    const p = this.pending;
    this.pending = null;
    if (!p) return;
    // A failed swap must not abort the new fade and leave the veil up.
    try {
      p();
    } catch (err) {
      console.error('fade swap failed', err);
    }
  }

  private rest(): void {
    this.set('0', 0, false);
  }

  private set(opacity: string, ms: number, on: boolean): void {
    const s = this.veil.style;
    s.transition = ms ? `opacity ${ms}ms ease-in-out` : 'none';
    s.opacity = opacity;
    s.pointerEvents = on ? 'auto' : 'none';
    s.visibility = on ? 'visible' : 'hidden';
  }
}
