/**
 * Map pings and flags on screen (#402): a burst and a chirp when an ally's
 * flag lands, a slow pulse on the map while it lasts, and where the HUD puts
 * its icon (by the flag, or in an edge arrow while it's off screen). Your
 * team's flags only, and everyone's emotes (#406) unless you muted them.
 * Client only.
 */
import type { Camera } from '../../render/camera';
import type { Rings } from '../../render/particles';
import type { Renderer } from '../../render/renderer';
import { answerable, isEmote, PING, PING_KINDS, pingsFor, type Ping } from '../../sim/pings';
import { TICK_HZ } from '../../sim/constants';
import type { World } from '../../sim/world';
import { PING_RGB } from '../../ui/common/pingicons';
import { edgeAt, type Edge } from './markers';

/** Where the HUD shows one flag. Positions in CSS px. */
export interface PingSpot {
  id: number;
  k: number;
  /** who flagged it */
  p: number;
  x: number;
  y: number;
  /** off screen: the icon sits in an edge arrow pointing `rot` (radians, 0 up) */
  edge: boolean;
  rot: number;
  /** 1 while fresh, falling to 0 as it expires */
  life: number;
  /** seconds since it landed */
  age: number;
  /** allies' answer (#403): 1 someone said yes, -1 only noes, 0 none yet */
  ack: number;
  /** the viewer may answer it now (#439) */
  can: boolean;
  /** the viewer answered it (#439), or just sent their answer */
  mine: boolean;
  /** the pointer is on it and it can be answered (#439) */
  over: boolean;
}

/** Allies' answer to a flag (#403): a single yes is what matters ("help is coming"), so it wins over any noes. */
export const ackOf = (g: { yes: number; no: number }): number => (g.yes ? 1 : g.no ? -1 : 0);
/**
 * May `viewer` answer flag g (#439)? An ally's flag that asks something
 * (`answerable`), not their own, and only once: the sim's rules for `ack`.
 */
export const canAnswer = (w: World, viewer: number, g: Ping): boolean =>
  viewer >= 0 && g.p !== viewer && answerable(g.k) && !w.hostile(g.p, viewer) && !((g.yes | g.no) & (1 << viewer));

/** A flag badge's middle sits this many badge sizes above its spot on the map (ui/hud/pings.ts: translate -130%). */
const BADGE_RISE = 0.8;
/** The answer tick's middle, right of and above the badge's by this many badge sizes, and its radius (ui/hud/pings.css: .ping-ack). */
const TICK_AT = 0.4, TICK_R = 0.27;

/** The kinds whose colours a yes and a no take: Going's green, Attack's red. */
const ACK_YES = PING_KINDS.indexOf('going'), ACK_NO = PING_KINDS.indexOf('attack');

/** Seconds a flag takes to fade at the end of its life. */
const FADE = 1.2;
/** How far in from the screen's sides, top and bottom an off-screen flag sits (CSS px): clear of the HUD bars. */
const EDGE_X = 34;
const EDGE_TOP = 76;
const EDGE_BOTTOM = 120;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export class PingMarks {
  /** the newest flag already announced (-1: none yet, so a rejoin doesn't replay old ones) */
  private seen = -1;
  private readonly edge: Edge = { x: 0, y: 0, dx: 0, dy: 0, rot: 0 };
  private readonly pt = new Float64Array(2);
  private list: Ping[] = [];
  /** this frame's spots, reused */
  readonly spots: PingSpot[] = [];
  /** each live flag's answer last announced (#403) */
  private readonly acks = new Map<number, number>();
  /** answers that arrived in the last `update` (1 yes, -1 no), newest last */
  readonly answers: number[] = [];
  /**
   * Others' emotes hidden and silent (#406); your own still show. For this
   * match only: a mute kept for later would hide emotes where you can't
   * turn it off (the toggle is on the spectator's bar).
   */
  muted = false;
  /** flags the viewer said yes to (#439), kept until the flag goes: online, the answer lands a little later */
  readonly sent = new Set<number>();
  /** the flag badge under the mouse that can be answered (-1: none), from `pointer` each frame (#439) */
  hover = -1;
  private viewer = -1;
  /** the viewer may answer flags now: playing, not watching (#439) */
  private answering = false;

  constructor(
    private readonly camera: Camera,
    private readonly renderer: Renderer,
    private readonly rings: Rings,
  ) {}

  /** Announce flags that landed since the last call. Returns the kinds heard, newest last. */
  update(w: World, viewer: number, answering = false): number[] {
    this.viewer = viewer;
    this.answering = answering;
    this.list = pingsFor(w, viewer);
    if (this.muted) this.list = this.list.filter((g) => !isEmote(g.k) || g.p === viewer);
    const heard: number[] = [];
    const first = this.seen < 0;
    for (const g of this.list) {
      if (g.id <= this.seen) continue;
      this.seen = g.id;
      if (first) continue;
      heard.push(g.k);
      const c = PING_RGB[g.k];
      this.rings.add({ x: g.x, y: g.y, r0: 6, r1: 70, dur: 0.7, c, thick: 3 });
      this.rings.add({ x: g.x, y: g.y, r0: 4, r1: 40, dur: 0.5, c, thick: 2 });
    }
    if (first) this.seen = Math.max(0, w.pingSeq - 1);
    this.announceAcks(first, viewer);
    return heard;
  }

  /**
   * An ally's answer to the viewer's own flag (#403): a smaller pulse at the
   * flag in the answer's colour (Going's green for yes, Attack's red for no),
   * and a note in `answers` for its chirp. Answers to teammates' flags show
   * only on their badges. On the first call they're only noted, as flags are.
   */
  private announceAcks(first: boolean, viewer: number): void {
    this.answers.length = 0;
    const live = new Set<number>();
    for (const g of this.list) {
      live.add(g.id);
      const a = ackOf(g);
      if (a === (this.acks.get(g.id) ?? 0)) continue;
      this.acks.set(g.id, a);
      if (first || a === 0 || g.p !== viewer) continue;
      this.answers.push(a);
      const c = PING_RGB[a > 0 ? ACK_YES : ACK_NO];
      this.rings.add({ x: g.x, y: g.y, r0: 4, r1: 46, dur: 0.55, c, thick: 3 });
    }
    for (const id of this.acks.keys()) if (!live.has(id)) this.acks.delete(id);
    for (const id of this.sent) if (!live.has(id)) this.sent.delete(id);
  }

  /**
   * The viewer says yes to flag `id` (#439), if they may: its tick shows at
   * once, with the pulse an answer to your own flag gets. False if they may not
   * (or already did); the caller sends the `ack`.
   */
  answer(w: World, viewer: number, id: number): boolean {
    const g = w.pings.find((q) => q.id === id);
    if (!g || this.sent.has(id) || !canAnswer(w, viewer, g)) return false;
    this.sent.add(id);
    this.rings.add({ x: g.x, y: g.y, r0: 4, r1: 46, dur: 0.55, c: PING_RGB[ACK_YES], thick: 3 });
    return true;
  }

  /**
   * The badge you can answer at (x, y) CSS px (#439), from the last frame's
   * spots: within `slop` px of a badge `size` px across, or of the tick in its
   * corner. -1: none. Badges take no pointer events themselves, so a
   * right-click or a wheel there still reaches the map; the input controller
   * asks this instead.
   */
  answerableAt(x: number, y: number, size: number, slop: number): number {
    let best = -1, bd = Infinity;
    const r2 = (size / 2 + slop) ** 2, t2 = (size * TICK_R + slop) ** 2;
    for (const s of this.spots) {
      if (!s.can) continue;
      const cy = s.edge ? s.y : s.y - BADGE_RISE * size;
      const d = (s.x - x) ** 2 + (cy - y) ** 2;
      const t = (s.x + TICK_AT * size - x) ** 2 + (cy - TICK_AT * size - y) ** 2;
      if ((d <= r2 || t <= t2) && d < bd) (bd = d), (best = s.id);
    }
    return best;
  }

  /** Where the mouse is (CSS px; null: off the map) and the badges' size, so the badge under it lights each frame, as the map moves too (#439). */
  pointer: [number, number, number] | null = null;

  /** The pulse under each flag on the map, and the HUD's spots. */
  draw(w: World, time: number): void {
    const { camera, renderer } = this;
    const d = renderer.dpr;
    const spots = this.spots;
    spots.length = 0;
    for (const g of this.list) {
      const age = (w.tick - g.t0) / TICK_HZ;
      const life = Math.max(0, Math.min(1, (g.until - w.tick) / TICK_HZ / FADE));
      const c = PING_RGB[g.k];
      // A ring that breathes, a size on screen whatever the zoom.
      const r = ((16 + 4 * Math.sin(time * 6 + g.id)) * d) / camera.zoom;
      renderer.shape(true, g.x, g.y, r, 0, 1, 0, (2.2 * d) / camera.zoom / r, c, Math.round(200 * life));
      const p = camera.toScreenInto(g.x, g.y, this.pt);
      const off = edgeAt(camera.viewW, camera.viewH, p[0], p[1], this.edge, EDGE_X * d);
      // Off screen, keep clear of the HUD's top and bottom bars.
      const vw = camera.viewW / d, vh = camera.viewH / d;
      const can = this.answering && !this.sent.has(g.id) && canAnswer(w, this.viewer, g);
      spots.push({
        id: g.id,
        k: g.k,
        p: g.p,
        x: off ? clamp(this.edge.x / d, EDGE_X, vw - EDGE_X) : p[0] / d,
        y: off ? clamp(this.edge.y / d, EDGE_TOP, Math.max(EDGE_TOP, vh - EDGE_BOTTOM)) : p[1] / d,
        edge: off,
        rot: off ? this.edge.rot : 0,
        life,
        age,
        ack: this.sent.has(g.id) ? 1 : ackOf(g),
        can,
        mine: this.sent.has(g.id) || (this.viewer >= 0 && !!((g.yes | g.no) & (1 << this.viewer))),
        over: false,
      });
    }
    const pt = this.pointer;
    this.hover = pt ? this.answerableAt(pt[0], pt[1], pt[2], 2) : -1;
    for (const s of spots) s.over = s.id === this.hover;
  }
}

/**
 * Can this seat flag the map (#402)? Playing, or out and watching (#406);
 * not while rejoining, handed to a bot, or once it's over. A seat a bot held
 * when its faction went out stays the bot's, but its player watches and pings.
 */
export function pingAllowed(seat: number, watching: boolean, syncing: boolean, seatBot: boolean, over: boolean): boolean {
  return seat >= 0 && !syncing && !over && (watching || !seatBot);
}

/** What a ping at (wx, wy) lands on, within `r` world units (#402). */
export interface PingTarget {
  x: number;
  y: number;
  /** a nest under the point (-1: none) */
  nest: number;
  /** the nearest enemy dot near the point, when there's no nest (uid; 0: none) */
  unit: number;
  /** the quick ping's kind: Attack on an enemy's nest or dots, else a plain ping */
  kind: number;
}

/**
 * Pick what a ping at (wx, wy) sits on: a nest first, else the nearest
 * enemy dot within `r`, which the flag then follows. Wild swarms count as
 * enemies; your own and allied dots don't (flag the ground by them instead).
 */
export function pingTarget(w: World, viewer: number, wx: number, wy: number, r: number, nest: { id: number; owner: number } | null): PingTarget {
  const hostile = (f: number) => f >= 0 && w.hostile(f, viewer);
  if (nest) return { x: wx, y: wy, nest: nest.id, unit: 0, kind: hostile(nest.owner) ? ATTACK : 0 };
  let best = -1, bd = r * r;
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i] || w.ghost[i] || !hostile(w.owner[i])) continue;
    const d = (w.x[i] - wx) ** 2 + (w.y[i] - wy) ** 2;
    if (d < bd) (bd = d), (best = i);
  }
  return best < 0 ? { x: wx, y: wy, nest: -1, unit: 0, kind: 0 } : { x: wx, y: wy, nest: -1, unit: w.uid[best], kind: ATTACK };
}

const ATTACK = PING_KINDS.indexOf('attack');

/**
 * The sim's ping limit (a burst, then one per PING.every) kept by the sender
 * in wall-clock seconds (#402). Online, the world a client sees lags its own
 * sends by the input delay, so the sim's own count can't stop a fast burst in
 * time: this does, and the buzz comes at once.
 */
export class PingBudget {
  /** when the budget is next full (s) */
  private tat = -Infinity;

  /** Spend one ping at `now` (s); false if over the limit. */
  take(now: number): boolean {
    const t = Math.max(this.tat, now);
    if (t - now > (PING.burst - 1) * PING.every) return false;
    this.tat = t + PING.every;
    return true;
  }
}
