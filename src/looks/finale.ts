/** A win or a loss from above (#456): the camera rises off the board before the end card, over about 6 s. */
import type { AppContext } from '../app/context';
import { stillMotion } from '../ui/common/motion';

const RISE = 6;

export class Finale {
  private from: { x: number; y: number; z: number; t: number } | null = null;

  constructor(private readonly app: AppContext) {}

  /** 0..1 through the rise; 0 while the match runs. */
  update(time: number): number {
    const g = this.app.state.game, cam = this.app.camera;
    if (!g?.result || !g.world.over) {
      this.from = null;
      return 0;
    }
    if (!this.from) {
      if (this.app.state.endShown) return 1;
      const m = cam.middle([0, 0]);
      this.from = { x: m[0], y: m[1], z: cam.zoom, t: time };
      // the card waits for the rise
      g.resultTime = time + RISE - 1;
      cam.range = null;
    }
    const f = this.from, k = Math.min(1, (time - f.t) / RISE), e = k * k * (3 - 2 * k);
    if (k < 1 && !stillMotion()) {
      const to = cam.fitZoom;
      cam.focus(f.x + (cam.mapW / 2 - f.x) * e, f.y + (cam.mapH / 2 - f.y) * e, f.z * (to / f.z) ** e);
    }
    return k;
  }

  reset(): void {
    this.from = null;
  }
}
