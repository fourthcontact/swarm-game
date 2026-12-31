import { DoubleTap, looseKey } from './loose';
import { keyWheelOpens, PingWheel, rightHoldOpens } from './pingwheel';
import { snapNest } from './snap';
import { drawsWall } from './wallGesture';
import type { GameView } from '../game/view';
import type { Camera } from '../render/camera';
import type { Renderer } from '../render/renderer';

interface Ptr {
  id: number;
  type: string;
  button: number;
  sx: number;
  sy: number;
  x: number;
  y: number;
  moved: boolean;
}

const DRAG_PX = 6;
/**
 * ms a finger rests on the map before the flag wheel opens (#402). Longer
 * with dots selected, where a slow tap is an order.
 */
const LONG_PRESS = 450;
const LONG_PRESS_SELECTED = 750;
/** CSS px a pinch's midpoint moves before it counts as a pan, which stops a spectator's follow (#406) */
export const PINCH_PAN = 30;

/** Has a pinch whose midpoint moved `drift` device px in all become a pan of the player's own (#406)? */
export const pinchPans = (drift: number, dpr: number): boolean => drift > PINCH_PAN * dpr;

/** `lastGroup` marker for the N key (control groups use 1-9) */
const NEAREST = -2;

/**
 * Mouse / touch / keyboard -> GameView actions.
 *
 * Mouse: left-drag box-select, left-click select, double-click select all,
 * hold Space + move to paint-select, right-click order, WASD / arrows /
 * middle-drag / wheel camera.
 * Touch: one-finger drag box-selects, tap orders when something is
 * selected (or selects own stuff when nothing is), two fingers pan + pinch.
 * Pings (#402): tap V to ping; hold V and move the mouse to pick a flag on
 * the wheel, then let go. A right-click held down opens the wheel for a click;
 * on touch, a long press opens it.
 * Warp (#407): X arms it; click (tap) the entry, then the exit; Esc or a
 * right-click cancels.
 */
export class InputController {
  game: GameView | null = null;
  enabled = true;
  onPause: () => void = () => {};

  private ptrs = new Map<number, Ptr>();
  /** a finger or button is down on the map (the tutorial demo steps aside) */
  get busy(): boolean {
    return this.ptrs.size > 0;
  }
  private boxEl: HTMLDivElement;
  private boxing = false;
  private panning = false;
  private pinchDist = 0;
  private pinchMid: [number, number] = [0, 0];
  /** how far this pinch's midpoint has moved (device px): past PINCH_PAN it's a pan of the player's own (#406) */
  private pinchDrift = 0;
  private lastClick = { t: 0, x: 0, y: 0 };
  private keys = new Set<string>();
  /** physical key codes, so WASD panning works on any keyboard layout */
  private codes = new Set<string>();
  private hoverPos: [number, number] | null = null;
  /** the flag wheel (#402) */
  private readonly flagWheel = new PingWheel();
  /**
   * V held down (#402): where the cursor was (CSS px and world), when, and
   * whether the wheel is open. Not Alt+drag: on some browsers Alt focuses
   * the browser's menu bar and the game never sees the drag.
   */
  private keyPing: { t: number; cx: number; cy: number; wx: number; wy: number; wheel: boolean; flag: number } | null = null;
  /** the touch pinging, and when it went down (ms) */
  private pinger: { id: number; t: number; wheel: boolean } | null = null;
  /** a pointer whose ping was cancelled: the rest of its press does nothing */
  private swallow = -1;
  /** a right button down (#402): an order on release, or the flag wheel if held */
  private rightHold: { id: number; t: number; wx: number; wy: number; loose: boolean } | null = null;
  /** a second order tap on the same spot: loose (#505) */
  private orderTap = new DoubleTap();

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly camera: Camera,
    private readonly renderer: Renderer,
  ) {
    this.boxEl = document.createElement('div');
    this.boxEl.className = 'selbox';
    document.body.appendChild(this.boxEl);

    canvas.addEventListener('pointerdown', (e) => this.down(e));
    window.addEventListener('pointermove', (e) => this.move(e));
    window.addEventListener('pointerup', (e) => this.up(e));
    window.addEventListener('pointercancel', (e) => this.cancel(e));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    // off the map, no flag badge is lit (#439)
    canvas.addEventListener('pointerleave', () => {
      if (this.game) this.game.pings.pointer = null;
    });
    canvas.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    window.addEventListener('keydown', (e) => this.keydown(e));
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.key.toLowerCase());
      this.codes.delete(e.code);
      if (e.code === 'Space') this.stopPaint();
      if (e.code === 'KeyV') this.endKeyPing(true);
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.codes.clear();
      this.stopPaint();
      // Alt+Tab mid-gesture: the release may never come
      this.endPing(false);
      this.endKeyPing(false);
      this.dropHeld();
      this.swallow = -1;
      this.rightHold = null;
    });
    canvas.addEventListener('lostpointercapture', (e) => {
      if (this.pinger?.id === e.pointerId) this.endPing(false);
    });
  }

  private dev(e: { clientX: number; clientY: number }): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    const d = this.renderer.dpr;
    return [(e.clientX - r.left) * d, (e.clientY - r.top) * d];
  }

  private world(sx: number, sy: number): [number, number] {
    return this.camera.toWorld(sx, sy);
  }

  /** selection pick radius: ~18 css px in world units */
  private pickRadius(): number {
    return (18 * this.renderer.dpr) / this.camera.zoom;
  }

  /**
   * The ally's flag badge at (x, y) device px that you can answer (#439), or
   * -1. Not while aiming a power or a gate: that click is for the map.
   */
  private flagAt(x: number, y: number, touch: boolean): number {
    if (!this.canAnswerHere()) return -1;
    const d = this.renderer.dpr;
    // a finger gets more room
    return this.game!.pings.answerableAt(x / d, y / d, this.badgeSize(), touch ? 10 : 2);
  }

  private canAnswerHere(): boolean {
    const g = this.game;
    return !!g && g.canAnswer && !g.aim && !g.warp.active;
  }

  /** A flag badge's size, as ui/hud/pings.css draws it (CSS px). */
  private badgeSize(): number {
    return document.body.classList.contains('mobile') ? 34 : 30;
  }

  private down(e: PointerEvent): void {
    if (!this.game || !this.enabled) return;
    this.canvas.setPointerCapture?.(e.pointerId);
    const [x, y] = this.dev(e);
    const p: Ptr = { id: e.pointerId, type: e.pointerType, button: e.button, sx: x, sy: y, x, y, moved: false };
    this.ptrs.set(e.pointerId, p);

    // A left click on an ally's flag answers it (#439): "I'm on it". The rest of the press does nothing.
    // (A finger answers on a tap: see `up`. With V held the click sends the V ping, which answers a flag V went down on.)
    if (e.pointerType !== 'touch' && e.button === 0 && !this.keyPing) {
      const id = this.flagAt(x, y, false);
      if (id >= 0 && this.game.ackFlag(id)) {
        this.swallow = e.pointerId;
        return;
      }
    }

    // A press on a group's label (#456) is the label's: a click selects the group, a drag sends it. A second finger drops it.
    const touch = e.pointerType === 'touch', labels = this.game.groups;
    if (touch && this.touches().length > 1) labels?.drop();
    else if (touch) {
      // an ally's flag over it comes first, as for a click; and held still, it opens the flag wheel like any touch
      if (this.flagAt(x, y, true) < 0) labels?.press(e.pointerId, x, y, true);
    } else if (e.button === 0 && !this.keyPing && labels?.press(e.pointerId, x, y, false)) return;

    if (touch) {
      if (this.touches().length === 2) {
        this.endBox(false);
        // a wall being drawn (#534) is dropped like the box: lifting the first finger must not send it
        if (this.wallPtr >= 0) {
          this.wallPtr = -1;
          this.game.walls.cancel();
        }
        // a second finger: a pinch, not a ping (the pinch handles both fingers from here)
        if (this.endPing(false)) this.swallow = -1;
        this.startPinch();
      } else if (!this.game.aim && !this.game.warp.active && this.game.canPing) this.pinger = { id: e.pointerId, t: performance.now(), wheel: false };
      return;
    }
    // With V held, a click doesn't select: letting go of the left button sends the ping, like letting go of V.
    if (this.keyPing) {
      this.swallow = e.pointerId;
      return;
    }
    if (e.button === 2) {
      // Convert (while armed): on a nest with a badge it converts there; elsewhere it lets go and the click orders.
      if (this.game.convert?.rightClick(...this.world(x, y))) return;
      // Right-click cancels a pending aim instead of ordering.
      if (this.game.walls.armed) this.game.walls.cancel();
      else if (this.game.warp.active) this.game.warp.cancel();
      else if (this.game.aim) this.game.aim = null;
      else {
        const [wx, wy] = this.world(x, y);
        // The order waits for the release, so a hold can open the flag wheel instead (#402).
        if (this.game.canPing) this.rightHold = { id: e.pointerId, t: performance.now(), wx, wy, loose: looseKey(e) };
        else this.game.commandAt(wx, wy, looseKey(e));
      }
    } else if (e.button === 1) {
      this.panning = true;
      e.preventDefault();
    }
  }

  private touches(): Ptr[] {
    return [...this.ptrs.values()].filter((p) => p.type === 'touch');
  }

  private startPinch(): void {
    const [a, b] = this.touches();
    this.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
    this.pinchMid = [(a.x + b.x) / 2, (a.y + b.y) / 2];
    this.pinchDrift = 0;
  }

  private move(e: PointerEvent): void {
    if (!this.game) return;
    const [x, y] = this.dev(e);
    const kp = this.keyPing;
    if (kp && e.pointerType === 'mouse') {
      if (kp.wheel) this.flagWheel.hover(e.clientX, e.clientY);
      else if (keyWheelOpens(0, e.clientX - kp.cx, e.clientY - kp.cy)) this.openKeyWheel(e.clientX, e.clientY);
    }
    // the mouse, for the flag badge it lights (#439)
    if (e.pointerType === 'mouse') this.game.pings.pointer = this.canAnswerHere() ? [x / this.renderer.dpr, y / this.renderer.dpr, this.badgeSize()] : null;
    const p = this.ptrs.get(e.pointerId);
    if (!p) {
      if (e.pointerType === 'mouse') this.hoverPos = [x, y];
      return;
    }
    const dx = x - p.x, dy = y - p.y;
    p.x = x;
    p.y = y;
    if (!p.moved && Math.hypot(x - p.sx, y - p.sy) > DRAG_PX * this.renderer.dpr) p.moved = true;
    if (e.pointerType === 'mouse') this.hoverPos = [x, y];

    if (p.id === this.swallow) return;
    const pg = this.pinger;
    if (pg && pg.id === p.id) {
      // a right button pressed mid-drag (a chorded move, not a pointerdown) drops the ping
      if (e.buttons & 2) return void this.endPing(false);
      if (pg.wheel) return void this.flagWheel.hover(e.clientX, e.clientY);
      // a finger that moves before the long press was a drag after all
      if (p.moved) this.pinger = null;
    }

    const ts = this.touches();
    if (e.pointerType === 'touch' && ts.length >= 2) {
      const [a, b] = ts;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid: [number, number] = [(a.x + b.x) / 2, (a.y + b.y) / 2];
      // A zoom's small drift keeps a spectator's follow (#406); a real two-finger pan stops it.
      const dx = mid[0] - this.pinchMid[0], dy = mid[1] - this.pinchMid[1];
      this.pinchDrift += Math.hypot(dx, dy);
      this.camera.pan(dx, dy, pinchPans(this.pinchDrift, this.renderer.dpr));
      if (this.pinchDist > 0) this.camera.zoomAt(mid[0], mid[1], dist / this.pinchDist);
      this.pinchDist = dist;
      this.pinchMid = mid;
      return;
    }

    if (this.game.groups?.move(p.id, x, y, p.moved, e.buttons)) return;
    if (this.panning) {
      this.camera.pan(dx, dy);
      return;
    }
    // Drawn walls (#534): a stroke under way, or a left drag (one finger) once K or the Wall button armed drawing.
    // Only an armed drag draws: an ordinary box drag never starts a wall, and the right button plays no part.
    if (this.wallPtr === p.id) {
      this.game.walls.extend(...this.world(x, y));
      return;
    }
    if (p.moved && drawsWall(this.game.walls.armed, this.boxing, p.type, p.button, ts.length)) return this.startWall(p);
    const isSelectDrag = (p.type === 'mouse' && p.button === 0) || p.type === 'touch' || p.type === 'pen';
    if (isSelectDrag && p.moved) {
      this.boxing = true;
      this.drawBox(p);
    }
  }

  /** id of the pointer drawing a wall (#534), or -1 */
  private wallPtr = -1;

  private startWall(p: Ptr): void {
    this.wallPtr = p.id;
    this.endBox(false);
    if (this.pinger?.id === p.id) this.pinger = null;
    // (the drag's next point follows with the next move)
    this.game!.walls.extend(...this.world(p.sx, p.sy));
  }

  private drawBox(p: Ptr): void {
    const d = this.renderer.dpr;
    const r = this.canvas.getBoundingClientRect();
    const x0 = Math.min(p.sx, p.x) / d + r.left, y0 = Math.min(p.sy, p.y) / d + r.top;
    const w = Math.abs(p.x - p.sx) / d, h = Math.abs(p.y - p.sy) / d;
    const s = this.boxEl.style;
    s.display = 'block';
    s.left = `${x0}px`;
    s.top = `${y0}px`;
    s.width = `${w}px`;
    s.height = `${h}px`;
  }

  private endBox(apply: boolean, p?: Ptr, additive = false): void {
    if (this.boxing && apply && p && this.game) {
      const [ax, ay] = this.world(p.sx, p.sy);
      const [bx, by] = this.world(p.x, p.y);
      this.game.selectBox(ax, ay, bx, by, additive);
    }
    this.boxing = false;
    this.boxEl.style.display = 'none';
  }

  private up(e: PointerEvent): void {
    const p = this.ptrs.get(e.pointerId);
    if (!p) return;
    this.ptrs.delete(e.pointerId);
    if (!this.game || !this.enabled) {
      this.endBox(false);
      this.panning = false;
      return;
    }
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;

    if (p.id === this.swallow) {
      this.swallow = -1;
      if (p.button === 0) this.endKeyPing(true);
      return;
    }
    const pg = this.pinger;
    if (pg && pg.id === p.id && pg.wheel) {
      this.endPing(true, p);
      return;
    }
    if (pg && pg.id === p.id) this.pinger = null;
    if (this.game.groups?.up(p.id, p.x, p.y, additive)) return;
    if (this.wallPtr === p.id) {
      this.wallPtr = -1;
      this.rightHold = null;
      if (this.game.walls.finish() && p.type === 'touch') this.game.groups?.release();
      return;
    }

    if (p.type === 'touch') {
      if (this.touches().length > 0) {
        // finished a pinch; ignore the lifted finger
        this.pinchDist = 0;
        return;
      }
      if (this.boxing) return this.endBox(true, p, false);
      if (p.moved) return;
      // a tap on an ally's flag answers it (#439), not a drag that began there
      const id = this.flagAt(p.x, p.y, true);
      if (id < 0 || !this.game.ackFlag(id)) this.tap(p.x, p.y);
      return;
    }

    if (p.button === 1) {
      this.panning = false;
      return;
    }
    if (p.button === 2) {
      // a right-click let go before the hold: the order, where it was pressed
      const rh = this.rightHold;
      this.rightHold = null;
      if (rh && rh.id === p.id) this.game.commandAt(rh.wx, rh.wy, rh.loose);
      return;
    }
    if (p.button !== 0) return;
    if (this.boxing) return this.endBox(true, p, additive);

    const [wx, wy] = this.world(p.x, p.y);
    // Warp (#407): the click places a gate end
    if (this.game.warp.click(wx, wy, p.x, p.y)) return;
    if (this.wallClick(wx, wy)) return;
    if (this.game.aim) {
      this.game.castAt(this.game.aim, wx, wy);
      return;
    }
    if (this.dbl(p.x, p.y)) {
      // Double-click your wall (#534): its Shields.
      if (this.game.walls.guardAt(wx, wy, true)) return;
      // Double-click a unit: all of that type on screen. Empty ground: everything.
      // With group labels (#456) empty ground only deselects: everything would take every nest's guard along. On your nest, it's still the nest's.
      const kind = this.game.groups?.onNest(wx, wy) ? -1 : this.game.kindAt(wx, wy, this.pickRadius());
      if (kind >= 0) return this.game.selectKindOnScreen(kind);
      if (!this.game.groups) return this.game.selectAll();
    }
    this.game.selectAt(wx, wy, this.pickRadius(), additive);
  }

  /** the last tap came with a selection, so it was an order */
  private tapOrder = false;

  /** Is this click or tap the second of a double one? */
  private dbl(x: number, y: number): boolean {
    const now = performance.now(), l = this.lastClick;
    const dbl = now - l.t < 320 && Math.hypot(x - l.x, y - l.y) < 20;
    this.lastClick = { t: now, x, y };
    return dbl;
  }

  /** Touch tap: order if something is selected, else try to select. */
  private tap(sx: number, sy: number): void {
    const g = this.game!;
    const [wx, wy] = this.world(sx, sy);
    // A tap near a nest lands on it (#115): 24 px past its rim on screen, at any zoom.
    const near = snapNest(g.world.nests, wx, wy, (24 * this.renderer.dpr) / this.camera.zoom);
    if (g.warp.click(wx, wy, sx, sy)) return;
    const ringing = g.walls.armed && near?.owner === g.human;
    if (this.wallClick(near ? near.x : wx, near ? near.y : wy)) {
      if (ringing) g.groups?.release();
      return;
    }
    // Double-tap your wall (#534): its Shields. Not when the first tap gave an order (it sent guards there).
    const sel = this.dbl(sx, sy) && !this.tapOrder;
    // With group labels (#456) a tap's order lets go of the selection; a second tap at once takes it back up.
    const order = !g.selection.empty || !!g.groups?.regrab(sx, sy);
    this.tapOrder = order;
    if (sel && g.walls.guardAt(wx, wy, true)) return;
    if (g.aim) {
      // Ground powers aim where you tapped; Lockdown wants a nest.
      if (g.aim === 'lockdown' && near) g.castAt(g.aim, near.x, near.y);
      else g.castAt(g.aim, wx, wy);
    } else if (order) {
      const loose = this.orderTap.hit(performance.now(), sx, sy);
      if (near) g.commandAt(near.x, near.y, loose);
      else g.commandAt(wx, wy, loose);
      g.groups?.release(sx, sy);
    } else {
      const r = this.pickRadius() * 1.6;
      // Your dots under the finger still win: only an empty tap snaps to a nest.
      // Watching (#443): the tap point itself, so an Echo goes where the finger went, not onto a nearby nest.
      // With group labels (#456) the label picks the dots, so your nest wins over the dots standing on it.
      if (near && !g.spectating && ((near.owner === g.human && g.groups?.onNest(wx, wy, this.pickRadius())) || !g.hasOwnUnitsNear(wx, wy, r))) g.selectAt(near.x, near.y, r, false);
      else g.selectAt(wx, wy, r, false);
    }
  }

  /** A click or tap while Convert or the Wall button (#534) is armed: on your nest, convert there or ring it; elsewhere, disarm. True if it took it. */
  private wallClick(wx: number, wy: number): boolean {
    return !!this.game!.convert?.tap(wx, wy) || this.game!.walls.ring(this.game!.nestAt(wx, wy));
  }

  /**
   * The flag wheel at pointer `p`'s start (#402), pinned to where it went
   * down; (cx, cy) is the pointer now, in CSS px.
   */
  private openWheel(p: Ptr, cx: number, cy: number): void {
    const pg = this.pinger;
    if (!pg || pg.wheel) return;
    pg.wheel = true;
    this.game?.groups?.letGo();
    const r = this.canvas.getBoundingClientRect(), d = this.renderer.dpr;
    this.flagWheel.show(p.sx / d + r.left, p.sy / d + r.top);
    this.flagWheel.hover(cx, cy);
  }

  /** Open the flag wheel where V went down (#402); (cx, cy) is the cursor now, in CSS px. */
  private openKeyWheel(cx: number, cy: number): void {
    const kp = this.keyPing;
    if (!kp || kp.wheel) return;
    kp.wheel = true;
    this.flagWheel.show(kp.cx, kp.cy);
    this.flagWheel.hover(cx, cy);
  }

  /**
   * End a V ping (#402): send it (`send`) or drop it. A tap pings by what's
   * there, or answers the ally's flag under the pointer (#439); with the
   * wheel open, the flag picked. True if one was going.
   */
  private endKeyPing(send: boolean): boolean {
    const kp = this.keyPing;
    if (!kp) return false;
    this.keyPing = null;
    if (kp.wheel) this.flagWheel.hide();
    if (!send || !this.game) return true;
    // A tap on an ally's flag answers it (#439): "I'm on it". No ping there once it's answered; one that went meanwhile gets the ping.
    if (!kp.wheel && kp.flag >= 0 && (this.game.ackFlag(kp.flag) || this.game.pings.sent.has(kp.flag))) return true;
    this.game.ping(kp.wx, kp.wy, this.pickRadius(), kp.wheel ? this.flagWheel.pick : undefined);
    return true;
  }

  /** Close the wheel held open by a right-click (#402). True if it was open. */
  private dropHeld(): boolean {
    if (!this.flagWheel.held) return false;
    this.flagWheel.hide();
    return true;
  }

  /**
   * End a ping gesture: send it (`send`, with the pointer `p`) or drop it.
   * With the wheel open the flag is the one picked. True if a gesture was going.
   */
  private endPing(send: boolean, p?: Ptr): boolean {
    const pg = this.pinger;
    if (!pg) return false;
    this.pinger = null;
    this.flagWheel.hide();
    if (!send) this.swallow = pg.id;
    if (send && p && this.game) {
      const [wx, wy] = this.world(p.sx, p.sy);
      this.game.ping(wx, wy, this.pickRadius(), pg.wheel ? this.flagWheel.pick : undefined);
    }
    return true;
  }

  private cancel(e: PointerEvent): void {
    if (this.pinger?.id === e.pointerId) this.endPing(false);
    this.game?.groups?.drop();
    if (this.wallPtr === e.pointerId) {
      this.wallPtr = -1;
      this.game?.walls.cancel();
    }
    if (this.swallow === e.pointerId) this.swallow = -1;
    this.ptrs.delete(e.pointerId);
    this.endBox(false);
    this.panning = false;
  }

  private wheel(e: WheelEvent): void {
    e.preventDefault();
    if (!this.game) return;
    const [x, y] = this.dev(e);
    const k = e.deltaMode === 1 ? 0.05 : 0.0015;
    this.camera.zoomAt(x, y, Math.exp(-e.deltaY * k));
  }

  private keydown(e: KeyboardEvent): void {
    if (!this.game) return;
    if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
    const k = e.key.toLowerCase();
    if (k === 'escape') {
      if (this.endPing(false) || this.endKeyPing(false) || this.dropHeld() || this.game.groups?.drop()) return;
      // an emote picked while watching (#453)
      if (this.game.watch?.disarm()) return;
      if (this.game.convert?.armed) this.game.convert.cancel();
      else if (this.game.walls.armed) this.game.walls.cancel();
      else if (this.game.warp.active) this.game.warp.cancel();
      else if (this.game.aim) this.game.aim = null;
      else this.onPause();
      return;
    }
    if (!this.enabled) return;
    this.keys.add(k);
    const g = this.game;
    const mod = e.ctrlKey || e.metaKey;
    if (!mod) this.codes.add(e.code);
    if (e.code === 'Space') {
      // Hold Space and sweep the cursor to paint-select (trackpad friendly).
      e.preventDefault();
      if (!e.repeat) {
        if (!e.shiftKey) g.clearSelection();
        this.painting = true;
      }
      return;
    }
    if (mod && k === 'a') {
      e.preventDefault();
      g.selectAll();
      return;
    }
    if (k === 'tab') {
      e.preventDefault();
      // watching (#406): follow the next player still in
      if (g.spectating) g.watch?.cycle(g.world, e.shiftKey ? -1 : 1);
      else this.game.cycleType(e.shiftKey ? -1 : 1);
      return;
    }
    // Number keys by physical position (Shift+1 is '!' as a key).
    const digit = /^Digit([1-9])$/.exec(e.code);
    if (digit) {
      const n = Number(digit[1]);
      // 1-4: unit types (Swarmer, Shield, Spear, Raider). Shift drops the type.
      if (n <= 4) {
        if (mod) return;
        e.preventDefault();
        if (e.shiftKey) g.filterSelection(n - 1, true);
        else {
          g.selectType(n - 1);
          if (this.lastGroup === n && performance.now() - this.lastGroupT < 350) this.centerOnSelection();
          this.lastGroup = n;
          this.lastGroupT = performance.now();
        }
        return;
      }
      // 5-9: control groups (Ctrl/Cmd to save).
      if (mod) {
        g.selection.saveGroup(n);
        e.preventDefault();
      } else if (g.selection.recallGroup(n, g.world)) {
        g.selection.prune(g.world, g.human);
        g.noteSelection('group');
        // double-tap the number to jump to it
        if (this.lastGroup === n && performance.now() - this.lastGroupT < 350) this.centerOnSelection();
        this.lastGroup = n;
        this.lastGroupT = performance.now();
      }
      return;
    }
    if (mod) return;
    // Ping at the cursor (#402), sent when V comes up: a tap pings by what's
    // there (Attack on an enemy), held with the mouse moved it picks a flag.
    // By the physical key, so Option+V on a Mac (which types "√") still pings.
    if (e.code === 'KeyV') {
      const hp = this.hoverPos;
      if (!e.repeat && !this.keyPing && g.cursor && hp && g.canPing) {
        const r = this.canvas.getBoundingClientRect(), d = this.renderer.dpr;
        const [wx, wy] = g.cursor;
        this.keyPing = { t: performance.now(), cx: hp[0] / d + r.left, cy: hp[1] / d + r.top, wx, wy, wheel: false, flag: this.flagAt(hp[0], hp[1], false) };
      }
      return;
    }
    // Warp (#407): X arms it (again: disarms). By the letter, so Dvorak's Q
    // (on the physical X key) still surges; by the physical key only when it
    // types no Latin letter (another script).
    if (k === 'x' || (e.code === 'KeyX' && !/^[a-z]$/.test(k))) {
      if (!e.repeat) g.startWarp();
      return;
    }
    switch (k) {
      case 'z':
        // held: Shift may come up first, and the rest of the press must not take everything
        if (e.repeat) break;
        if (e.shiftKey) g.selectHalf();
        else g.selectAll();
        break;
      case 'q':
        g.surge();
        break;
      case 'e':
        g.nova();
        break;
      case 'u':
        g.upgrade();
        break;
      // Nest-granted powers. Keys fire at the cursor; no cursor means aim mode.
      // Blink aims first (#97), so its reach shows before you commit; G again casts at the cursor.
      case 'r':
        g.fortify();
        break;
      case 'f':
      case 'g':
      case 't': {
        const power = k === 'f' ? 'barrage' : k === 'g' ? 'blink' : 'lockdown';
        if (power === 'blink' && g.aim !== 'blink') g.startAim(power);
        else if (g.cursor) g.castAt(power, g.cursor[0], g.cursor[1]);
        else g.startAim(power);
        break;
      }
      case 'c':
        if (!this.centerOnSelection()) this.camera.focus(...g.homePoint());
        break;
      case 'h':
        this.camera.focus(...g.homePoint());
        break;
      // side colours (#410): you, allies, enemies in three colours
      case 'y':
        if (!e.repeat) g.toggleSides();
        break;
      case 'n': {
        const nest = g.toNearestNest();
        // double-tap N to look at where they're headed
        if (nest && this.lastGroup === NEAREST && performance.now() - this.lastGroupT < 350) this.camera.focus(nest.x, nest.y);
        this.lastGroup = NEAREST;
        this.lastGroupT = performance.now();
        break;
      }
      // drawn walls (#534): K arms drawing, as the Wall button does
      case 'k':
        if (!e.repeat) g.walls.toggle();
        break;
      // Convert arms, as its button does
      case 'j':
        if (!e.repeat) g.convert?.toggle();
        break;
      // rally points back to their nests (#532)
      case 'l':
        if (!e.repeat) g.rallyHome();
        break;
      case '0':
        this.camera.fit();
        break;
      // Alerts (#523): B looks at the latest (again: the next); Shift+B sends quick defend to the one in view.
      case 'b':
        if (e.shiftKey) g.alerts?.send();
        else g.alerts?.jump();
        break;
    }
  }

  private painting = false;

  private stopPaint(): void {
    this.painting = false;
    if (this.game) this.game.brush = null;
  }

  private lastGroup = -1;
  private lastGroupT = 0;

  private centerOnSelection(): boolean {
    const c = this.game?.selectionCenter();
    if (!c) return false;
    this.camera.focus(c[0], c[1]);
    return true;
  }

  /** per-frame: keyboard panning and hover */
  update(dt: number): void {
    if (!this.game) return;
    const sp = (900 * dt * this.renderer.dpr);
    let dx = 0, dy = 0;
    const c = this.codes;
    if (c.has('ArrowLeft') || c.has('KeyA')) dx += sp;
    if (c.has('ArrowRight') || c.has('KeyD')) dx -= sp;
    if (c.has('ArrowUp') || c.has('KeyW')) dy += sp;
    if (c.has('ArrowDown') || c.has('KeyS')) dy -= sp;
    if (dx || dy) this.camera.pan(dx, dy);

    // The flag wheel opens on a long press (#402), or V held down a moment.
    const kp = this.keyPing;
    if (kp && !kp.wheel && keyWheelOpens(performance.now() - kp.t, 0, 0)) this.openKeyWheel(kp.cx, kp.cy);
    const pg = this.pinger;
    const pp = pg && !pg.wheel ? this.ptrs.get(pg.id) : undefined;
    const hold = this.game.selection.empty ? LONG_PRESS : LONG_PRESS_SELECTED;
    if (pg && pp && !pp.moved && performance.now() - pg.t >= hold) {
      const r = this.canvas.getBoundingClientRect(), d = this.renderer.dpr;
      this.openWheel(pp, pp.x / d + r.left, pp.y / d + r.top);
    }
    // A right-click held still: the wheel opens and stays for a click (#402).
    const rh = this.rightHold;
    const rp = rh ? this.ptrs.get(rh.id) : undefined;
    if (rh && !rp) this.rightHold = null;
    else if (rh && rp && rightHoldOpens(performance.now() - rh.t, rp.moved)) {
      this.rightHold = null;
      const r = this.canvas.getBoundingClientRect(), d = this.renderer.dpr;
      this.flagWheel.hold(rp.sx / d + r.left, rp.sy / d + r.top, (k) => this.game?.ping(rh.wx, rh.wy, this.pickRadius(), k));
    }

    if (this.hoverPos) {
      const [wx, wy] = this.world(this.hoverPos[0], this.hoverPos[1]);
      this.game.cursor = [wx, wy];
      if (this.painting && this.enabled) {
        const r = (34 * this.renderer.dpr) / this.camera.zoom;
        this.game.brush = { x: wx, y: wy, r };
        this.game.paintSelect(wx, wy, r);
      }
      const n = this.game.nestAt(wx, wy);
      this.game.hoverNest = n ? n.id : -1;
      // armed to draw a wall (#534): a cell cursor, so the next drag reads as drawing, not a box
      this.canvas.style.cursor = this.game.walls.armed ? 'cell' : n || this.game.groups?.over ? 'pointer' : 'crosshair';
    }
  }

  reset(): void {
    this.endPing(false);
    this.endKeyPing(false);
    this.dropHeld();
    this.swallow = -1;
    this.rightHold = null;
    this.stopPaint();
    this.wallPtr = -1;
    this.game?.groups?.drop();
    this.ptrs.clear();
    this.keys.clear();
    this.codes.clear();
    this.endBox(false);
    this.panning = false;
  }
}
