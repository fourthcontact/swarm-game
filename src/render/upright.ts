/**
 * Symbols on a turned map (#404). The camera turns the map in quarter turns
 * (#98), so an offset written in world units ("just above the nest") lands
 * beside or below it on a turned view. A symbol placed with these axes sits
 * the same way on every device, whatever the turn.
 *
 * The shapes themselves already stay upright: SHAPE_VS works in screen-local
 * coords. This is for marks built from several pieces at offsets: the key
 * diamond, the ally chevron, a crown, level pips.
 */

/** Quarter turns: cos and sin of 0°, 90°, 180°, 270°, as in camera.ts. */
const COS = [1, 0, -1, 0], SIN = [0, 1, 0, -1];

/** The screen's right and down, as world vectors, for one camera turn. */
export interface Upright {
  rx: number;
  ry: number;
  dx: number;
  dy: number;
}

/**
 * The screen axes for camera turn `turn` (0..3), written into `out`. The
 * camera maps a world offset d to the screen as rot(d), so the screen's axes
 * in world space are the rotation's rows.
 */
export function uprightFor(turn: number, out: Upright = { rx: 1, ry: 0, dx: 0, dy: 1 }): Upright {
  const t = turn & 3, c = COS[t], s = SIN[t];
  out.rx = c;
  out.ry = -s;
  out.dx = s;
  out.dy = c;
  return out;
}

/** World x of the point `ox` right and `oy` down the screen from world (x, y), in world units. */
export function upX(u: Upright, x: number, ox: number, oy: number): number {
  return x + u.rx * ox + u.dx * oy;
}

/** World y of the point `ox` right and `oy` down the screen from world (x, y), in world units. */
export function upY(u: Upright, y: number, ox: number, oy: number): number {
  return y + u.ry * ox + u.dy * oy;
}
