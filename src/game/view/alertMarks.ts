/**
 * Alerts on screen (#523): a pulsing ring on your nests under attack, big
 * enough to read zoomed out, and where the HUD puts each alert's marker (by
 * the nest, or at the screen edge pointing to it). Also the weak spot assist
 * (a setting, off by default): a green ring and marker on an enemy nest your
 * idle dots could take now, with a button to strike it. Client only: it reads
 * the world, and quick defend and a strike go out through the view's `order`
 * as ordinary `move`s.
 */
import type { Camera } from '../../render/camera';
import type { Renderer } from '../../render/renderer';
import type { Rings } from '../../render/particles';
import type { AudioEngine } from '../../audio/engine';
import type { Command } from '../../sim/commands';
import { TICK_HZ } from '../../sim/constants';
import type { World } from '../../sim/world';
import { PING_RGB } from '../../ui/common/pingicons';
import { PING_KINDS } from '../../sim/pings';
import { Alerts, type Alert } from '../alerts';
import { defendOrder, strikeOrder, weakSpot, type MoveCommand } from '../defend';
import { weakSpots } from '../weakSpots';
import { edgeAt, type Edge } from './markers';

/** What the alerts need from the game view. */
export interface AlertHost {
  readonly world: World;
  /** whose nests to watch: you, the player followed while watching, or -1 */
  readonly viewer: number;
  /** watching, not playing: no sound, no quick defend */
  readonly spectating: boolean;
  /** orders can go out now */
  readonly canOrder: boolean;
  /** watching: stop following, so the camera stays where the jump put it */
  unfollow(): void;
  order(cmd: Command): boolean;
  /** seconds an order ring lasts: until the order is expected to run */
  readonly ringDur: number;
}

/** Where the HUD shows one alert. Positions in CSS px. */
export interface AlertSpot {
  id: number;
  nest: number;
  x: number;
  y: number;
  /** off screen: the marker sits at the edge, pointing `rot` (radians, 0 up) */
  edge: boolean;
  rot: number;
  /** 1 while live, falling to 0 as it fades */
  life: number;
  /** a nest of it fell */
  lost: boolean;
  /** dots quick defend would send now (0: none can) */
  send: number;
  /** seconds since it was last announced: a fresh one pops */
  age: number;
  /** the weak spot assist's marker, not an alert: `send` is the strike's dots */
  weak: boolean;
}

/** The weak spot's marker id: alerts' ids are 0 and up. */
export const WEAK_ID = -1;

const ATTACK = PING_RGB[PING_KINDS.indexOf('attack')];
const WEAK_RGB = PING_RGB[PING_KINDS.indexOf('going')];
/** How far in from the sides an edge marker sits, and how far past the HUD's top and bottom bars (CSS px): room for its shield. */
const EDGE_X = 44, EDGE_PAD = 34;
/** The ring on a nest is at least this big on screen (CSS px), so it reads zoomed out. */
const RING_MIN = 16;
/** How often (s) the dots quick defend would send are counted again: a walk over every unit. */
const COUNT_EVERY = 0.25;
/** A weak spot shows at least this long (s), and the next waits this long after it goes. */
const WEAK_HOLD = 8, WEAK_REST = 20;
/** How often (s) to look for a weak spot. */
const WEAK_EVERY = 1;
/**
 * The strike button, and quick defend's shield, stay this long (s) after
 * their order stops adding up (playtest, #523): a defender wandering in or a
 * dot that hasn't quite settled made them blink on and off. Pressed then,
 * they send the last order.
 */
const GRACE = 2;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export class AlertMarks {
  readonly alerts = new Alerts();
  /** this frame's spots, reused */
  readonly spots: AlertSpot[] = [];
  /** the enemy nest marked as a weak spot (-1: none) */
  weak = -1;
  private weakAt = -1e9;
  private weakEnd = -1e9;
  private weakLook = -1e9;
  /** the last strike on the weak spot that added up, and when */
  private weakOrder: MoveCommand | null = null;
  private weakOkAt = -1e9;
  /** per alert id: the last quick-defend order that found dots, and when */
  private readonly held = new Map<number, { order: MoveCommand; at: number }>();
  private countAt = -1e9;
  /** times the player looked at an alert: the tutorial's step on the jump key reads it */
  looks = 0;
  /** the alert the jump key showed last, for the next press */
  private jumped = -1;
  private readonly edge: Edge = { x: 0, y: 0, dx: 0, dy: 0, rot: 0 };
  private readonly pt = new Float64Array(2);
  private readonly scratch: number[] = [];

  constructor(
    private readonly camera: Camera,
    private readonly renderer: Renderer,
    private readonly rings: Rings,
    private readonly sfx: AudioEngine,
    private readonly host: AlertHost,
  ) {}

  /**
   * Each frame, after the world steps: read the viewer's alerts, and sound a
   * new one. Returns those announced now.
   */
  update(time: number): Alert[] {
    const h = this.host, w = h.world, viewer = h.viewer;
    const said = this.alerts.update(w, viewer);
    if (said.length && !h.spectating && said.some((a) => !a.lost)) this.sfx.ping(PING_KINDS.indexOf('danger'));
    if (time - this.countAt >= COUNT_EVERY) {
      this.countAt = time;
      this.countDefend(w, viewer, time);
      this.countWeak(w, viewer, time);
    }
    this.updateWeak(w, weakSpots() && !h.spectating ? viewer : -1, time);
    this.place(w, time);
    return said;
  }

  /** The jump key, or a tap on a marker: look at alert `id`, or the next one. */
  jump(id = -1): boolean {
    const a = id >= 0 ? this.find(id) : this.next();
    if (!a) return false;
    if (this.host.spectating) this.host.unfollow();
    this.camera.focus(a.x, a.y);
    this.looks++;
    return true;
  }

  /** Quick defend: send the nearest idle dots to alert `id` (-1: the one in view). False when none could go. */
  send(id = -1): boolean {
    const h = this.host;
    const a = id >= 0 ? this.find(id) : this.inView();
    const cmd = a && h.canOrder ? (this.defend(h.world, h.viewer, a.id) ?? this.held.get(a.id)?.order ?? null) : null;
    if (!cmd || !h.order(cmd)) return false;
    // sent: don't hold this order for another press
    this.held.delete(a!.id);
    const n = h.world.nests[cmd.nest];
    this.rings.add({ x: n.x, y: n.y, r0: n.r * 1.8, r1: n.r * 1.1, dur: h.ringDur, c: PING_RGB[PING_KINDS.indexOf('defend')], thick: 2.5 });
    this.sfx.order();
    return true;
  }

  /** Look at the weak spot. */
  lookWeak(): boolean {
    const n = this.weak >= 0 ? this.host.world.nests[this.weak] : null;
    if (!n) return false;
    this.camera.focus(n.x, n.y);
    return true;
  }

  /** The weak spot's button: strike it with the dots it showed. The mark goes once the order is out. */
  strikeWeak(): boolean {
    const h = this.host;
    const cmd = this.weak >= 0 && h.canOrder ? (this.strike(h.world, h.viewer) ?? this.weakOrder) : null;
    if (!cmd || !h.order(cmd)) return false;
    const n = h.world.nests[cmd.nest];
    this.rings.add({ x: n.x, y: n.y, r0: n.r * 1.8, r1: n.r * 1.1, dur: h.ringDur, c: WEAK_RGB, thick: 2.5 });
    this.sfx.order();
    this.dropWeak(this.weakLook);
    return true;
  }

  /** Quick defend's order for each alert shown, held through a short gap: see GRACE. */
  private countDefend(w: World, viewer: number, time: number): void {
    const live = new Set<number>();
    if (this.host.canOrder)
      for (const a of this.alerts.shown) {
        if (a.lost) continue;
        live.add(a.id);
        const o = this.order(w, viewer, a);
        if (o) this.held.set(a.id, { order: o, at: time });
      }
    for (const [id, x] of this.held) if (!live.has(id) || time - x.at > GRACE) this.held.delete(id);
  }

  /** The strike, held through a short gap: see GRACE. */
  private countWeak(w: World, viewer: number, time: number): void {
    const o = this.weak >= 0 && this.host.canOrder ? this.strike(w, viewer) : null;
    if (o) (this.weakOrder = o), (this.weakOkAt = time);
    else if (this.weak < 0 || time - this.weakOkAt > GRACE) this.weakOrder = null;
  }

  /** Dots the weak spot's button shows. */
  get weakSend(): number {
    return this.weakOrder?.units.length ?? 0;
  }

  private strike(w: World, viewer: number): MoveCommand | null {
    return strikeOrder(w, viewer, this.weak, this.busy(null), this.scratch);
  }

  /** Nests of the viewer's under attack, but alert a's. */
  private busy(a: Alert | null): number[] {
    return this.alerts.list.filter((x) => x !== a && !x.lost).flatMap((x) => x.nests);
  }

  private find(id: number): Alert | null {
    return this.alerts.list.find((x) => x.id === id) ?? null;
  }

  /** The quick-defend order for alert `id`, or null when it's gone or no dots can come. */
  defend(w: World, viewer: number, id: number): MoveCommand | null {
    const a = this.find(id);
    return a && !a.lost ? this.order(w, viewer, a) : null;
  }

  /**
   * The jump key: the newest alert, then on each press the next one. Returns
   * the alert to look at, or null when there are none.
   */
  next(): Alert | null {
    const list = this.alerts.byRecent();
    if (!list.length) return null;
    const i = list.findIndex((a) => a.id === this.jumped);
    // a new alert since the last press: go there first
    const a = i < 0 || list[0].said > (list[i].said ?? 0) ? list[0] : list[(i + 1) % list.length];
    this.jumped = a.id;
    return a;
  }

  /** The alert the camera is on (its nest is on screen), for Shift+the jump key; the latest one otherwise. */
  inView(): Alert | null {
    const c = this.camera;
    for (const a of this.alerts.byRecent()) {
      const p = c.toScreenInto(a.x, a.y, this.pt);
      if (p[0] >= 0 && p[1] >= 0 && p[0] <= c.viewW && p[1] <= c.viewH) return a;
    }
    return this.alerts.byRecent()[0] ?? null;
  }

  /** Each frame, with the world: the rings on nests under attack, and the weak spot's mark. */
  draw(w: World, time: number): void {
    const r = this.renderer, min = (RING_MIN * r.dpr) / this.camera.zoom;
    const tick = w.tick;
    for (const a of this.alerts.shown) {
      const life = this.alerts.life(a, tick);
      if (life <= 0) continue;
      for (const id of a.nests) {
        const n = w.nests[id];
        // a quick beat while it's being hit, slower and dimmer once it's quiet or lost
        const hot = this.alerts.nestAge(id, tick) < 1;
        const beat = 0.5 + 0.5 * Math.sin(time * (hot ? 9 : 4));
        const rad = Math.max(n.r * 1.5, min) * (1 + 0.12 * beat);
        const alpha = Math.round(life * (a.lost ? 120 : hot ? 150 + 90 * beat : 110));
        r.shape(true, n.x, n.y, rad, 0, 1, 0, (2.5 * r.dpr) / this.camera.zoom / rad, ATTACK, alpha);
      }
    }
    if (this.weak >= 0) {
      const n = w.nests[this.weak];
      if (!n) return;
      // as plain as an alert's ring, but green and slow: an offer, not an alarm
      const k = clamp((time - this.weakAt) / 0.6, 0, 1);
      const beat = 0.5 + 0.5 * Math.sin(time * 2.5);
      const rad = Math.max(n.r * 1.6, min) * (1 + 0.08 * beat);
      r.shape(true, n.x, n.y, rad, 0, 1, 0, (2.5 * r.dpr) / this.camera.zoom / rad, WEAK_RGB, Math.round(k * (130 + 80 * beat)));
    }
  }

  private order(w: World, viewer: number, a: Alert): MoveCommand | null {
    return defendOrder(w, viewer, a.nest, a.attackers, this.busy(a));
  }

  private updateWeak(w: World, viewer: number, time: number): void {
    const n = this.weak >= 0 ? w.nests[this.weak] : null;
    // gone once taken or no longer an enemy's; else held a while even if the odds shift
    if (n && (viewer < 0 || n.owner < 0 || !w.hostile(n.owner, viewer))) this.dropWeak(time);
    if (time - this.weakLook < WEAK_EVERY) return;
    this.weakLook = time;
    if (viewer < 0) return;
    if (this.weak >= 0) {
      // after its hold, it goes once its strike has stopped adding up for GRACE, not on one bad look
      if (!this.weakOrder && time - this.weakAt >= WEAK_HOLD) this.dropWeak(time);
      return;
    }
    if (time - this.weakEnd < WEAK_REST) return;
    // It shows while you defend too (playtest): the strike only takes dots quick defend's rules would spare.
    const spot = weakSpot(w, viewer, this.busy(null), this.scratch)?.nest ?? -1;
    if (spot >= 0) {
      this.weak = spot;
      this.weakAt = time;
      this.weakOrder = null;
      this.countWeak(w, viewer, time);
    }
  }

  private dropWeak(time: number): void {
    this.weak = -1;
    this.weakOrder = null;
    this.weakEnd = time;
  }

  /** Where each alert's marker, and the weak spot's, goes this frame. */
  private place(w: World, time: number): void {
    const out = this.spots, tick = w.tick;
    out.length = 0;
    for (const a of this.alerts.shown) {
      const life = this.alerts.life(a, tick);
      if (life <= 0) continue;
      this.spot(a.x, a.y, { id: a.id, nest: a.nest, life, lost: a.lost, send: this.held.get(a.id)?.order.units.length ?? 0, age: a.said >= 0 ? (tick - a.said) / TICK_HZ : 0, weak: false });
    }
    const n = this.weak >= 0 ? w.nests[this.weak] : null;
    if (n) this.spot(n.x, n.y, { id: WEAK_ID, nest: n.id, life: 1, lost: false, send: this.weakSend, age: time - this.weakAt, weak: true });
  }

  /** Adds the spot for a marker at world (wx, wy): on it, or at the screen's edge pointing to it. */
  private spot(wx: number, wy: number, s: Omit<AlertSpot, 'x' | 'y' | 'edge' | 'rot'>): void {
    const c = this.camera, d = this.renderer.dpr;
    const vw = c.viewW / d, vh = c.viewH / d;
    // The camera knows how much of the view the HUD's bars cover: a nest under
    // a bar counts as off screen, so its marker comes out from under it.
    const il = c.inset.left / d, it = c.inset.top / d, ir = c.inset.right / d, ib = c.inset.bottom / d;
    const top = it + EDGE_PAD, bottom = vh - ib - EDGE_PAD;
    const p = c.toScreenInto(wx, wy, this.pt);
    const sx = p[0] / d, sy = p[1] / d;
    const e = this.edge;
    const edge = edgeAt(vw - il - ir, vh - it - ib, sx - il, sy - it, e, 0);
    e.x += il;
    e.y += it;
    const x = edge ? clamp(e.x, il + EDGE_X, Math.max(il + EDGE_X, vw - ir - EDGE_X)) : sx;
    const y = edge ? clamp(e.y, top, Math.max(top, bottom)) : sy;
    this.spots.push({ ...s, x, y, edge, rot: edge ? e.rot : 0 });
  }
}
