/**
 * The perf overlay's handle in the entry chunk (#493). The overlay itself
 * (overlay.ts) is its own chunk: it loads when `?debug` or `?audiodebug` asks,
 * when `?bench` shows it, or on the first `` ` `` press.
 */

import type { AudioEngine } from '../../audio/engine';
import { Lazy } from '../lazy';
import type { PerfOverlay } from './overlay';

export class LazyPerfOverlay {
  private overlay: PerfOverlay | null = null;
  private readonly part: Lazy<PerfOverlay>;

  constructor(el: HTMLElement, sfx: AudioEngine, q: URLSearchParams) {
    this.part = new Lazy(() => import('./overlay').then((m) => (this.overlay = new m.PerfOverlay(el, sfx))));
    // overlay.ts reads the same flags for what to show
    if (q.has('debug') || q.has('audiodebug')) this.part.prefetch();
  }

  /** Show it (true), or with no argument toggle it, loading it first. A failed load leaves it off. */
  toggle(show?: boolean): void {
    this.part.get().then(
      (o) => (o.show = show ?? !o.show),
      () => {},
    );
  }

  begin(t: number, last: number, dt: number): void {
    this.overlay?.begin(t, last, dt);
  }

  end(dt: number, sess: { lastStepMs: number } | null | undefined, w: { count: number; beamCount: number } | undefined): void {
    this.overlay?.end(dt, sess, w);
  }
}
