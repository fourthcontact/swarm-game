/**
 * Alerts on screen (#523): a pulsing ring on your nests under attack, big
 * enough to read zoomed out, and where the HUD puts each alert's marker (by
 * the nest, or at the screen edge pointing to it). Also the faint mark on an
 * enemy's weak spot near your army. Client only: it reads the world and
 * issues nothing itself; quick defend goes out through the view's `order`.
 */
import type { Camera } from '../../render/camera';
import type { Renderer } from '../../render/renderer';
import { TICK_HZ } from '../../sim/constants';
import type { World } from '../../sim/world';
import { PING_RGB } from '../../ui/common/pingicons';
import { PING_KINDS } from '../../sim/pings';
import { Alerts, type Alert } from '../alerts';
import { defendOrder, weakSpot, type MoveCommand } from '../defend';
import { edgeAt, type Edge } from './markers';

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
}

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
  private readonly sends = new Map<number, number>();
  private countAt = -1e9;
  /** the alert the jump key showed last, for the next press */
  private jumped = -1;
  private readonly edge: Edge = { x: 0, y: 0, dx: 0, dy: 0, rot: 0 };
  private readonly pt = new Float64Array(2);
  private readonly scratch: number[] = [];

  constructor(private readonly camera: Camera, private readonly renderer: Renderer) {}

  /**
   * Each frame, after the world steps: read `viewer`'s alerts (-1: none, e.g.
   * watching nobody). Returns those announced now, for a sound.
   */
  update(w: World, viewer: number, time: number, defend: boolean): Alert[] {
    const said = this.alerts.update(w, viewer);
    if (time - this.countAt >= COUNT_EVERY) {
      this.countAt = time;
      this.sends.clear();
      if (defend) for (const a of this.alerts.shown) if (!a.lost) this.sends.set(a.id, this.order(w, viewer, a)?.units.length ?? 0);
    }
    this.updateWeak(w, viewer, time);
    this.place(w);
    return said;
  }

  /** The quick-defend order for alert `id`, or null when it's gone or no dots can come. */
  defend(w: World, viewer: number, id: number): MoveCommand | null {
    const a = this.alerts.list.find((x) => x.id === id);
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
      // faint and slow: a suggestion, not an alarm
      const k = clamp((time - this.weakAt) / 0.6, 0, 1) * (0.7 + 0.3 * Math.sin(time * 2));
      const rad = Math.max(n.r * 1.7, min);
      r.shape(true, n.x, n.y, rad, 0, 1, time * 0.4, (1.5 * r.dpr) / this.camera.zoom / rad, WEAK_RGB, Math.round(70 * k));
    }
  }

  private order(w: World, viewer: number, a: Alert): MoveCommand | null {
    const busy = this.alerts.list.filter((x) => x !== a && !x.lost).flatMap((x) => x.nests);
    return defendOrder(w, viewer, a.nest, a.attackers, busy);
  }

  private updateWeak(w: World, viewer: number, time: number): void {
    const n = this.weak >= 0 ? w.nests[this.weak] : null;
    // gone once taken or no longer an enemy's; else held a while even if the odds shift
    if (n && (viewer < 0 || n.owner < 0 || !w.hostile(n.owner, viewer))) this.dropWeak(time);
    if (time - this.weakLook < WEAK_EVERY) return;
    this.weakLook = time;
    if (viewer < 0) return;
    const spot = this.alerts.list.some((a) => !a.lost) ? -1 : weakSpot(w, viewer, this.scratch);
    if (this.weak >= 0) {
      // your own fight comes first, and a spot that's no longer weak goes after its hold
      if (spot !== this.weak && time - this.weakAt >= WEAK_HOLD) this.dropWeak(time);
      return;
    }
    if (spot >= 0 && time - this.weakEnd >= WEAK_REST) {
      this.weak = spot;
      this.weakAt = time;
    }
  }

  private dropWeak(time: number): void {
    this.weak = -1;
    this.weakEnd = time;
  }

  /** Where each alert's marker goes this frame. */
  private place(w: World): void {
    const out = this.spots, c = this.camera, d = this.renderer.dpr, tick = w.tick;
    out.length = 0;
    const vw = c.viewW / d, vh = c.viewH / d;
    // the camera knows how much of the view the HUD's bars cover
    const top = c.inset.top / d + EDGE_PAD, bottom = vh - c.inset.bottom / d - EDGE_PAD;
    for (const a of this.alerts.shown) {
      const life = this.alerts.life(a, tick);
      if (life <= 0) continue;
      const p = c.toScreenInto(a.x, a.y, this.pt);
      const sx = p[0] / d, sy = p[1] / d;
      const e = this.edge;
      const edge = edgeAt(vw, vh, sx, sy, e, 0);
      const x = edge ? clamp(e.x, EDGE_X, vw - EDGE_X) : sx;
      const y = edge ? clamp(e.y, top, Math.max(top, bottom)) : sy;
      out.push({ id: a.id, nest: a.nest, x, y, edge, rot: edge ? e.rot : 0, life, lost: a.lost, send: this.sends.get(a.id) ?? 0, age: a.said >= 0 ? (tick - a.said) / TICK_HZ : 0 });
    }
  }
}
