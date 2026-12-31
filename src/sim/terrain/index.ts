import { CELL, TERRAIN } from '../constants';
import { FlowFields } from './fields';
import { pathDist, steer, trace, walkDist, type FlowField } from './flow';
import { capsuleDist, segSegDist2, type Capsule } from './geom';
import { connected, cutOff, reachableFrom } from './reach';
import { rockGrid, ROCK_RES, sampleRock, type RockGrid } from './rock';
import type { TerrainSpec } from './spec';
import { FINE_TILE, nearestFreeTile, rasterCapsule, TILE, T_BLOCK, T_DEEP, T_NEBULA, T_RIFT } from './tiles';

/**
 * Static map terrain: impassable walls plus fields that change how units
 * move or fight. Walls and fields are capsules (a segment with a radius; a
 * circle when both ends coincide), so collision is exact and cheap. Cave rock
 * is the complement of carved capsules, kept as a signed-distance grid.
 *
 * Pathing uses flow fields on a TILE grid: the way to each destination tile,
 * searched as far as its units need, kept and shared by all of them. A field
 * is a pure function of the terrain and its target, so searching or dropping
 * it at any time never changes the simulation (lockstep-safe).
 */
// The parts (#345): geom.ts (capsule maths), spec.ts (TerrainSpec and its
// pieces), tiles.ts (tile flags), rock.ts (cave rock grids), fields.ts
// (flow fields), flow.ts (the walks on them), reach.ts (flood fills). The Terrain class
// here keeps collision, line of sight and tile lookups.
export { capsuleDist, segDist2, type Capsule } from './geom';
export { type FlowField } from './flow';
export { BlockMask } from './reach';
export { ROCK_RES, rockGrid, sampleRock, type RockGrid } from './rock';
export { emptyTerrain, riftDps, type CaveSpec, type CrystalSpec, type FieldKind, type FieldSpec, type TerrainSpec } from './spec';
export { TILE, T_BLOCK, T_DEEP, T_NEBULA, T_RIFT } from './tiles';

export class Terrain {
  readonly spec: TerrainSpec;
  readonly width: number;
  readonly height: number;
  readonly cols: number;
  readonly rows: number;
  /** side of a path tile, px */
  readonly tile: number;
  /** on the finer grid: the usual one, for a Colossus, which doesn't fit through a dot's gaps */
  readonly wide: Terrain | null;
  readonly flags: Uint8Array;
  readonly hasWalls: boolean;
  /** walls, nebula or rifts: units need flow fields */
  readonly hasPaths: boolean;
  readonly hasFields: boolean;
  /** cave rock distance grid, or null on open maps */
  readonly rock: RockGrid | null;

  // Walls bucketed per spatial CELL (CSR), for collision and line of sight.
  private readonly ccols: number;
  private readonly crows: number;
  private readonly cellStart: Int32Array;
  private readonly cellItems: Int32Array;

  /** flow fields toward each target tile, searched as asked for (fields.ts) */
  readonly flows: FlowFields;

  /** outputs of collide() and steer() */
  ox = 0;
  oy = 0;

  /** `fine`: path on the finer grid (the `gaps` rule, #456) */
  constructor(spec: TerrainSpec, width: number, height: number, fine = false) {
    const tile = (this.tile = fine ? FINE_TILE : TILE), margin = fine ? TERRAIN.fineMargin : TERRAIN.wallMargin;
    this.wide = fine ? new Terrain(spec, width, height) : null;
    this.spec = spec;
    this.width = width;
    this.height = height;
    this.cols = Math.ceil(width / tile);
    this.rows = Math.ceil(height / tile);
    this.flags = new Uint8Array(this.cols * this.rows);
    this.flows = new FlowFields(this);
    this.rock = spec.cave ? rockGrid(spec.cave, width, height) : null;
    this.hasWalls = spec.walls.length > 0 || !!this.rock;
    this.hasFields = spec.fields.length > 0;
    this.hasPaths = this.hasWalls || this.hasFields;

    for (const c of spec.walls) this.raster(c, margin, T_BLOCK);
    if (this.rock) {
      for (let ty = 0; ty < this.rows; ty++) {
        for (let tx = 0; tx < this.cols; tx++) {
          if (sampleRock(this.rock, (tx + 0.5) * tile, (ty + 0.5) * tile) < margin) this.flags[ty * this.cols + tx] |= T_BLOCK;
        }
      }
    }
    for (const f of spec.fields) {
      this.raster(f, 0, f.kind === 'nebula' ? T_NEBULA : T_RIFT);
      if (f.kind === 'rift' && f.r > TERRAIN.riftWide) this.raster(f, -TERRAIN.riftDeep, T_DEEP);
    }

    this.ccols = Math.ceil(width / CELL) + 1;
    this.crows = Math.ceil(height / CELL) + 1;
    const nc = this.ccols * this.crows;
    const lists: number[][] = Array.from({ length: nc }, () => []);
    const pad = TERRAIN.maxUnitRadius;
    spec.walls.forEach((c, k) => {
      const x0 = this.ccx(Math.min(c.x1, c.x2) - c.r - pad), x1 = this.ccx(Math.max(c.x1, c.x2) + c.r + pad);
      const y0 = this.ccy(Math.min(c.y1, c.y2) - c.r - pad), y1 = this.ccy(Math.max(c.y1, c.y2) + c.r + pad);
      for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) lists[cy * this.ccols + cx].push(k);
    });
    this.cellStart = new Int32Array(nc + 1);
    for (let c = 0; c < nc; c++) this.cellStart[c + 1] = this.cellStart[c] + lists[c].length;
    this.cellItems = new Int32Array(this.cellStart[nc]);
    for (let c = 0; c < nc; c++) this.cellItems.set(lists[c], this.cellStart[c]);
  }
  private raster(c: Capsule, margin: number, bit: number): void {
    rasterCapsule(this.flags, this.cols, this.rows, c, margin, bit, this.tile);
  }

  private ccx(x: number): number {
    const c = Math.floor(x / CELL);
    return c < 0 ? 0 : c >= this.ccols ? this.ccols - 1 : c;
  }

  private ccy(y: number): number {
    const c = Math.floor(y / CELL);
    return c < 0 ? 0 : c >= this.crows ? this.crows - 1 : c;
  }

  tileOf(x: number, y: number): number {
    let tx = Math.floor(x / this.tile), ty = Math.floor(y / this.tile);
    tx = tx < 0 ? 0 : tx >= this.cols ? this.cols - 1 : tx;
    ty = ty < 0 ? 0 : ty >= this.rows ? this.rows - 1 : ty;
    return ty * this.cols + tx;
  }

  flagsAt(x: number, y: number): number {
    return this.flags[this.tileOf(x, y)];
  }

  /**
   * Push a disc of radius rad out of any wall it overlaps. Returns true if it
   * moved; the corrected position is in (ox, oy).
   */
  collide(x: number, y: number, rad: number): boolean {
    let moved = false;
    for (let pass = 0; pass < 2; pass++) {
      const c = this.ccy(y) * this.ccols + this.ccx(x);
      let hit = false;
      for (let k = this.cellStart[c], e = this.cellStart[c + 1]; k < e; k++) {
        const w = this.spec.walls[this.cellItems[k]];
        const dx = w.x2 - w.x1, dy = w.y2 - w.y1;
        const l2 = dx * dx + dy * dy;
        let t = l2 > 0 ? ((x - w.x1) * dx + (y - w.y1) * dy) / l2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const qx = w.x1 + dx * t, qy = w.y1 + dy * t;
        const ex = x - qx, ey = y - qy;
        const R = w.r + rad;
        const d2 = ex * ex + ey * ey;
        if (d2 >= R * R) continue;
        const d = Math.sqrt(d2);
        if (d > 1e-9) {
          x = qx + (ex / d) * R;
          y = qy + (ey / d) * R;
        } else {
          // Dead center on the spine: push out sideways from the segment.
          const l = Math.sqrt(l2) || 1;
          x = qx - (dy / l) * R;
          y = qy + (dx / l) * R;
          if (l2 === 0) x = qx + R;
        }
        hit = moved = true;
      }
      const g = this.rock;
      if (g) {
        // Cave rock: push out along the distance gradient.
        const d = sampleRock(g, x, y);
        if (d < rad) {
          const h = ROCK_RES * 0.5;
          const gx = sampleRock(g, x + h, y) - sampleRock(g, x - h, y);
          const gy = sampleRock(g, x, y + h) - sampleRock(g, x, y - h);
          const l = Math.sqrt(gx * gx + gy * gy);
          if (l > 1e-9) {
            x += (gx / l) * (rad - d);
            y += (gy / l) * (rad - d);
            hit = moved = true;
          }
        }
      }
      if (!hit) break;
    }
    this.ox = x;
    this.oy = y;
    return moved;
  }

  /** Signed distance to cave rock at a point (Infinity on open maps). */
  rockDist(x: number, y: number): number {
    return this.rock ? sampleRock(this.rock, x, y) : Infinity;
  }

  /** Distance from a point to the nearest wall or rock edge (negative inside). For mapgen. */
  clearance(x: number, y: number): number {
    let d = this.rockDist(x, y);
    for (const c of this.spec.walls) d = Math.min(d, capsuleDist(c, x, y));
    return d;
  }

  /**
   * Is this point in a wall or rock? The same answer as clearance() <= 0, but it looks only at the walls
   * bucketed here: clearance() measures every wall on the map, and floods ask about thousands of points (#456).
   */
  solid(x: number, y: number): boolean {
    if (this.rock && sampleRock(this.rock, x, y) <= 0) return true;
    const c = this.ccy(y) * this.ccols + this.ccx(x);
    for (let k = this.cellStart[c], e = this.cellStart[c + 1]; k < e; k++) if (capsuleDist(this.spec.walls[this.cellItems[k]], x, y) <= 0) return true;
    return false;
  }

  /** Nearest point at least `clear` from every wall (for order points, blinks). */
  freePoint(x: number, y: number, clear = 8): [number, number] {
    if (!this.hasWalls) return [x, y];
    if (this.rock && sampleRock(this.rock, x, y) < 0) {
      // Inside cave rock (maybe deeper than the distance grid reaches): start
      // from the nearest open tile instead.
      const t = this.nearestFree(this.tileOf(x, y));
      x = ((t % this.cols) + 0.5) * this.tile;
      y = (((t / this.cols) | 0) + 0.5) * this.tile;
    }
    this.collide(x, y, clear);
    return [this.ox, this.oy];
  }

  /** True if no wall blocks the segment between the two points. */
  los(x1: number, y1: number, x2: number, y2: number): boolean {
    const cx0 = this.ccx(Math.min(x1, x2)), cx1 = this.ccx(Math.max(x1, x2));
    const cy0 = this.ccy(Math.min(y1, y2)), cy1 = this.ccy(Math.max(y1, y2));
    const shrink = TERRAIN.losGrace;
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const c = cy * this.ccols + cx;
        for (let k = this.cellStart[c], e = this.cellStart[c + 1]; k < e; k++) {
          const w = this.spec.walls[this.cellItems[k]];
          const R = w.r - shrink;
          if (R <= 0) continue;
          if (segSegDist2(x1, y1, x2, y2, w.x1, w.y1, w.x2, w.y2) < R * R) return false;
        }
      }
    }
    const g = this.rock;
    if (g) {
      // March the segment, stepping by the distance to the nearest rock.
      const dx = x2 - x1, dy = y2 - y1;
      const L = Math.sqrt(dx * dx + dy * dy);
      for (let t = 0; ; ) {
        const f = L > 0 ? t / L : 0;
        const d = sampleRock(g, x1 + dx * f, y1 + dy * f);
        if (d < -shrink) return false;
        if (t >= L) break;
        t = Math.min(L, t + Math.max(2, (d + shrink) * 0.7));
      }
    }
    return true;
  }

  /** Any wall stored near this point? Cheap pre-check for los(). */
  wallsNear(x1: number, y1: number, x2: number, y2: number): boolean {
    if (this.rock) return true;
    const cx0 = this.ccx(Math.min(x1, x2)), cx1 = this.ccx(Math.max(x1, x2));
    const cy0 = this.ccy(Math.min(y1, y2)), cy1 = this.ccy(Math.max(y1, y2));
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const c = cy * this.ccols + cx;
        if (this.cellStart[c + 1] > this.cellStart[c]) return true;
      }
    }
    return false;
  }

  /** Nearest pathable tile to t (t itself if free), by ring search. */
  private nearestFree(t: number): number {
    return nearestFreeTile(this.flags, this.cols, this.rows, t);
  }

  /** The flow field toward tile `target`, searched as its tiles are asked for. */
  field(target: number, tick: number): FlowField {
    return this.flows.field(target, tick);
  }

  /**
   * Direction to walk from (x, y) toward (tx, ty), blended over the four
   * nearest tiles for smooth turns. Returns false to mean "go straight";
   * otherwise the unit vector is in (ox, oy).
   */
  steer(x: number, y: number, tx: number, ty: number, tick: number): boolean {
    return steer(this, x, y, tx, ty, tick);
  }

  /** Walking distance in px between two points (Infinity if cut off). For plans, so on the usual grid even where units walk a finer one. */
  pathDist(fx: number, fy: number, tx: number, ty: number, tick: number): number {
    return pathDist(this.wide ?? this, fx, fy, tx, ty, tick);
  }

  /** Distance on foot, for arrival: the line when it is clear, else the path round walls (#481). */
  walkDist(x: number, y: number, tx: number, ty: number, tick: number): number {
    return walkDist(this, x, y, tx, ty, tick);
  }

  /**
   * The walking path from (fx, fy) toward (tx, ty), as flat x, y pairs about
   * a tile apart, stopping once it is maxPx long. For bots reading the map.
   */
  trace(fx: number, fy: number, tx: number, ty: number, tick: number, maxPx = Infinity): number[] {
    return trace(this.wide ?? this, fx, fy, tx, ty, tick, maxPx);
  }

  /** Can a walker get from (x, y) to a point? One flood fill, for many checks. */
  reachableFrom(x: number, y: number): (px: number, py: number) => boolean {
    return reachableFrom(this, x, y);
  }

  /** Is every listed point reachable from the first? (mapgen validation) */
  connected(points: readonly [number, number][]): boolean {
    return connected(this, points);
  }

  /**
   * Open ground nobody can walk to from (x, y), as runs of tiles along each
   * row: [x1, x2, y] tile centers, px. For mapgen to fill in (#98). With
   * `rim`, also the blocked tiles round it that touch no reachable tile, so
   * the fill reaches the rock edge without narrowing anyone's way.
   */
  cutOff(x: number, y: number, rim = false): [number, number, number][] {
    return cutOff(this, x, y, rim);
  }
}
