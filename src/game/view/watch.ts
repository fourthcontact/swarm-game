/**
 * Following a player while you watch (#406): out of the match, the camera
 * can ride along with any player still in it, and step through them in
 * turn. Client only: it reads the world and moves the camera.
 */
import { NEUTRAL } from '../../sim/constants';
import { inArmy, type World } from '../../sim/world';
import type { Camera } from '../../render/camera';

/** The factions still in the match, in seat order. */
export function livingPlayers(w: World): number[] {
  const out: number[] = [];
  for (const f of w.factions) if (f.active && !f.eliminated && f.id !== NEUTRAL) out.push(f.id);
  return out;
}

/** The next player still in after `from`, by `dir` (1 or -1), wrapping round; -1 if nobody is. */
export function nextPlayer(w: World, from: number, dir: number): number {
  const list = livingPlayers(w);
  if (!list.length) return -1;
  const at = list.indexOf(from);
  if (at < 0) {
    // not following anyone (or they went out): the first after it in seat order
    const after = dir > 0 ? list.find((f) => f > from) : [...list].reverse().find((f) => f < from);
    return after ?? (dir > 0 ? list[0] : list[list.length - 1]);
  }
  return list[(at + dir + list.length) % list.length];
}

/**
 * Where to look when following f: the middle of its army, or of its nests
 * when it has no army out. False when it has neither.
 */
export function watchPoint(w: World, f: number, out: [number, number]): boolean {
  let sx = 0, sy = 0, n = 0;
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i] || w.owner[i] !== f || !inArmy(w, i)) continue;
    sx += w.x[i];
    sy += w.y[i];
    n++;
  }
  if (!n) {
    for (const nest of w.nests) {
      if (nest.owner !== f) continue;
      sx += nest.x;
      sy += nest.y;
      n++;
    }
  }
  if (!n) return false;
  out[0] = sx / n;
  out[1] = sy / n;
  return true;
}

/** Seconds for the camera to close most of the gap to whoever it follows. */
const EASE = 0.35;

/** Who the camera follows, and when the player takes it back. */
export class Watch {
  /** the faction followed; -1: nobody, the camera is free */
  faction = -1;
  /** the camera's `moves` when we last moved it: a pan since then frees it */
  private moves = 0;
  private readonly pt: [number, number] = [0, 0];

  constructor(private readonly camera: Camera) {}

  /** Follow f (-1: let go). */
  follow(f: number): void {
    this.faction = f;
    this.moves = this.camera.moves;
  }

  /** Follow the next player still in, by `dir`. */
  cycle(w: World, dir: number): void {
    this.follow(nextPlayer(w, this.faction, dir));
  }

  /** Each frame: let go if the player panned; move on if the one followed is out; ease toward them. */
  update(w: World, dt: number): void {
    if (this.faction < 0) return;
    if (this.camera.moves !== this.moves) return this.follow(-1);
    if (w.factions[this.faction]?.eliminated) this.cycle(w, 1);
    if (this.faction < 0 || !watchPoint(w, this.faction, this.pt)) return;
    this.camera.glide(this.pt[0], this.pt[1], 1 - Math.exp(-dt / EASE));
  }
}
