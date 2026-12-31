/** The ground's colors as textures (#456): how much of whose, which weave it wears, and what is burnt. */
import { groundColors } from '../render/groundColors';
import { groundPatterns, sights } from '../game/colorBlind';
import { MATCH_HEX, MATCH_RGB, paletteVersion, SIDE_HEX, sidesShown } from '../render/palette';
import { dealWeaves } from '../render/weaves';
import { NEUTRAL } from '../sim/constants';
import type { World } from '../sim/world';
import { MapTex } from './ground';
import type { Lives } from './lives';
import type { Memory } from './memory';

/** frames a refresh takes */
const BANDS = 5;
const GREY = [96, 94, 90];

/** Each faction's weave, 1..6, or none: dealt by how alike the colors look (render/weaves.ts). With side colors, one a side. */
export function weaves(w: World, on: boolean): Uint8Array {
  const out = new Uint8Array(NEUTRAL + 1);
  if (!on) return out;
  const ids = w.factions.filter((f) => f.active && f.id < NEUTRAL).map((f) => f.id), hex = ids.map((f) => MATCH_HEX[f]);
  const kinds = sidesShown ? hex.map((h) => [SIDE_HEX.you, SIDE_HEX.ally, SIDE_HEX.enemy].indexOf(h)) : dealWeaves(hex, sights());
  ids.forEach((f, i) => (out[f] = 1 + kinds[i]));
  return out;
}

export class Stain {
  readonly dye: MapTex;
  /** r: the weave, 0 for none. Never blended between cells. */
  readonly who: MapTex;
  /** r: burnt, g: craters, as in memory.ts */
  readonly burnt: MapTex;
  /** who won, 0..1 */
  readonly winner = [0, 0, 0];
  private pixels = new Uint8Array(4);
  private whose = new Uint8Array(4);
  private ash = new Uint8Array(4);
  private shown = -1;
  private at = -9;
  /** the next row to redo; past the last: done */
  private row = 0;
  private on = true;
  private patterns = false;
  private palette = -1;
  private seen: World | null = null;
  private weave = new Uint8Array(NEUTRAL + 1);

  constructor(gl: WebGL2RenderingContext, private readonly mem: Memory, private readonly lives: Lives) {
    this.dye = new MapTex(gl);
    this.who = new MapTex(gl, false);
    this.burnt = new MapTex(gl);
  }

  reset(): void {
    this.shown = -1;
    this.at = -9;
  }

  /** A band of rows a frame, so no frame pays for the whole map. `busy`: something else took this frame. */
  update(w: World, time: number, every: number, busy = false): void {
    const { mem } = this;
    if (w.over) for (const f of w.factions) if (f.active && f.id < NEUTRAL && w.teamOf[f.id] === w.winnerTeam) MATCH_RGB[f.id].forEach((v, k) => (this.winner[k] = v / 255));
    if (this.on !== groundColors() || this.patterns !== groundPatterns() || this.palette !== paletteVersion || this.seen !== w) {
      this.seen = w;
      this.on = groundColors();
      this.patterns = groundPatterns();
      this.palette = paletteVersion;
      this.reset();
    }
    const all = this.shown < 0;
    if (all) (this.row = 0), (this.weave = weaves(w, this.patterns));
    else if (busy) return;
    else if (this.row >= mem.rows) {
      if (this.shown === mem.version || time - this.at < every) return;
      this.row = 0;
    }
    if (this.row === 0) {
      this.shown = mem.version;
      this.at = time;
    }
    const n = mem.dye.length;
    if (this.pixels.length !== n * 4) {
      this.pixels = new Uint8Array(n * 4);
      this.whose = new Uint8Array(n * 4);
      this.ash = new Uint8Array(n * 4);
    }
    const from = this.row, count = all ? mem.rows : Math.min(mem.rows - from, Math.ceil(mem.rows / BANDS));
    const changed = this.band(w, from * mem.cols, (from + count) * mem.cols);
    this.row = from + count;
    if (all) {
      this.dye.put(this.pixels, mem.cols, mem.rows);
      this.who.put(this.whose, mem.cols, mem.rows);
      this.burnt.put(this.ash, mem.cols, mem.rows);
      return;
    }
    this.dye.rows(this.pixels, from, count);
    if (changed.whose) this.who.rows(this.whose, from, count);
    if (changed.ash) this.burnt.rows(this.ash, from, count);
  }

  /** Cells `a` up to `b`. */
  private band(w: World, a: number, b: number): { whose: boolean; ash: boolean } {
    const { mem, lives, pixels, whose, ash } = this, c = [0, 0, 0], weave = this.weave, changed = { whose: false, ash: false };
    const pal = MATCH_RGB.map((_, f) => [...lives.rgb(f, GREY, c), 0.25 + 0.75 * (lives.life[f] ?? 1)]);
    for (let k = a, o = a * 4; k < b; k++, o += 4) {
      const f = mem.owner[k], p = pal[f] ?? pal[0], v = this.on ? (mem.dye[k] / 255) * p[3] : 0;
      pixels[o] = p[0] * v;
      pixels[o + 1] = p[1] * v;
      pixels[o + 2] = p[2] * v;
      pixels[o + 3] = v * 255;
      if (whose[o] !== weave[f]) (whose[o] = weave[f]), (changed.whose = true);
      if (ash[o] !== mem.scorch[k]) (ash[o] = mem.scorch[k]), (changed.ash = true);
      if (ash[o + 1] !== mem.crater[k]) (ash[o + 1] = mem.crater[k]), (changed.ash = true);
    }
    return changed;
  }

  free(): void {
    for (const t of [this.dye, this.who, this.burnt]) t.free();
  }
}
