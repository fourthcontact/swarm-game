/**
 * Counters you can see (#470, part of #456): a ring of type-coloured pips on
 * each army, and a green or red edge on the enemy group you're about to send
 * your selection onto. No words (#295): the colours carry it. Client only.
 */
import type { RGB } from '../../content/factions';
import { TYPE_RGB } from '../../render/palette';
import type { Camera } from '../../render/camera';
import type { Renderer } from '../../render/renderer';
import { DAMAGE_VS, NEUTRAL, PLAYER_KINDS } from '../../sim/index';
import type { World } from '../../sim/world';


/** A hit of `attacker` kind on `target` kind: 1 a counter, -1 a weak hit, 0 even. */
export function hitClass(attacker: number, target: number): -1 | 0 | 1 {
  const eff = DAMAGE_VS[attacker]?.[target] ?? 1;
  return eff > 1 ? 1 : eff < 1 ? -1 : 0;
}

/**
 * How well `mine` fares against `theirs` on the counter table alone: the
 * damage each side's mix deals the other per pairing, mine over theirs.
 * Above 1 the matchup favours you. 1 when either side is empty.
 */
export function advantage(mine: readonly number[], theirs: readonly number[]): number {
  let out = 0, back = 0;
  for (let a = 0; a < PLAYER_KINDS; a++) {
    for (let b = 0; b < PLAYER_KINDS; b++) {
      const m = (mine[a] ?? 0) * (theirs[b] ?? 0);
      out += m * DAMAGE_VS[a][b];
      back += m * DAMAGE_VS[b][a];
    }
  }
  return back > 0 ? out / back : 1;
}

/** Past this ratio either way the edge shows: an even matchup gets none. */
export const EDGE_RATIO = 1.1;

/** The edge for an advantage ratio: 1 green, -1 red, 0 none. */
export function edgeSide(ratio: number): -1 | 0 | 1 {
  return ratio >= EDGE_RATIO ? 1 : ratio <= 1 / EDGE_RATIO ? -1 : 0;
}

/** Pips on a composition ring. */
export const RING_PIPS = 12;

/**
 * Split `n` pips between the kinds in `counts` (largest remainder, ties to
 * the lower kind), each kind's pips together, in kind order. Any kind
 * present gets at least one pip, so a few Spears in a Swarmer blob still show.
 */
export function ringPips(counts: readonly number[], n = RING_PIPS): number[] {
  const total = counts.reduce((a, b) => a + b, 0);
  if (total <= 0) return [];
  const present = counts.filter((c) => c > 0).length;
  const share = counts.map((c) => (c > 0 ? 1 : 0));
  let left = n - present;
  const want = counts.map((c) => (c / total) * n);
  // Fill the rest by who's furthest under their fair share.
  while (left > 0) {
    let k = -1, gap = -Infinity;
    for (let i = 0; i < counts.length; i++) {
      if (counts[i] <= 0) continue;
      const g = want[i] - share[i];
      if (g > gap) (gap = g), (k = i);
    }
    share[k]++;
    left--;
  }
  const out: number[] = [];
  share.forEach((s, k) => {
    for (let j = 0; j < s; j++) out.push(k);
  });
  return out;
}

/** An army: one owner's dots close enough to touch across grid cells. */
export interface Army {
  owner: number;
  /** centre (world) */
  x: number;
  y: number;
  /** distance from the centre to its farthest dot */
  r: number;
  /** dots by kind */
  counts: number[];
}

/** Grid cell (world units): dots in touching cells make one army. */
const CELL = 44;
/** Fewer dots than this aren't an army: no ring. */
export const MIN_ARMY = 8;

/**
 * The armies on the map: each owner's dots grouped by touching grid cells
 * (8-neighbours). Wild Bloom dots and the Colossus aren't counted. Sorted by
 * owner, then by first cell, so the order is stable frame to frame.
 */
export function findArmies(w: World, minSize = MIN_ARMY): Army[] {
  const cols = Math.ceil(w.width / CELL) + 2;
  const rows = Math.ceil(w.height / CELL) + 2;
  const per = cols * rows;
  const cells = new Map<number, number[]>();
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i] || w.wild[i]) continue;
    const o = w.owner[i];
    if (o < 0 || o === NEUTRAL || w.kind[i] >= PLAYER_KINDS) continue;
    const cx = Math.min(cols - 1, Math.max(0, Math.floor(w.x[i] / CELL) + 1));
    const cy = Math.min(rows - 1, Math.max(0, Math.floor(w.y[i] / CELL) + 1));
    const key = o * per + cy * cols + cx;
    let list = cells.get(key);
    if (!list) cells.set(key, (list = []));
    list.push(i);
  }
  const keys = [...cells.keys()].sort((a, b) => a - b);
  const seen = new Set<number>();
  const armies: Army[] = [];
  const stack: number[] = [];
  for (const k0 of keys) {
    if (seen.has(k0)) continue;
    const owner = Math.floor(k0 / per);
    const units: number[] = [];
    seen.add(k0);
    stack.push(k0);
    while (stack.length) {
      const k = stack.pop()!;
      for (const u of cells.get(k)!) units.push(u);
      const c = k - owner * per, cx = c % cols, cy = (c - cx) / cols;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx, ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
          const nk = owner * per + ny * cols + nx;
          if (!seen.has(nk) && cells.has(nk)) {
            seen.add(nk);
            stack.push(nk);
          }
        }
      }
    }
    if (units.length < minSize) continue;
    let sx = 0, sy = 0;
    const counts = [0, 0, 0, 0];
    for (const u of units) {
      sx += w.x[u];
      sy += w.y[u];
      counts[w.kind[u]]++;
    }
    const x = sx / units.length, y = sy / units.length;
    let r2 = 0;
    for (const u of units) r2 = Math.max(r2, (w.x[u] - x) ** 2 + (w.y[u] - y) ** 2);
    armies.push({ owner, x, y, r: Math.sqrt(r2), counts });
  }
  return armies;
}

/** How far round the dot under the cursor an enemy group reaches (world units, at least). */
const GROUP_REACH = 40;

const foe = (w: World, human: number, i: number): boolean =>
  w.alive[i] === 1 && w.owner[i] !== NEUTRAL && w.kind[i] < PLAYER_KINDS && w.hostile(w.owner[i], human);

/**
 * The enemy group an order at (wx, wy) would land on: the enemy dots round
 * the one nearest the point (within `pick`), with their centre, reach and mix.
 * Null with no enemy dot under the point, or fewer than 3 in the group.
 */
export function enemyGroupAt(w: World, human: number, wx: number, wy: number, pick: number): { x: number; y: number; r: number; counts: number[] } | null {
  let best = -1, bd = pick * pick;
  for (let i = 0; i < w.n; i++) {
    if (!foe(w, human, i)) continue;
    const d = (w.x[i] - wx) ** 2 + (w.y[i] - wy) ** 2;
    if (d <= bd) (best = i), (bd = d);
  }
  if (best < 0) return null;
  const ax = w.x[best], ay = w.y[best];
  const reach = Math.max(GROUP_REACH, pick * 3), r2 = reach * reach;
  const counts = [0, 0, 0, 0];
  let n = 0, sx = 0, sy = 0;
  for (let i = 0; i < w.n; i++) {
    if (!foe(w, human, i) || (w.x[i] - ax) ** 2 + (w.y[i] - ay) ** 2 > r2) continue;
    counts[w.kind[i]]++;
    sx += w.x[i];
    sy += w.y[i];
    n++;
  }
  if (n < 3) return null;
  const x = sx / n, y = sy / n;
  let r = 0;
  for (let i = 0; i < w.n; i++) {
    if (!foe(w, human, i) || (w.x[i] - ax) ** 2 + (w.y[i] - ay) ** 2 > r2) continue;
    r = Math.max(r, Math.hypot(w.x[i] - x, w.y[i] - y));
  }
  return { x, y, r, counts };
}

export { TYPE_RGB };

const GOOD: RGB = [120, 255, 110];
const BAD: RGB = [255, 80, 100];
/** Seconds an order's edge stays after a tap (touch has no hover to show it before). */
const FLASH = 0.9;
/** Frames between army scans: armies drift slowly, and the scan walks every dot. */
const SCAN_EVERY = 6;

export class CounterMarks {
  private armies: Army[] = [];
  private frame = 0;
  /** the last order onto enemies: where, and when (view seconds) */
  private flash: { x: number; y: number; at: number } | null = null;

  constructor(private readonly camera: Camera, private readonly r: Renderer) {}

  /** An order went to (wx, wy): if it lands on enemies, their edge flashes for a moment. */
  ordered(wx: number, wy: number, time: number): void {
    this.flash = { x: wx, y: wy, at: time };
  }

  /**
   * Draw the rings, and the edge on the enemy group under `cursor` (or a
   * recent order) while `mine` (selected dots by kind) has any dots.
   */
  draw(w: World, human: number, mine: readonly number[] | null, cursor: readonly [number, number] | null, pick: number, time: number): void {
    if (this.frame++ % SCAN_EVERY === 0) this.armies = findArmies(w);
    this.rings();
    if (human < 0 || !mine || !mine.some((c) => c > 0)) return;
    const f = this.flash;
    const fresh = f && time - f.at < FLASH ? f : null;
    if (!fresh) this.flash = null;
    const at = cursor ?? (fresh ? [fresh.x, fresh.y] : null);
    if (!at) return;
    const g = enemyGroupAt(w, human, at[0], at[1], pick);
    if (!g) return;
    const side = edgeSide(advantage(mine, g.counts));
    if (!side) return;
    const fade = cursor ? 1 : 1 - (time - fresh!.at) / FLASH;
    const pulse = 0.5 + 0.5 * Math.sin(time * 8);
    const c = side > 0 ? GOOD : BAD;
    const R = g.r + 10;
    this.r.shape(true, g.x, g.y, R, 0, 1, 0, 3 / R, c, Math.round((170 + 70 * pulse) * fade));
    this.r.shape(true, g.x, g.y, R, 7, 1, 0, 0, c, Math.round(22 * fade));
  }

  /** A small ring of pips over each army, toward the top of the screen. */
  private rings(): void {
    const cam = this.camera, r = this.r;
    const t = cam.turn;
    // screen-up in world terms, for any quarter turn
    const ux = -[0, 1, 0, -1][t], uy = -[1, 0, -1, 0][t];
    const px = this.r.dpr / cam.zoom;
    const R = 11 * px, pipR = 2.8 * px;
    for (const a of this.armies) {
      const pips = ringPips(a.counts);
      const cx = a.x + ux * (a.r + 16 * px), cy = a.y + uy * (a.r + 16 * px);
      for (let k = 0; k < pips.length; k++) {
        const ang = (k / pips.length) * Math.PI * 2 + Math.atan2(uy, ux) + Math.PI / 2;
        // start at screen-top and go clockwise on screen
        const sx = Math.cos(ang), sy = Math.sin(ang);
        r.shape(true, cx + sx * R, cy + sy * R, pipR, 7, 1, 0, 0, TYPE_RGB[pips[k]], 235);
      }
    }
  }
}
