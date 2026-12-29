/**
 * The close camera of the smaller scale (#456): the zoom range follows the size of a
 * dot and not of the map, and the whole map is a peek.
 *
 * Desktop: hold the key above Tab, or 0. Let go and you are back where you were;
 * a left click while peeking goes there instead. Right-click orders and box
 * selection work as always.
 * Phone: pinch out well past the limit. It stays, as both fingers were busy: a
 * tap with dots selected orders and takes you back, one with nothing selected
 * goes there, and pinching in lands between your fingers.
 */
import type { Camera } from '../../render/camera';
import type { Renderer } from '../../render/renderer';
import type { GameView } from '../view';
import { isMobile } from '../../ui/common/mobile';

/** CSS px per map unit: the opening, the closest view, and the widest on a desktop and a phone */
export const CLOSE = { open: 1.35, max: 7, min: 1.0, minPhone: 0.8 };
/** seconds a peek takes to open or close */
const EASE = 0.2;
/** pinch this far past the limit to peek, and this far in to leave it */
export const PINCH = { out: 0.8, in: 1.15 };
/** CSS px a click may move and still be one (the controller's DRAG_PX) */
const CLICK = 6;

export interface View { x: number; y: number; z: number }

/** The zoom limits and opening zoom, device px per unit. `peek`: down to the whole map. */
export function closeRange(fit: number, dpr: number, phone: boolean, peek: boolean): { min: number; max: number; open: number } {
  const max = Math.max(fit * 5, CLOSE.max * dpr);
  // a map that fits at a closer zoom than the limit is all in view: nothing to hold back
  const min = peek ? fit * 0.7 : Math.max(fit, (phone ? CLOSE.minPhone : CLOSE.min) * dpr);
  return { min, max, open: Math.max(fit, min, CLOSE.open * dpr) };
}

/** Part way (`t` 0..1) between two views. The middle moves with the width of the view, so it looks like one zoom. */
export function between(a: View, b: View, t: number): View {
  const z = a.z * (b.z / a.z) ** t;
  const k = Math.abs(b.z / a.z - 1) < 1e-3 ? t : (1 / z - 1 / a.z) / (1 / b.z - 1 / a.z);
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z };
}

export class Peek {
  /** the match on screen has the close camera */
  on = false;
  /** the whole map is showing, or on its way */
  active = false;
  private from: View = { x: 0, y: 0, z: 1 };
  private to: View = { x: 0, y: 0, z: 1 };
  /** where to go back to */
  private back: View = { x: 0, y: 0, z: 1 };
  private t = 1;
  private last = 0;
  private readonly downs = new Map<number, { x: number; y: number; sx: number; sy: number }>();
  /** a pinch: its first distance, the view it began at, and whether it already opened or closed the peek */
  private pinch: { d: number; v: View; done: boolean } | null = null;
  /** the key came up mid-drag: leave once the drag is done, so the box keeps its corners */
  private due = false;
  /** a click that may go somewhere: the selection to put back, as a click there would change it */
  private click: { x: number; y: number; units: number[]; nests: number[] } | null = null;

  /** Move the view without it counting as the player's own pan, which would end a spectator's follow (#406). */
  private readonly show: (v: View) => void;

  constructor(private readonly cam: Camera, private readonly r: Renderer, private readonly game: () => GameView | null) {
    const focus = cam.focus.bind(cam);
    this.show = (v) => {
      const own = cam.moves;
      focus(v.x, v.y, v.z);
      cam.moves = own;
    };
    // A jump elsewhere (an alert, home, a group) while the map is up closes it there; wrapped here, as only this mode needs it.
    cam.focus = (x, y, zoom) => {
      if (this.active) return this.leave({ x, y });
      this.t = 1;
      focus(x, y, zoom);
    };
    // Capture: ahead of the game's own listeners. The last one isn't, so it runs after them.
    window.addEventListener('keydown', (e) => this.key(e, true), true);
    window.addEventListener('keyup', (e) => this.key(e, false), true);
    window.addEventListener('blur', () => {
      this.downs.clear();
      this.pinch = null;
      this.leave();
    });
    window.addEventListener('pointerdown', (e) => this.down(e), true);
    window.addEventListener('pointermove', (e) => this.move(e), true);
    window.addEventListener('pointerup', (e) => this.up(e), true);
    window.addEventListener('pointercancel', (e) => this.drop(e.pointerId), true);
    window.addEventListener('pointerup', () => this.clicked());
    window.addEventListener('pointercancel', () => this.clicked());
  }

  /** (until GO the whole map is allowed too: the opening zooms in from it) */
  range = (fit: number) => closeRange(fit, this.r.dpr, isMobile(), this.active || this.t < 1 || !!this.game()?.waiting);

  private here(): View {
    const m = this.cam.middle([0, 0]);
    return { x: m[0], y: m[1], z: this.cam.zoom };
  }

  private go(v: View): void {
    this.from = this.here();
    this.to = v;
    this.t = 0;
  }

  enter(): void {
    if (!this.on || this.active || !this.game()) return;
    if (this.t >= 1) this.back = this.here();
    this.active = true;
    this.due = false;
    this.go({ x: this.cam.mapW / 2, y: this.cam.mapH / 2, z: this.cam.fitZoom });
  }

  /** Back where you were, or to a point you chose. */
  leave(at?: { x: number; y: number }): void {
    if (!this.active) return;
    this.active = this.due = false;
    if (at) {
      this.back = { ...at, z: this.back.z };
      this.cam.moves++;
    }
    this.go(this.back);
  }

  /** Off, or a new match: forget it, without a move. */
  reset(): void {
    this.active = this.due = false;
    this.t = 1;
    this.pinch = this.click = null;
  }

  /** Every frame, before the map is drawn. */
  update(time: number): void {
    const dt = Math.min(0.05, time - this.last);
    this.last = time;
    if (this.t >= 1 && !this.active) return;
    this.t = Math.min(1, this.t + dt / EASE);
    const v = between(this.from, this.to, this.t * this.t * (3 - 2 * this.t));
    // (while the map is up it holds still: a pinch's rest and the pan keys don't move it)
    this.show(v);
  }

  private key(e: KeyboardEvent, down: boolean): void {
    if (!this.on || !this.game() || (e.target as HTMLElement)?.tagName === 'INPUT') return;
    if ((down && (e.ctrlKey || e.metaKey)) || !(['Backquote', 'IntlBackslash', 'Digit0'].includes(e.code) || e.key === '`')) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    const busy = this.downs.size > 0;
    if (!down) {
      if (busy) this.due = true;
      else this.leave();
    } else if (!e.repeat && !busy) this.enter();
  }

  private world(e: { clientX: number; clientY: number }): [number, number] {
    const b = this.r.canvas.getBoundingClientRect(), d = this.r.dpr;
    return this.cam.toWorld((e.clientX - b.left) * d, (e.clientY - b.top) * d);
  }

  private spread(): number {
    const [a, b] = [...this.downs.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  private down(e: PointerEvent): void {
    this.click = null;
    if (!this.on || e.target !== this.r.canvas) return;
    this.downs.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });
    this.pinch = e.pointerType === 'touch' && this.downs.size === 2 ? { d: this.spread(), v: this.here(), done: false } : null;
  }

  private move(e: PointerEvent): void {
    const p = this.downs.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX;
    p.y = e.clientY;
    const g = this.pinch;
    if (!g || g.done || this.downs.size !== 2) return;
    const k = this.spread() / Math.max(1, g.d);
    if (this.active && k > PINCH.in) {
      const [a, b] = [...this.downs.values()];
      const [x, y] = this.world({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 });
      this.leave({ x, y });
      g.done = true;
    } else if (!this.active && g.v.z * k < this.range(this.cam.fitZoom).min * PINCH.out) {
      this.enter();
      // back to where the pinch began, not to the limit it ran into
      this.back = g.v;
      g.done = true;
    }
  }

  private up(e: PointerEvent): void {
    const p = this.downs.get(e.pointerId), alone = this.downs.size === 1 && !this.pinch;
    this.drop(e.pointerId);
    const g = this.game();
    if (!p || !alone || !this.active || !g || e.button !== 0 || Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > CLICK) return;
    // A power, a gate, a wall or Convert waiting for this click has it.
    if (g.aim || g.warp.active || g.walls.armed || g.convert?.armed) return;
    if (e.pointerType === 'touch' && !g.selection.empty) return this.leave();
    const [x, y] = this.world(e);
    this.click = { x, y, units: [...g.selection.units], nests: [...g.selection.nests] };
  }

  private drop(id: number): void {
    this.downs.delete(id);
    if (!this.downs.size) this.pinch = null;
  }

  /** After the game had the click. */
  private clicked(): void {
    const c = this.click;
    this.click = null;
    if (!c) {
      if (this.due && !this.downs.size) this.leave();
      return;
    }
    this.game()?.selection.set(c.units, c.nests, false);
    this.leave(c);
  }
}
