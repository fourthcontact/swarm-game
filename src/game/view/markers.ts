/**
 * Arrows at the screen edge for what's off screen: drops, Colossi, swarms,
 * a stronghold's citadel, your home at the start, and the key nests that
 * matter. Split out of gameView.ts in #338.
 */
import { WHITE } from '../../content/factions';
import { MATCH_RGB } from '../../render/palette';
import type { Camera } from '../../render/camera';
import type { Renderer } from '../../render/renderer';
import { DROP_RGB as DROP_MARK, FERAL, KEY_RGB } from '../../render/scene';
import { keyScoring, keyTeam } from '../../sim/index';
import type { World } from '../../sim/world';

/** Off-screen key nests that get an edge arrow at once (#232): the nearest. */
export const KEY_ARROWS = 2;

/** An edge arrow: where it sits (device px) and the direction it points from the view's center. */
export interface Edge {
  x: number;
  y: number;
  dx: number;
  dy: number;
  rot: number;
}

/**
 * Where an edge arrow for screen point (sx, sy) sits in a `vw` × `vh` view,
 * written into `out`; false while the point is on screen.
 */
export function edgeAt(vw: number, vh: number, sx: number, sy: number, out: Edge, pad = 28): boolean {
  if (sx >= 0 && sy >= 0 && sx <= vw && sy <= vh) return false;
  const cx = vw / 2, cy = vh / 2;
  const dx = sx - cx, dy = sy - cy;
  const k = Math.min((cx - pad) / Math.abs(dx || 1e-6), (cy - pad) / Math.abs(dy || 1e-6));
  out.x = cx + dx * k;
  out.y = cy + dy * k;
  out.dx = dx;
  out.dy = dy;
  out.rot = Math.atan2(dx, -dy);
  return true;
}

export class EdgeMarkers {
  private readonly edge: Edge = { x: 0, y: 0, dx: 0, dy: 0, rot: 0 };
  private readonly keyBuf: number[] = [];
  /** Scratch point for per-frame camera transforms (#379); read it before the next call. */
  private readonly pt = new Float64Array(2);
  private w: World = null!;
  private keyCx = 0;
  private keyCy = 0;

  constructor(private readonly camera: Camera, private readonly renderer: Renderer) {}

  /**
   * Where an edge arrow for a world point sits (device px), and the direction
   * it points from the view's center; null while the point is on screen.
   * The result is one shared object, overwritten by the next call (#313).
   */
  edgeOf(x: number, y: number): Readonly<Edge> | null {
    const camera = this.camera;
    const p = camera.toScreenInto(x, y, this.pt);
    return edgeAt(camera.viewW, camera.viewH, p[0], p[1], this.edge) ? this.edge : null;
  }

  /** Arrows at the screen edge pointing to off-screen drops, Colossi and swarms. */
  draw(w: World, human: number, warlord: number | undefined, you: { x: number; y: number } | null, time: number, mates: readonly { x: number; y: number; f: number }[] = []): void {
    const ev = w.events;
    const pulse = 0.6 + 0.4 * Math.sin(time * 5);
    // A stronghold's citadel (#100), while it's still the goal.
    if (w.citadel >= 0 && w.nests[w.citadel].owner !== human) {
      const c = w.nests[w.citadel];
      this.mark(c.x, c.y, MATCH_RGB[warlord ?? c.owner] ?? WHITE, 3, pulse);
    }
    // A key nest a rival scores on points in its color (#254): an off-screen hold is never invisible.
    // Its diamond (4), not a triangle, so it can't pass for a drop.
    for (const k of this.keyArrows(w, human)) this.mark(w.nests[k].x, w.nests[k].y, keyScoring(w, k) ? (MATCH_RGB[w.nests[k].owner] ?? KEY_RGB) : KEY_RGB, 4, pulse);
    // Your home, at the start (#235).
    if (you) this.mark(you.x, you.y, MATCH_RGB[human] ?? WHITE, 3, pulse);
    // Your teammates' homes, at the start (#410).
    for (const m of mates) this.mark(m.x, m.y, MATCH_RGB[m.f] ?? WHITE, 3, pulse);
    if (!ev) return;
    for (const d of ev.drops) this.mark(d.x, d.y, DROP_MARK, 3, pulse);
    for (const c of ev.colossi) {
      const s = w.uidToSlot.get(c.uid);
      if (s !== undefined) this.mark(w.x[s], w.y[s], FERAL, 3, pulse);
    }
    for (const sw of ev.swarms) {
      let x = 0, y = 0, n = 0;
      for (const u of sw.uids) {
        const s = w.uidToSlot.get(u);
        if (s === undefined) continue;
        x += w.x[s];
        y += w.y[s];
        n++;
      }
      if (n >= 6) this.mark(x / n, y / n, FERAL, 3, pulse);
    }
  }

  /** One edge arrow, drawn straight away rather than collected (#313): a triangle (3) or a diamond (4). */
  private mark(x: number, y: number, c: readonly number[], shape: number, pulse: number): void {
    const e = this.edgeOf(x, y);
    if (!e) return;
    const { camera, renderer } = this;
    const p = camera.toWorldInto(e.x, e.y, this.pt);
    const wx = p[0], wy = p[1];
    // Both shapes point "up" at rotation 0; turn them toward the target.
    renderer.shape(true, wx, wy, ((shape === 4 ? 14 : 11) * renderer.dpr) / camera.zoom, shape, 0, -e.rot, 0.6, c, Math.round(230 * pulse));
  }

  /**
   * Key nests to point at off screen (#232): once the seal opens, the
   * KEY_ARROWS off-screen ones your side doesn't hold: those a rival scores on
   * first (#254), then the nearest the view's center. A reused buffer (#313).
   */
  keyArrows(w: World, human: number): readonly number[] {
    const out = this.keyBuf;
    out.length = 0;
    if (!w.keys.length || w.keySealUntil > w.tick) return out;
    const myTeam = human >= 0 ? w.teamOf[human] : -1;
    const camera = this.camera;
    const c = camera.toWorldInto(camera.viewW / 2, camera.viewH / 2, this.pt);
    this.w = w;
    this.keyCx = c[0];
    this.keyCy = c[1];
    for (const k of w.keys) {
      const t = keyTeam(w, k);
      if ((t < 0 || t !== myTeam) && this.edgeOf(w.nests[k].x, w.nests[k].y)) out.push(k);
    }
    out.sort(this.keyOrder);
    if (out.length > KEY_ARROWS) out.length = KEY_ARROWS;
    return out;
  }

  private readonly keyOrder = (a: number, b: number): number => {
    const w = this.w, na = w.nests[a], nb = w.nests[b], cx = this.keyCx, cy = this.keyCy;
    const d2 = (na.x - cx) ** 2 + (na.y - cy) ** 2 - ((nb.x - cx) ** 2 + (nb.y - cy) ** 2);
    return Number(keyScoring(w, b)) - Number(keyScoring(w, a)) || d2 || a - b;
  };
}
