/**
 * Names on hover (#410): with the setting on, the owner's name shows above
 * the nest or the group of dots under the cursor, in their colour, like the
 * name tags at the start of a match. Not for your own.
 *
 * A swarm is a moving crowd, so the tag is calmed two ways: a new owner has
 * to stay under the cursor a moment before the tag moves to them (debounce),
 * and the tag glides toward its group's middle instead of jumping (smoothing,
 * in world space so a camera pan doesn't drag it). It lingers briefly after
 * the cursor moves off, then fades.
 */
import type { Camera } from '../../render/camera';
import { NEUTRAL } from '../../sim/constants';
import type { World } from '../../sim/world';
import { ownerNames } from '../ownerNames';
import { nestAt } from './selection';

/**
 * What's under the cursor: whose it is, and the middle and size of what the
 * tag sits over (world units). The tag goes above it on screen, so it stays
 * on top however the camera is turned (#98).
 */
export interface OwnerHit {
  f: number;
  x: number;
  y: number;
  r: number;
}

/** How near the cursor dots count, in CSS px (scaled by zoom into world units). */
const PICK_PX = 28;

/**
 * Whose nest or dots are at (x, y): a nest under the cursor first, else the
 * owner with the most dots within `r`, ties to the nearer dot. Your own,
 * neutral and wild ones don't count. The tag goes over that owner's dots in
 * reach, so it follows the group, not the cursor.
 */
export function ownerNear(w: World, x: number, y: number, r: number, human: number): OwnerHit | null {
  const n = nestAt(w, x, y);
  if (n && n.owner >= 0 && n.owner !== NEUTRAL && n.owner !== human) return { f: n.owner, x: n.x, y: n.y, r: n.r };
  const counts = new Map<number, { k: number; near: number; sx: number; sy: number }>();
  const r2 = r * r;
  const near = (i: number) => (w.x[i] - x) ** 2 + (w.y[i] - y) ** 2;
  const counted = (i: number) => {
    const f = w.owner[i];
    return w.alive[i] && f !== human && f !== NEUTRAL && f >= 0 && !w.wild[i];
  };
  for (let i = 0; i < w.n; i++) {
    if (!counted(i)) continue;
    const d2 = near(i);
    if (d2 > r2) continue;
    const f = w.owner[i];
    const c = counts.get(f);
    if (c) {
      c.k++;
      c.near = Math.min(c.near, d2);
      c.sx += w.x[i];
      c.sy += w.y[i];
    } else counts.set(f, { k: 1, near: d2, sx: w.x[i], sy: w.y[i] });
  }
  let best = -1;
  let bc: { k: number; near: number; sx: number; sy: number } | undefined;
  // by count, then nearest dot, then faction id: the same pick every time
  for (const [f, c] of counts) {
    if (!bc || c.k > bc.k || (c.k === bc.k && (c.near < bc.near || (c.near === bc.near && f < best)))) {
      best = f;
      bc = c;
    }
  }
  if (!bc) return null;
  const cx = bc.sx / bc.k, cy = bc.sy / bc.k;
  // the group's spread: how far its farthest dot in reach is from its middle
  let spread = 0;
  for (let i = 0; i < w.n; i++) {
    if (counted(i) && w.owner[i] === best && near(i) <= r2) spread = Math.max(spread, (w.x[i] - cx) ** 2 + (w.y[i] - cy) ** 2);
  }
  return { f: best, x: cx, y: cy, r: Math.sqrt(spread) };
}

/** How long a new owner must stay under the cursor before the tag moves to them, in seconds. */
export const SWITCH_AFTER = 0.18;
/** How long the tag stays once nothing is under the cursor, before it fades. */
export const LINGER = 0.35;
/** How fast the tag closes on its target (per second): high enough to keep up with a march. */
const FOLLOW = 9;
/** How fast it fades in and out (alpha per second). */
const FADE = 6;

/** The tag's state: whose, where (world), and how visible. Pure, so it can be tested without a DOM. */
export class HoverTag {
  f = -1;
  x = 0;
  y = 0;
  r = 0;
  alpha = 0;
  /** how long the cursor has been over someone else's, in a row */
  private otherT = 0;
  private lostT = 0;

  /** Step by `dt` seconds with what's under the cursor now. */
  step(hit: OwnerHit | null, dt: number): void {
    if (hit && hit.f === this.f) {
      this.otherT = 0;
      this.lostT = 0;
      this.follow(hit, dt);
    } else if (hit) {
      // Someone else's: wait to be sure, unless nothing shows yet. The wait
      // counts time over anyone else, so a crowd of two others flickering
      // between them still moves the tag, to whoever is on top then.
      this.otherT += dt;
      this.lostT = 0;
      if (this.f < 0 || this.alpha <= 0 || this.otherT >= SWITCH_AFTER) {
        this.f = hit.f;
        this.x = hit.x;
        this.y = hit.y;
        this.r = hit.r;
        this.otherT = 0;
      }
    } else {
      this.otherT = 0;
      this.lostT += dt;
    }
    const showing = this.f >= 0 && this.lostT < LINGER;
    this.alpha = Math.max(0, Math.min(1, this.alpha + (showing ? FADE : -FADE) * dt));
    if (this.alpha <= 0 && !showing) this.f = -1;
  }

  private follow(hit: OwnerHit, dt: number): void {
    const k = 1 - Math.exp(-FOLLOW * dt);
    this.x += (hit.x - this.x) * k;
    this.y += (hit.y - this.y) * k;
    this.r += (hit.r - this.r) * k;
  }
}

/** Where the HUD puts the tag: CSS px, the bottom middle of the tag, and how visible. */
export interface OwnerSpot {
  f: number;
  tx: number;
  ty: number;
  alpha: number;
}

/** The game view's side: reads the world under the cursor each frame and keeps the tag. */
export class OwnerHover {
  private readonly tag = new HoverTag();
  private last = -1;
  private readonly pt = new Float64Array(2);
  private readonly spot: OwnerSpot = { f: -1, tx: 0, ty: 0, alpha: 0 };

  /** The tag now, or null when off or hidden. `now` is the app clock in seconds. */
  at(w: World, cursor: readonly [number, number] | null, human: number, now: number, camera: Camera, dpr: number): OwnerSpot | null {
    const dt = this.last < 0 ? 0 : Math.min(0.1, Math.max(0, now - this.last));
    this.last = now;
    if (!ownerNames()) {
      this.tag.alpha = 0;
      this.tag.f = -1;
      return null;
    }
    const r = (PICK_PX * dpr) / camera.zoom;
    this.tag.step(cursor ? ownerNear(w, cursor[0], cursor[1], r, human) : null, dt);
    if (this.tag.f < 0 || this.tag.alpha <= 0) return null;
    const p = camera.toScreenInto(this.tag.x, this.tag.y, this.pt);
    const s = this.spot;
    s.f = this.tag.f;
    s.tx = p[0] / dpr;
    // above the group on screen, whichever way the map is turned
    s.ty = (p[1] - this.tag.r * camera.zoom) / dpr - 8;
    s.alpha = this.tag.alpha;
    return s;
  }
}
