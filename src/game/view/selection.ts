/**
 * What the game view reads out of the world for picking and selecting:
 * nests and dots under a point, unit kinds, and the inspect target of a
 * spectator's click, the middle of a selection. Pure, so they test without a
 * GameView. Split out of gameView.ts in #338.
 */
import { NEUTRAL } from '../../sim/index';
import { inArmy, type Nest, type World } from '../../sim/world';

/** The nest whose (slack-widened) disc holds a point, the nearest if several do. */
export function nestAt(w: World, wx: number, wy: number, slack = 1.25): Nest | null {
  let best: Nest | null = null;
  let bd = Infinity;
  for (const n of w.nests) {
    const d = (n.x - wx) ** 2 + (n.y - wy) ** 2;
    if (d <= (n.r * slack) ** 2 && d < bd) {
      bd = d;
      best = n;
    }
  }
  return best;
}

/** The uids of `human`'s army dots that pass `test`. */
export function ownUnitsIn(w: World, human: number, test: (x: number, y: number) => boolean): number[] {
  const out: number[] = [];
  for (let i = 0; i < w.n; i++) {
    if (w.owner[i] !== human || !inArmy(w, i)) continue;
    if (test(w.x[i], w.y[i])) out.push(w.uid[i]);
  }
  return out;
}

/** A unit's kind by uid, or -1 when it's gone. */
export function kindOf(w: World, uid: number): number {
  const s = w.uidToSlot.get(uid);
  return s === undefined ? -1 : w.kind[s];
}

/** Own unit kind under a world point, or -1. */
export function kindAt(w: World, human: number, wx: number, wy: number, radius: number): number {
  let best = -1, bd = radius * radius;
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i] || w.owner[i] !== human) continue;
    const d = (w.x[i] - wx) ** 2 + (w.y[i] - wy) ** 2;
    if (d < bd) {
      bd = d;
      best = w.kind[i];
    }
  }
  return best;
}

export type Inspect = { nest: number } | { owner: number; count: number };

/** A spectator's click (#183): whose nest, or whose dots, is this? null: nothing there. */
export function inspectAt(w: World, wx: number, wy: number, radius: number): Inspect | null {
  const n = nestAt(w, wx, wy);
  if (n) return { nest: n.id };
  let best = -1, bd = radius * radius;
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i] || w.owner[i] < 0 || w.owner[i] === NEUTRAL) continue;
    const d = (w.x[i] - wx) ** 2 + (w.y[i] - wy) ** 2;
    if (d <= bd) (best = i), (bd = d);
  }
  if (best < 0) return null;
  const owner = w.owner[best], R = radius * 2.2;
  let count = 0;
  for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === owner && (w.x[i] - wx) ** 2 + (w.y[i] - wy) ** 2 <= R * R) count++;
  return { owner, count };
}

/** Unit counts by kind, for the units still alive among `units`. */
export function selectionMix(w: World, units: Iterable<number>): number[] {
  const counts = [0, 0, 0, 0];
  for (const u of units) {
    const s = w.uidToSlot.get(u);
    if (s !== undefined) counts[w.kind[s]]++;
  }
  return counts;
}

/**
 * Unit mix the counter wheel should explain: an enemy group under the
 * cursor if there is one, else your selection.
 */
export function focusMix(w: World, human: number, units: ReadonlySet<number>, cur: readonly [number, number] | null, pickRadius: number): { enemy: boolean; counts: number[] } | null {
  if (cur) {
    const counts = [0, 0, 0, 0];
    let n = 0;
    const r2 = (pickRadius * 2) ** 2;
    for (let i = 0; i < w.n; i++) {
      if (!w.alive[i] || w.owner[i] === NEUTRAL || !w.hostile(w.owner[i], human)) continue;
      if ((w.x[i] - cur[0]) ** 2 + (w.y[i] - cur[1]) ** 2 > r2) continue;
      counts[w.kind[i]]++;
      n++;
    }
    if (n >= 3) return { enemy: true, counts };
  }
  return units.size ? { enemy: false, counts: selectionMix(w, units) } : null;
}

/** Sum the positions of the units still alive among `units` into `out`; returns how many there are. */
function sumUnits(w: World, units: Iterable<number>, out: Float64Array): number {
  let x = 0, y = 0, c = 0;
  for (const u of units) {
    const s = w.uidToSlot.get(u);
    if (s === undefined) continue;
    x += w.x[s];
    y += w.y[s];
    c++;
  }
  out[0] = x;
  out[1] = y;
  return c;
}

/** The middle of the units still alive among `units`, written to `out`; returns how many there are. */
export function unitCenter(w: World, units: Iterable<number>, out: Float64Array): number {
  const c = sumUnits(w, units, out);
  if (c) {
    out[0] /= c;
    out[1] /= c;
  }
  return c;
}

const sum = new Float64Array(2);

/** The middle of the selected dots and nests, or null when nothing is selected. */
export function selectionCenter(w: World, units: Iterable<number>, nests: Iterable<number>): [number, number] | null {
  let c = sumUnits(w, units, sum);
  let x = sum[0], y = sum[1];
  for (const id of nests) {
    x += w.nests[id].x;
    y += w.nests[id].y;
    c++;
  }
  return c ? [x / c, y / c] : null;
}

/**
 * The half of `units` toward (tx, ty), with half of each kind (#456). Cut
 * straight across, not by distance: with the point in the middle of a group,
 * the nearest half would be its core and leave a ring. An odd dot goes to one
 * kind or another, so the whole comes out even; ties go to the lower uid. A
 * lone dot stays. Shields holding a wall (#534) are left out while there are
 * others, as a move order leaves them on it (keepHolders in sim/walls.ts).
 */
export function halfToward(w: World, units: Iterable<number>, tx: number, ty: number): number[] {
  const all = [...units].filter((u) => w.uidToSlot.has(u));
  const free = all.filter((u) => !w.wallHold[w.uidToSlot.get(u)!]);
  const live = free.length ? free : all;
  const mid = new Float64Array(2);
  unitCenter(w, live, mid);
  let dx = tx - mid[0];
  const dy = ty - mid[1];
  if (!dx && !dy) dx = 1;
  const along = (u: number) => {
    const s = w.uidToSlot.get(u)!;
    return w.x[s] * dx + w.y[s] * dy;
  };
  const out: number[] = [];
  let seen = 0;
  for (let k = 0; k < 4; k++) {
    const of = live.filter((u) => kindOf(w, u) === k).map((u) => ({ u, d: along(u) })).sort((a, b) => b.d - a.d || a.u - b.u);
    seen += of.length;
    for (const { u } of of.slice(0, Math.ceil(seen / 2) - out.length)) out.push(u);
  }
  return out;
}
