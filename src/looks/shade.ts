/** How far the rocks' shadows fall, as a map-sized picture, worked out a few rows a frame (#456). */
import { bakeTerrain } from '../render/terrainTex';
import type { World } from '../sim/world';
import { MapTex } from './ground';
import { CELL } from './memory';

export class RockShade {
  readonly map: MapTex;
  readonly cells: [number, number] = [1, 1];
  private of: World['terrain']['spec'] | null = null;
  private rock = new Float32Array(1);
  private mask = new Uint8Array(4);
  private cols = 1;
  private rows = 1;
  private row = -1;
  private since = 0;
  private sun: [number, number] = [0.7, 0.7];

  constructor(gl: WebGL2RenderingContext) {
    this.map = new MapTex(gl);
  }

  /** `angle`: where shadows fall, on the screen. Returns that direction on the map, as the shadows show it now. */
  update(w: World, angle: number, rot: Float32Array | readonly number[], dt: number, moving: boolean): [number, number] {
    this.since += dt;
    const x = Math.cos(angle), y = Math.sin(angle), to: [number, number] = [rot[0] * x + rot[1] * y, -rot[1] * x + rot[0] * y];
    if (this.of !== w.terrain.spec) {
      this.of = w.terrain.spec;
      const { data, tw, th } = bakeTerrain(w.terrain.spec, w.width, w.height);
      this.cols = tw;
      this.rows = th;
      this.cells[0] = tw * CELL;
      this.cells[1] = th * CELL;
      this.rock = new Float32Array(tw * th);
      for (let k = 0; k < this.rock.length; k++) this.rock[k] = (data[k * 4] / 255) * 64 - 24;
      this.mask = new Uint8Array(tw * th * 4);
      this.sun = to;
      this.row = 0;
      while (this.row < th) this.line();
      this.done();
    } else if (moving) {
      if (this.row < 0 && this.since > 6) {
        this.row = 0;
        this.sun = to;
      }
      for (let k = 0; this.row >= 0 && k < 6; k++) {
        this.line();
        if (this.row >= this.rows) this.done();
      }
    }
    return this.sun;
  }

  private done(): void {
    this.map.put(this.mask, this.cols, this.rows);
    this.row = -1;
    this.since = 0;
  }

  private line(): void {
    const { rock, cols, rows, sun, mask } = this, y = this.row++;
    for (let x = 0; x < cols; x++) {
      let dark = 0;
      if (rock[y * cols + x] > -2) for (let s = 1; s <= 15; s++) {
        const gx = Math.round(x - sun[0] * s * 1.4), gy = Math.round(y - sun[1] * s * 1.4);
        if (gx < 0 || gy < 0 || gx >= cols || gy >= rows) break;
        // the deeper into the rock, the taller it stands there
        const tall = -rock[gy * cols + gx] * 2.6 + 6;
        if (tall > 6) dark = Math.max(dark, Math.min(1, (tall + 12 - s * 5.6) / 22));
      }
      mask[(y * cols + x) * 4] = Math.max(0, dark) * 255;
    }
  }
}
