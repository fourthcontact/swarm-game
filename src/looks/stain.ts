/** The ground's colors as textures (#456): how much of whose, which weave it wears, and what is burnt. */
import { groundColors } from '../render/groundColors';
import { MATCH_RGB } from '../render/palette';
import { NEUTRAL } from '../sim/constants';
import type { World } from '../sim/world';
import { MapTex } from './ground';
import type { Lives } from './lives';
import type { Memory } from './memory';

const GREY = [96, 94, 90];

export class Stain {
  readonly dye: MapTex;
  /** r: the weave. Never blended between cells. */
  readonly who: MapTex;
  readonly burnt: MapTex;
  /** who won, 0..1 */
  readonly winner = [0, 0, 0];
  private pixels = new Uint8Array(4);
  private whose = new Uint8Array(4);
  private ash = new Uint8Array(4);
  private shown = -1;
  private at = -9;
  private on = true;

  constructor(gl: WebGL2RenderingContext, private readonly mem: Memory, private readonly lives: Lives) {
    this.dye = new MapTex(gl);
    this.who = new MapTex(gl, false);
    this.burnt = new MapTex(gl);
  }

  reset(): void {
    this.shown = -1;
    this.at = -9;
  }

  update(w: World, time: number, every: number): void {
    const { mem, lives } = this;
    if (w.over) for (const f of w.factions) if (f.active && f.id < NEUTRAL && w.teamOf[f.id] === w.winnerTeam) MATCH_RGB[f.id].forEach((v, k) => (this.winner[k] = v / 255));
    if (this.on !== groundColors()) (this.on = !this.on), this.reset();
    if (this.shown === mem.version || time - this.at < every) return;
    this.shown = mem.version;
    this.at = time;
    const n = mem.dye.length;
    if (this.pixels.length !== n * 4) {
      this.pixels = new Uint8Array(n * 4);
      this.whose = new Uint8Array(n * 4);
      this.ash = new Uint8Array(n * 4);
    }
    const { pixels, whose, ash } = this, c = [0, 0, 0];
    // dealt out in seat order, so up to four colors never share a weave
    const weave = new Uint8Array(NEUTRAL + 1);
    let seat = 0;
    for (const f of w.factions) if (f.active && f.id < NEUTRAL) weave[f.id] = seat++ % 4;
    const pal = MATCH_RGB.map((_, f) => [...lives.rgb(f, GREY, c), 0.25 + 0.75 * (lives.life[f] ?? 1)]);
    for (let k = 0, o = 0; k < n; k++, o += 4) {
      const f = mem.owner[k], p = pal[f] ?? pal[0], a = this.on ? (mem.dye[k] / 255) * p[3] : 0;
      pixels[o] = p[0] * a;
      pixels[o + 1] = p[1] * a;
      pixels[o + 2] = p[2] * a;
      pixels[o + 3] = a * 255;
      whose[o] = weave[f];
      ash[o] = mem.scorch[k];
    }
    this.dye.put(pixels, mem.cols, mem.rows);
    this.who.put(whose, mem.cols, mem.rows);
    this.burnt.put(ash, mem.cols, mem.rows);
  }

  free(): void {
    for (const t of [this.dye, this.who, this.burnt]) t.free();
  }
}
