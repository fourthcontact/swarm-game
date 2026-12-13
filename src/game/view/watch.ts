/**
 * Following a player while you watch (#406): out of the match, the camera
 * can ride along with any player still in it, and step through them in
 * turn. Client only: it reads the world and moves the camera.
 */
import { NEUTRAL } from '../../sim/constants';
import { echoOf } from '../../sim/echoes';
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

/** CSS px a press on an emote button moves before it's a drag onto the map, not a tap (#453) */
export const EMOTE_DRAG = 10;

/** The world point under (clientX, clientY), for a canvas at `rect` drawn at `dpr` device px per CSS px. */
export function clientToWorld(camera: Camera, rect: { left: number; top: number }, dpr: number, clientX: number, clientY: number): [number, number] {
  return camera.toWorld((clientX - rect.left) * dpr, (clientY - rect.top) * dpr);
}

/** Seconds for the camera to close most of the gap to whoever it follows. */
const EASE = 0.35;

/** Who the camera follows, and when the player takes it back. */
export class Watch {
  /** the faction followed; -1: nobody, the camera is free */
  faction = -1;
  /** Echoes (#443): the faction whose wisp the camera rides instead; -1: none */
  echo = -1;
  /** the emote picked in the bar, waiting for a tap on the map (#453); -1: none */
  armed = -1;
  /** the camera's `moves` when we last moved it: a pan since then frees it */
  private moves = 0;
  private readonly pt: [number, number] = [0, 0];

  constructor(private readonly camera: Camera) {}

  /** Follow f (-1: let go). */
  follow(f: number): void {
    this.faction = f;
    this.echo = -1;
    this.moves = this.camera.moves;
  }

  /** Ride along with p's wisp (#443): its player's own Echo, from the moment it rises. */
  followEcho(p: number): void {
    this.follow(-1);
    this.echo = p;
  }

  /** Pick emote kind k to drop with the next tap on the map, or put it down if it's already picked (#453). */
  arm(k: number): void {
    this.armed = this.armed === k ? -1 : k;
  }

  /** Put the picked emote down. True if one was picked. */
  disarm(): boolean {
    const was = this.armed >= 0;
    this.armed = -1;
    return was;
  }

  /**
   * A tap on the map while watching (#453): the picked emote lands there, sent
   * through `send`, and is used up. False if none was picked.
   */
  dropAt(wx: number, wy: number, send: (x: number, y: number, k: number) => void): boolean {
    const k = this.armed;
    if (k < 0) return false;
    this.armed = -1;
    send(wx, wy, k);
    return true;
  }

  /** Follow the next player still in, by `dir`. */
  cycle(w: World, dir: number): void {
    this.follow(nextPlayer(w, this.faction, dir));
  }

  /** Each frame: let go if the player panned; move on if the one followed is out; ease toward them. */
  update(w: World, dt: number): void {
    if (this.echo >= 0) {
      const e = echoOf(w, this.echo);
      if (this.camera.moves !== this.moves || !e) return this.follow(-1);
      return this.camera.glide(e.x, e.y, 1 - Math.exp(-dt / EASE));
    }
    if (this.faction < 0) return;
    if (this.camera.moves !== this.moves) return this.follow(-1);
    if (w.factions[this.faction]?.eliminated) this.cycle(w, 1);
    if (this.faction < 0 || !watchPoint(w, this.faction, this.pt)) return;
    this.camera.glide(this.pt[0], this.pt[1], 1 - Math.exp(-dt / EASE));
  }
}
