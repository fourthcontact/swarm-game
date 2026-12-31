/**
 * How a match looks and sounds past the plain drawing (#456): Glow, in mix.ts.
 * A lazy chunk, fetched once the menu is up. It wraps two methods,
 * `Renderer.draw` and `Feedback.drain`; until it has loaded, on the menu, and with
 * Settings > Display > Battle effects off, both go straight through.
 */
import type { AppContext } from '../app/context';
import { effectsLevel, type EffectsLevel } from '../game/battleEffects';
import { Feedback } from '../game/view/feedback';
import type { GameView } from '../game/view';
import { riftStyle, rockStyle } from '../render/rockStyle';
import type { Look } from './look';
import { Memory } from './memory';
import make from './mix';

export class Glow {
  readonly mem = new Memory();
  look: Look | null = null;
  sound = true;
  /** the panel is running a match up to a fight, and keeps the ground's memory itself */
  busy = false;
  /** the panel's: before each frame, and round its drawing */
  before: (() => void) | null = null;
  round: ((draw: () => void) => void) | null = null;
  private level: EffectsLevel = 'off';
  private styles = '';
  private game: GameView | null = null;
  private last = 0;

  constructor(private readonly app: AppContext) {
    const r = app.renderer, draw = r.draw.bind(r), self = this;
    r.draw = (cam, time) => {
      const dt = Math.min(0.1, Math.max(0, time - this.last));
      this.last = time;
      this.before?.();
      this.sync();
      const frame = () => (this.look && this.game ? this.look.draw(() => draw(cam, time), time, dt) : draw(cam, time));
      if (this.round) this.round(frame);
      else frame();
    };
    const drain = Feedback.prototype.drain;
    Feedback.prototype.drain = function (w, ...rest) {
      if (self.look || self.before) self.mem.note(w);
      self.look?.tap(w);
      drain.call(this, w, ...rest);
    };
  }

  /** The match is gone: the menu and the run map get the game's own sounds back, drawn over or not. */
  rest(): void {
    this.game = null;
    this.look?.reset();
    this.look?.rest();
  }

  /** The match, the setting or the rock's style may have changed since the last frame. */
  private sync(): void {
    const g = this.app.state.game, { mem } = this;
    if (g !== this.game) {
      if (!g) return this.rest();
      this.game = g;
      if (!this.busy) mem.start(g.world);
      this.look?.reset();
    }
    if (!g) return;
    const level = effectsLevel(), styles = `${rockStyle()} ${riftStyle()}`;
    if (level !== this.level || styles !== this.styles) this.use(level, styles, g);
    if (!(this.look || this.before) || this.busy) return;
    if (!mem.fits(g.world)) mem.start(g.world);
    mem.step(g.world);
  }

  private use(level: EffectsLevel, styles: string, g: GameView): void {
    const was = this.level;
    this.level = level;
    this.styles = styles;
    try {
      if (level === 'off') this.look = (this.look?.stop(), null);
      else if (this.look) this.look.setLevel(level);
      else {
        // (off till now: nothing was remembered)
        if (was === 'off' && !this.busy && !this.before) this.mem.start(g.world);
        this.look = make(this.app, this.mem, level, this.sound);
      }
    } catch (err) {
      // a graphics chip that won't take the shaders still gets a match
      console.error('battle effects failed', err);
      this.look = null;
    }
  }
}
