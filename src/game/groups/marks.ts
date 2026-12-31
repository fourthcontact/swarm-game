/**
 * Groups on screen (#456): a small label of fixed size under each
 * of your groups, saying how many of each kind it holds, readable when the
 * dots are not. Click it to select the group, click one shape for that kind,
 * and once selected, drag from it to send the dots. A drag from any other
 * label draws a box, as it would beside it. It fades once you zoom in far enough to
 * read the dots, or out until labels would cover the map. Also draws the trouble glow (glow.ts).
 *
 * Labels take no pointer events: the input controller asks `press` first, as
 * it does for flag badges (#439), so a right-click, the wheel or a pinch over
 * one still reaches the map. Client only: it selects and sends through the
 * view, as ordinary `move`s.
 *
 * The labels can be switched off for Rush and for Tactical (setting.ts). The
 * glow, and what the presses ask here besides, go on without them.
 */
import './groups.css';
import { DOUBLE_TAP_MS, DOUBLE_TAP_PX } from '../../input/loose';
import { snapNest } from '../../input/snap';
import type { Selection } from '../../input/selection';
import type { Camera } from '../../render/camera';
import { DRAW } from '../../render/drawSize';
import { MATCH_HEX, MATCH_RGB } from '../../render/palette';
import type { Renderer } from '../../render/renderer';
import type { Nest, World } from '../../sim/world';
import { setHtml, setStyle } from '../../ui/common/patch';
import { KIND_ICON } from '../../ui/hud/cards';
import { ALERT, type Alerts } from '../alerts';
import type { GameView } from '../view';
import { halfToward, nestAt } from '../view/selection';
import { beatOf, GLOWS, glowAt, worstOf } from './glow';
import { kindAt, labelAt, placeLabel, shapeOf, type Bounds, type Placed, type Spot } from './layout';
import { groupLabels, labelMode } from './setting';
import { closer, GroupTracker, type Group } from './track';

/** What the labels need from the game view. */
export interface GroupHost {
  readonly world: World;
  readonly human: number;
  readonly selection: Selection;
  /** orders can go out now: playing, and past GO */
  readonly canOrder: boolean;
  /** a power, Warp, Convert or a wall is armed: the next press is for the map */
  readonly busy: boolean;
  /** the labels are switched on for this kind of match */
  readonly labels: boolean;
  /** the start picker (#514) is open, under your start nest */
  readonly picking: boolean;
  /** the mouse, in the world */
  readonly cursor: readonly [number, number] | null;
  readonly alerts: Alerts | null;
  /** `half`: it's half of a group (a second tap on its label) */
  select(units: number[], additive: boolean, half?: boolean): void;
  send(x: number, y: number): void;
}

/** The touch layout, off the page's class: this is asked every frame. */
const isMobile = (): boolean => document.body.classList.contains('mobile');

/** World ticks between two looks for groups. */
const LOOK = 6;
/** A label hangs from the dots this near (world px) the group's thickest part, so a strung-out group's label sits on dots. */
const BODY = 90;
/** Dots read on their own from here (CSS px per world unit: a Swarmer is 4.4 across): the label fades between these. */
const FADE_FROM = 1.5, FADE_TO = 2.1;
/** And they fade out between these as you zoom out, where they would cover the map: one height above the dots on every map. Higher up on a phone, whose view is narrower. */
const FAR = { desktop: [1.06, 0.89], phone: [0.5, 0.42] };
/** Rush opens farther out than that: its labels are up in the opening view of every map but a Giant one, and gone by the whole of a Medium one. */
const RUSH = { desktop: [0.55, 0.43], phone: [0.41, 0.34] };
/** With the smaller dots of the `small` rule: up until about the closest view, and gone by the close camera's widest. */
const SMALL = { near: [5.8, 7], desktop: [1.44, 1.21], phone: [1.09, 0.94] };
/** How solid the labels are at `px` CSS px per world unit. */
export const solidAt = (px: number, phone: boolean, rush = false): number => {
  const small = DRAW.dot < 1, far = small ? SMALL : rush ? RUSH : FAR, [from, to] = phone ? far.phone : far.desktop;
  const [read, gone] = small ? SMALL.near : [FADE_FROM, FADE_TO];
  return Math.max(0, Math.min(1, (gone - px) / (gone - read), (px - to) / (from - to)));
};
/** World px from a convert machine's middle to its foot, and what the rows of dots under it take. */
const CONVERT_ROW = 22;
/** In from the edge of the view (CSS px). */
const INSET = 4;
/** The camera comes at least this close (CSS px per world unit), so a phone can zoom in until the labels are gone. */
const CLOSEST = 2.2;
/** Extra room around a label for a finger, with nothing selected: with dots selected, a tap beside it is an order. */
const FINGER = 9;
/** A second click this soon (ms) and near (device px) after one on a label is spent, wherever the label has moved. */
const AGAIN = 320, AGAIN_PX = 20;
/** A finger's second tap on a label halves it, so only a bounce this soon (ms) is spent. */
const BOUNCE = 100;

interface Label extends Placed {
  g: Group;
  /** the dots it hangs from */
  body: number[];
  /** the group's middle, and how far its dots reach above and below it on screen: world px, eased */
  mx: number;
  my: number;
  up: number;
  down: number;
  /** the side it hangs on: see placeLabel */
  side: number;
  /** kinds mostly selected, as bits */
  lit: number;
  /** placed this frame */
  on: boolean;
  el: HTMLElement | null;
}

/** A press that began on a label. `dead`: cancelled, so the rest of it does nothing. `spent`: the second of a double click, so only a drag counts. */
interface Held {
  id: number;
  touch: boolean;
  label: number;
  units: number[];
  /** pressed on a group already selected */
  own: boolean;
  /** the cell pressed (a kind, or -1), and whether its dots were just what was selected: a second tap keeps half of them */
  kind: number;
  whole: boolean;
  moved: boolean;
  dead: boolean;
  spent: boolean;
  x: number;
  y: number;
}

export class GroupMarks {
  private readonly tracker = new GroupTracker();
  private readonly labels = new Map<number, Label>();
  /** the labels placed this frame */
  private shown: Label[] = [];
  private held: Held | null = null;
  private last = { t: -1e9, x: 0, y: 0 };
  /** what the last touch order let go of, and where that tap was (device px), for the second of a double tap */
  private gone = { t: -1e9, x: 0, y: 0, units: [] as number[], nests: [] as number[], half: null as GroupMarks['half'] };
  /** the half a second tap kept, by label and cell */
  private half: { label: number; kind: number; units: Set<number> } | null = null;
  private lookAt = -LOOK;
  private time = 0;
  private hover: Label | null = null;
  private layer: HTMLElement | null = null;
  private readonly glows: { el: HTMLElement; nest: number; k: number; beat: number }[] = [];
  /** nests on screen this frame, CSS px */
  private spots: Spot[] = [];
  private readonly still = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly pt = new Float64Array(2);

  constructor(
    private readonly camera: Camera,
    private readonly renderer: Renderer,
    private readonly h: GroupHost,
  ) {}

  /** The mouse is on a label. */
  get over(): boolean {
    return !!this.hover;
  }

  /** The labels a press can hit: none once they are more than half faded, so one you can hardly see never takes a click. */
  private get solid(): Label[] {
    return this.h.labels && this.alpha > 0.5 ? this.shown : [];
  }

  private get alpha(): number {
    return solidAt(this.camera.zoom / this.renderer.dpr, isMobile(), labelMode(this.h.world.rules) === 'rush');
  }

  /** Every frame, once the camera has moved: the labels, the line being dragged and the glow, in the HUD's `root`. */
  frame(root: HTMLElement, time: number): void {
    const h = this.h, w = h.world, dt = Math.min(0.1, Math.max(0, time - this.time));
    this.time = time;
    if (!this.layer) this.build(root);
    // under the HUD's panels and markers: those that load later go in first, so step back under them
    if (root.firstChild !== this.layer) root.prepend(this.layer!);
    const orders = h.canOrder, on = orders && h.labels;
    if (!on) {
      // switched off, out, watching, or over: no labels
      this.held = null;
      for (const l of this.labels.values()) l.on = false;
    }
    if (on && w.tick - this.lookAt >= LOOK) this.look(w);
    this.shown = on ? this.place(w, dt) : [];
    const c = h.cursor, d = this.renderer.dpr;
    this.hover = null;
    this.camera.closest = h.labels ? CLOSEST * d : 0;
    if (c && !isMobile() && !this.held && !h.busy) {
      const p = this.camera.toScreenInto(c[0], c[1], this.pt), home = this.homeAt(p[0] / d, p[1] / d);
      this.hover = home ?? (this.onNest(c[0], c[1]) ? null : labelAt(this.solid, p[0] / d, p[1] / d));
    }
    this.draw();
    if (this.held?.moved && !this.held.dead) this.line(this.held);
    this.glow(orders, dt);
  }

  /** The label at (x, y) (CSS px) of dots at home on a nest: with nests drawn smaller it hangs inside the nest's ground, and is still the label's. */
  private homeAt(x: number, y: number): Label | null {
    return DRAW.nest < 1 ? labelAt(this.solid.filter((l) => l.g.nest >= 0), x, y) : null;
  }

  /** On a nest of yours, or within `reach` (world px) of its middle: its clicks are the nest's, whatever label hangs over it. */
  onNest(x: number, y: number, reach = 0): boolean {
    return this.h.world.nests.some((n) => n.owner === this.h.human && (n.x - x) ** 2 + (n.y - y) ** 2 <= Math.max(n.r, reach) ** 2);
  }

  // ---- presses, from the input controller (device px) ----------------------

  /** A left button or a first finger went down. True when it's on a label, which then has the rest of the press. */
  press(id: number, x: number, y: number, touch: boolean): boolean {
    const h = this.h, d = this.renderer.dpr;
    this.held = null;
    if (!h.canOrder || h.busy || (touch && this.recent(x, y))) return false;
    const p = this.camera.toWorldInto(x, y, this.pt);
    // a finger's tap on any nest is the nest's, selected or not: a second tap that halves must not turn into an order
    if (!this.homeAt(x / d, y / d) && (this.onNest(p[0], p[1]) || (touch && nestAt(h.world, p[0], p[1])))) return false;
    const since = performance.now() - this.last.t;
    const near = since < AGAIN && Math.hypot(x - this.last.x, y - this.last.y) < AGAIN_PX * d;
    const cx = x / d, cy = y / d;
    // the selected group's own label keeps its slack, so a second tap in the same place finds it too
    const l = labelAt(this.solid, cx, cy, touch && h.selection.empty ? FINGER : 0) ?? (touch ? labelAt(this.solid.filter((o) => this.own(o, true)), cx, cy, FINGER) : null);
    if (!l) {
      if (near) this.held = { id, touch, label: -1, units: [], own: false, kind: -1, whole: false, moved: false, dead: false, spent: true, x, y };
      return near;
    }
    const spent = near && (!touch || since < BOUNCE);
    const kind = kindAt(l, cx - l.x);
    const units = kind < 0 ? l.g.uids : l.g.uids.filter((u) => this.kind(u) === kind);
    // An untouched opening view is fitted again when the HUD changes size, as it does on selecting: hold it still, so the labels don't slide away from the pointer.
    this.camera.pan(0, 0, false);
    this.held = { id, touch, label: l.id, units: [...units], own: this.own(l, touch), kind, whole: touch && this.whole(l.id, kind, units), moved: false, dead: false, spent, x, y };
    return true;
  }

  /** The pointer moved; `moved`: far enough for a drag. True while the press is a label's: a drag from one not selected is a box, from here on. */
  move(id: number, x: number, y: number, moved: boolean, buttons: number): boolean {
    const a = this.held;
    if (a?.id !== id) return false;
    a.x = x;
    a.y = y;
    a.moved ||= moved;
    if (a.moved && !a.own && !a.dead) {
      this.held = null;
      return false;
    }
    // the right button pressed mid-drag cancels it
    if (buttons & 2) a.dead = true;
    return true;
  }

  /** Released: select, or send. False when the press wasn't a label's. */
  up(id: number, x: number, y: number, additive: boolean): boolean {
    const a = this.held, h = this.h;
    if (a?.id !== id) return false;
    this.held = null;
    if (a.dead) return true;
    const d = this.renderer.dpr, l = this.labels.get(a.label);
    if (!a.moved || (l?.on && labelAt([l], x / d, y / d, FINGER))) {
      if (a.spent) return true;
      if (a.moved) return true;
      this.last = { t: performance.now(), x, y };
      // a phone has no Shift+Z: tapping the selected label again keeps half, and once more takes them all back
      const half = a.whole && !additive ? halfToward(h.world, a.units, ...this.front(a.units)) : null;
      h.select(half ?? a.units, additive, !!half);
      this.half = half && { label: a.label, kind: a.kind, units: new Set(half) };
      return true;
    }
    // let go over the HUD's bars: never mind
    const v = this.view();
    if (x / d < v.l - INSET || y / d < v.t - INSET || x / d > v.r + INSET || y / d > v.b + INSET) return true;
    const [tx, ty] = this.target(a);
    h.send(tx, ty);
    if (a.touch) this.release();
    return true;
  }

  /**
   * A finger's order went out: let go of what it moved, so the next tap picks
   * something new: with labels, picking the group again is one tap, where
   * letting go took the deselect button. (x, y): where it was tapped.
   */
  release(x = NaN, y = NaN): void {
    const s = this.h.selection;
    if (!this.h.canOrder) return;
    this.gone = { t: performance.now(), x, y, units: [...s.units], nests: [...s.nests], half: this.half };
    this.half = null;
    // the HUD shrinks as the selection goes: hold an untouched opening view still, as `press` does
    this.camera.pan(0, 0, false);
    s.clear();
  }

  /** Is a tap here the second of a double one, whose first gave an order? */
  private recent(x: number, y: number): boolean {
    const g = this.gone;
    return performance.now() - g.t < DOUBLE_TAP_MS && Math.hypot(x - g.x, y - g.y) < DOUBLE_TAP_PX;
  }

  /** The second tap of a double one (#505) is an order for the same dots: take them back up. True if it was. */
  regrab(x: number, y: number): boolean {
    if (!this.recent(x, y)) return false;
    const w = this.h.world;
    this.h.selection.set(this.gone.units.filter((u) => w.uidToSlot.has(u)), this.gone.nests, false);
    this.half = this.gone.half;
    return !this.h.selection.empty;
  }

  /** Cancel a press under way (Esc, a second finger). True if one was. */
  drop(): boolean {
    if (!this.held || this.held.dead) return false;
    return (this.held.dead = true);
  }

  /** The press turned into something else (the flag wheel): it's no label's any more. */
  letGo(): void {
    this.held = null;
  }

  /** Its group is selected, or (`touch`) the half kept of it is. */
  private own(l: Label, touch: boolean): boolean {
    return l.lit > 0 || (touch && this.halved(l.id));
  }

  /** The selection is still the half kept of this label's group, and the rest is still there: once sent off, the half may be all of it. */
  private halved(label: number): boolean {
    const h = this.half, sel = this.h.selection.units;
    if (h?.label !== label) return false;
    const g = this.labels.get(label)?.g, all = !g ? 0 : h.kind < 0 ? g.uids.length : g.counts[h.kind];
    return sel.size > 0 && sel.size < all && [...sel].every((u) => h.units.has(u));
  }

  /** The selection is these dots and no others, or most of them: newborns join all the time. */
  private whole(label: number, kind: number, units: readonly number[]): boolean {
    const sel = this.h.selection.units;
    if (units.length < 2 || sel.size * 5 <= units.length * 3 || (this.half?.kind === kind && this.halved(label))) return false;
    const of = new Set(units);
    return [...sel].every((u) => of.has(u));
  }

  /** A point past these dots from your nearest nest: the half that goes is the one in front. At home on it, toward the map's middle. */
  private front(units: readonly number[]): [number, number] {
    const w = this.h.world;
    let x = 0, y = 0, n = 0;
    for (const u of units) {
      const s = w.uidToSlot.get(u);
      if (s !== undefined) (x += w.x[s]), (y += w.y[s]), n++;
    }
    (x /= n || 1), (y /= n || 1);
    let home: Nest | null = null, best = Infinity;
    for (const o of w.nests) {
      const d = (o.x - x) ** 2 + (o.y - y) ** 2;
      if (o.owner === this.h.human && d < best) (home = o), (best = d);
    }
    return home && best > (home.r * 2) ** 2 ? [2 * x - home.x, 2 * y - home.y] : [w.width / 2, w.height / 2];
  }

  // ---- drawing -------------------------------------------------------------

  private kind(u: number): number {
    const w = this.h.world, s = w.uidToSlot.get(u);
    return s === undefined ? -1 : w.kind[s];
  }

  private look(w: World): void {
    this.lookAt = w.tick;
    const phone = isMobile(), live = new Set<number>();
    for (const g of this.tracker.update(w, this.h.human)) {
      if (!g.shown) continue;
      live.add(g.id);
      const shape = shapeOf(g.counts, phone);
      const l = this.labels.get(g.id);
      if (l) Object.assign(l, shape, { g });
      else this.labels.set(g.id, { ...shape, id: g.id, g, body: [], x: 0, y: 0, mx: NaN, my: 0, up: 0, down: 0, side: 0, lit: 0, on: false, el: null });
      this.settle(w, this.labels.get(g.id)!);
    }
    for (const [id, l] of this.labels) {
      if (live.has(id)) continue;
      l.el?.remove();
      this.labels.delete(id);
    }
  }

  /** Find the thickest part of the group near where its label hangs already. */
  private settle(w: World, l: Label): void {
    const slots = l.g.uids.map((u) => w.uidToSlot.get(u)!);
    let x = l.mx, y = l.my;
    if (Number.isNaN(x)) {
      x = y = 0;
      for (const i of slots) (x += w.x[i] / slots.length), (y += w.y[i] / slots.length);
    }
    let body = slots;
    for (let k = 0; k < 4; k++) {
      let near = slots.filter((i) => (w.x[i] - x) ** 2 + (w.y[i] - y) ** 2 <= (BODY * closer(w)) ** 2);
      // nobody there (it split, or it's a ring): start from the nearest dot
      if (!near.length) near = [slots.reduce((a, b) => ((w.x[b] - x) ** 2 + (w.y[b] - y) ** 2 < (w.x[a] - x) ** 2 + (w.y[a] - y) ** 2 ? b : a))];
      body = near;
      x = near.reduce((a, i) => a + w.x[i], 0) / near.length;
      y = near.reduce((a, i) => a + w.y[i], 0) / near.length;
    }
    l.body = body.map((i) => w.uid[i]);
  }

  /** The part of the view the HUD leaves free, CSS px. */
  private view(): Bounds {
    const c = this.camera, i = c.inset, d = this.renderer.dpr;
    return { l: i.left / d + INSET, t: i.top / d + INSET, r: (c.viewW - i.right) / d - INSET, b: (c.viewH - i.bottom) / d - INSET };
  }

  private place(w: World, dt: number): Label[] {
    const out: Label[] = [], cam = this.camera, d = this.renderer.dpr, view = this.view();
    const px = cam.zoom / d, picking = this.h.picking;
    for (const l of this.labels.values()) l.on = false;
    if (!this.alpha) return out;
    this.spots = w.nests.map((n) => {
      const p = cam.toScreenInto(n.x, n.y, this.pt);
      return { x: p[0] / d, y: p[1] / d, r: n.r * px };
    });
    // down the screen, in the world: the camera may be turned
    const down = [Math.sin(cam.angle), Math.cos(cam.angle)];
    const ease = 1 - Math.exp(-dt * 9);
    for (const g of this.tracker.groups) {
      const l = this.labels.get(g.id);
      if (!l || !g.shown || (picking && g.nest >= 0)) continue;
      let x = 0, y = 0, n = 0, low = -Infinity, high = Infinity;
      for (const u of l.body) {
        const i = w.uidToSlot.get(u);
        if (i === undefined) continue;
        x += w.x[i];
        y += w.y[i];
        const v = w.x[i] * down[0] + w.y[i] * down[1];
        low = Math.max(low, v);
        high = Math.min(high, v);
        n++;
      }
      if (!n) continue;
      x /= n;
      y /= n;
      const nest = g.nest >= 0 ? w.nests[g.nest] : null;
      // at home it hangs from the nest, which stands still
      if (nest) (x = nest.x), (y = nest.y);
      const mid = x * down[0] + y * down[1], rim = nest ? nest.r * 1.4 * DRAW.nest : 0;
      // a nest converting has its machine and the dots to come below it (ui/hud/convert.ts): hang under those
      const work = nest && w.converts?.find((c) => c.nest === nest.id);
      const foot = work ? Math.max(rim + 14 * DRAW.nest, (work.x - nest.x) * down[0] + (work.y - nest.y) * down[1] + CONVERT_ROW * DRAW.nest) + CONVERT_ROW * DRAW.nest : rim;
      const k = Number.isNaN(l.mx) ? 1 : ease;
      if (k === 1) l.mx = l.my = 0;
      l.mx += (x - l.mx) * k;
      l.my += (y - l.my) * k;
      l.up += (Math.max(mid - high, rim) - l.up) * k;
      l.down += (Math.max(low - mid, foot) - l.down) * k;
      const p = cam.toScreenInto(l.mx, l.my, this.pt);
      const sx = p[0] / d, sy = p[1] / d, r = Math.max(l.up, l.down) * px;
      if (sx < view.l - r || sx > view.r + r || sy < view.t - r || sy > view.b + r) continue;
      // a nest drawn smaller has its label by the building, inside its ground
      const spots = nest && DRAW.nest < 1 ? this.spots.map((s, k) => (k === g.nest ? { ...s, r: s.r * DRAW.nest } : s)) : this.spots;
      const at = placeLabel({ x: sx, y: sy, up: l.up * px, down: l.down * px, home: g.nest >= 0 }, l, view, spots, out, l.side);
      if (!at) continue;
      l.x = at.x;
      l.y = at.y;
      l.side = at.side;
      l.on = true;
      out.push(l);
    }
    return out;
  }

  private build(root: HTMLElement): void {
    const el = (this.layer = document.createElement('div'));
    el.className = 'groups';
    for (let k = 0; k < GLOWS; k++) {
      const g = document.createElement('i');
      g.className = 'trouble';
      el.append(g);
      this.glows.push({ el: g, nest: -1, k: 0, beat: 0 });
    }
    root.prepend(el);
  }

  private draw(): void {
    const { selection, world, human } = this.h;
    const alpha = this.alpha;
    const cur = this.h.cursor && this.hover ? this.camera.toScreenInto(this.h.cursor[0], this.h.cursor[1], this.pt)[0] / this.renderer.dpr : 0;
    for (const l of this.labels.values()) {
      if (!l.on) {
        if (l.el) setStyle(l.el, 'display', 'none');
        continue;
      }
      if (!l.el) {
        l.el = document.createElement('div');
        l.el.className = 'grp';
        this.layer!.append(l.el);
      }
      const got = [0, 0, 0, 0];
      if (selection.units.size) for (const u of l.g.uids) if (selection.units.has(u)) got[world.kind[world.uidToSlot.get(u) ?? 0]]++;
      l.lit = 0;
      // mostly: newborns joining a selected group don't put its cell out, but half of it, as Shift+Z leaves, isn't the group
      let lit = 0, sum = 0;
      got.forEach((n, k) => {
        sum += n;
        if (n > 0 && n * 5 > l.g.counts[k] * 3) (l.lit |= 1 << k), (lit += n);
      });
      // nor is a half that happens to hold all of a small kind
      if (lit * 2 <= sum) l.lit = 0;
      const half = this.half?.label === l.id && this.halved(l.id) ? this.half.kind : -2;
      if (half > -2) l.lit = 0;
      const hot = this.hover === l ? kindAt(l, cur - l.x) : -2;
      const all = l.cells.every((c) => c.kind < 0 || l.lit & (1 << c.kind));
      const held = this.held?.label === l.id && !this.held.dead;
      const lone = l.cells.length === 1;
      setHtml(
        l.el,
        l.cells
          .map((c) => {
            const lit = c.kind < 0 ? all : l.lit & (1 << c.kind);
            const h = hot === c.kind || hot === -1 || (lone && hot > -2);
            return `<span class="${lit ? 'lit' : ''}${h ? ' hot' : ''}${half === c.kind || (lone && half > -2) ? ' half' : ''}" style="width:${c.w}px">${c.kind < 0 ? '' : KIND_ICON[c.kind]}${c.n}</span>`;
          })
          .join(''),
      );
      l.el.classList.toggle('held', held);
      setStyle(l.el, 'display', '');
      setStyle(l.el, '--c', MATCH_HEX[human]);
      setStyle(l.el, 'width', `${l.w}px`);
      setStyle(l.el, 'transform', `translate(${l.x.toFixed(1)}px, ${l.y.toFixed(1)}px)`);
      setStyle(l.el, 'opacity', alpha.toFixed(2));
    }
  }

  /** Where a drag would send its dots: the nest under the pointer (near it, for a finger), else the point. */
  private target(a: Held): [number, number, number] {
    const p = this.camera.toWorldInto(a.x, a.y, this.pt);
    const nests = this.h.world.nests;
    const n = a.touch ? snapNest(nests, p[0], p[1], (24 * this.renderer.dpr) / this.camera.zoom) : nestAt(this.h.world, p[0], p[1]);
    return n ? [n.x, n.y, n.r * 1.5] : [p[0], p[1], 0];
  }

  /** The drag: a line from the group to where it would go. */
  private line(a: Held): void {
    const l = this.labels.get(a.label), r = this.renderer, u = r.dpr / this.camera.zoom;
    if (!l) return;
    const [x, y, ring] = this.target(a);
    const c = MATCH_RGB[this.h.human];
    r.beam(l.mx, l.my, x, y, c[0], c[1], c[2], 200, 2.5 * u);
    const rad = Math.max(ring, 11 * u);
    r.shape(true, x, y, rad, 0, 1, 0, (2.5 * u) / rad, c, 240);
  }

  private glow(on: boolean, dt: number): void {
    const alerts = on ? this.h.alerts : null, w = this.h.world, view = this.view(), d = this.renderer.dpr;
    const at = (n: Nest) => {
      const p = this.camera.toScreenInto(n.x, n.y, this.pt);
      return glowAt(view, p[0] / d, p[1] / d);
    };
    const want: { nest: Nest; k: number }[] = [];
    for (const a of alerts?.shown ?? []) {
      // faded by each nest's own quiet: the alert may go on for another
      const worst = worstOf(w, a, this.h.human, (n) => !!at(n), (n) => Math.max(0, Math.min(1, (ALERT.linger - alerts!.nestAge(n.id, w.tick)) / ALERT.fade)));
      if (worst) want.push(worst);
    }
    want.sort((a, b) => b.k - a.k || a.nest.id - b.nest.id).splice(GLOWS);
    for (const g of this.glows) if (g.k < 0.01 && !want.some((q) => q.nest.id === g.nest)) g.nest = -1;
    for (const q of want) {
      const free = this.glows.some((g) => g.nest === q.nest.id) ? null : this.glows.find((g) => g.nest < 0);
      if (free) free.nest = q.nest.id;
    }
    for (const g of this.glows) {
      // one whose nest is safe, lost or in view fades out where it is
      const q = want.find((o) => o.nest.id === g.nest);
      g.k += ((q?.k ?? 0) - g.k) * (1 - Math.exp(-dt * 7));
      g.beat += dt * beatOf(g.k);
      const beat = this.still.matches ? 1 : 0.78 + 0.22 * Math.sin(g.beat);
      const p = q && at(q.nest);
      if (p) setStyle(g.el, 'transform', `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)${p.side ? ' rotate(90deg)' : ''} scale(${(0.7 + 0.5 * g.k).toFixed(2)})`);
      setStyle(g.el, 'opacity', (g.k * beat).toFixed(2));
    }
  }
}

/** Put labels on `view`'s match. Here and not in the view, which is in the main chunk. */
export function startGroups(view: GameView): void {
  // not in the tutorial: its phone lesson sets a rally point from a drag over dots and nest
  if (view.mission) return;
  const mode = labelMode(view.world.rules);
  view.selection.dotsLead = true;
  view.groups = new GroupMarks(view.s.camera, view.s.renderer, {
    get world() { return view.world; },
    human: view.human,
    selection: view.selection,
    get canOrder() { return view.canOrder; },
    get busy() { return !!view.aim || view.warp.active || view.walls.armed || !!view.convert?.armed; },
    get labels() { return groupLabels(mode); },
    get picking() { return !!view.startPickAt; },
    get cursor() { return view.cursor; },
    get alerts() { return view.alerts?.alerts ?? null; },
    select: (units, additive, half) => view.pick(units, half ? 'half' : 'label', additive),
    send: (x, y) => void view.commandAt(x, y),
  });
}
