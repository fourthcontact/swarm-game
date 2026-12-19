/**
 * Alerts (#523): which of your nests are under attack, read from the world on
 * the client. Nothing here changes the world or is hashed. The view draws
 * them (edge markers, a ring on the map) and quick defend acts on them.
 *
 * Noise control: nests near each other share one alert, an alert stays a
 * moment after the fight ends and fades, and only a new alert is announced,
 * at most one every few seconds, and not for a nest announced just before.
 */
import { TICK_HZ } from '../sim/constants';
import { queryRadius } from '../sim/spatial';
import type { World } from '../sim/world';

export const ALERT = {
  /** nests this close (world px) share one alert */
  merge: 260,
  /** seconds an alert stays after its last sign of attack, fading over the last `fade` */
  linger: 5,
  fade: 1.5,
  /** a new alert on a nest announced less than this long ago (s) stays silent: a fight that pauses and resumes sounds once */
  quiet: 12,
  /** at least this long (s) between two announcements */
  gap: 3,
  /** enemy dots on a nest that make an attack on their own; fewer count only once control falls */
  crowd: 3,
  /** how far around a nest (beyond its radius) enemy dots count as attackers */
  reach: 60,
  /** alerts shown at once: the worst win */
  max: 4,
} as const;

const LINGER = ALERT.linger * TICK_HZ;
const QUIET = ALERT.quiet * TICK_HZ;
const GAP = ALERT.gap * TICK_HZ;

export interface Alert {
  /** unique per Alerts, in the order they were raised */
  id: number;
  /** the nest it points at: the worst off of its nests */
  nest: number;
  x: number;
  y: number;
  /** nests it covers */
  nests: number[];
  /** enemy weight on its nests, last seen */
  attackers: number;
  /** 0..1: how close the worst nest is to falling (1: lost) */
  hurt: number;
  /** a nest of it fell */
  lost: boolean;
  /** tick it was raised, and the tick of its last sign of attack */
  t0: number;
  last: number;
  /** tick it was announced (-1: not yet; a silent one carries its nest's last) */
  said: number;
}

/** Your nests under attack, merged and rate-limited. Call `update` once per world tick or frame. */
export class Alerts {
  readonly list: Alert[] = [];
  private nextId = 1;
  private lastSaid = -1e9;
  /** each nest's control and owner when last seen */
  private control = new Float64Array(0);
  private owner = new Int16Array(0);
  /** the tick each nest was last seen under attack, and last announced */
  private hit = new Int32Array(0);
  private saidAt = new Int32Array(0);
  private seenTick = -1;
  private viewer = -2;
  private readonly scratch: number[] = [];

  /** Forget everything, e.g. when the viewer changes (watching another player). */
  reset(): void {
    this.list.length = 0;
    this.seenTick = -1;
  }

  /**
   * Read the world for `viewer`'s nests. Returns the alerts announced by this
   * call (new, or back after going quiet), for a sound and a flash.
   */
  update(w: World, viewer: number): Alert[] {
    const said: Alert[] = [];
    if (viewer !== this.viewer || w.nests.length !== this.control.length) {
      this.viewer = viewer;
      this.reset();
      this.control = new Float64Array(w.nests.length);
      this.owner = new Int16Array(w.nests.length);
      this.hit = new Int32Array(w.nests.length);
      this.saidAt = new Int32Array(w.nests.length).fill(-QUIET - 1);
    }
    if (w.tick === this.seenTick) return said;
    const first = this.seenTick < 0;
    this.seenTick = w.tick;
    const now = w.tick;
    if (viewer < 0) return said;
    for (const n of w.nests) {
      const was = this.owner[n.id], wasC = this.control[n.id];
      this.owner[n.id] = n.owner;
      this.control[n.id] = n.control;
      if (first) continue;
      const lost = was === viewer && n.owner !== viewer;
      if (n.owner !== viewer && !lost) continue;
      const weight = lost ? 0 : this.enemies(w, viewer, n.x, n.y, n.r + ALERT.reach);
      const falling = !lost && n.control < wasC - 1e-9;
      // A stray dot passing by isn't an attack; a nest losing control is, whatever does it (Spear siege drains it from range).
      if (!lost && !falling && !(n.contested && weight >= ALERT.crowd)) continue;
      const hurt = lost ? 1 : 1 - n.control;
      const a = this.near(w, n.id) ?? this.raise(n.id, n.x, n.y, now, this.saidAt[n.id]);
      if (!a.nests.includes(n.id)) a.nests.push(n.id);
      // the worst off nest leads: lost over falling, then the lowest control
      if (hurt > a.hurt || a.nest === n.id) {
        a.nest = n.id;
        a.x = n.x;
        a.y = n.y;
        a.hurt = hurt;
      }
      a.lost ||= lost;
      a.attackers = a.nest === n.id ? weight : Math.max(a.attackers, weight);
      a.last = now;
      this.hit[n.id] = now;
    }
    // A nest quiet for the linger leaves its alert, so a long front doesn't chain into one alert; an empty alert goes.
    for (let i = this.list.length - 1; i >= 0; i--) {
      const a = this.list[i];
      if (now - a.last > LINGER) this.list.splice(i, 1);
      else if (a.nests.length > 1) a.nests = a.nests.filter((id) => id === a.nest || now - this.hit[id] <= LINGER);
    }
    // The worst first: a fall beats a fight, then the most hurt, then the oldest. All are tracked; only the first `max` show.
    this.list.sort((a, b) => Number(b.lost) - Number(a.lost) || b.hurt - a.hurt || a.id - b.id);
    for (const a of this.shown) {
      if (a.said >= 0 || now - this.lastSaid < GAP) continue;
      a.said = now;
      this.lastSaid = now;
      for (const id of a.nests) this.saidAt[id] = now;
      said.push(a);
    }
    return said;
  }

  /** Seconds since nest `id` was last seen under attack (for its ring). */
  nestAge(id: number, tick: number): number {
    return (tick - this.hit[id]) / TICK_HZ;
  }

  /** The alerts on screen: the worst `ALERT.max`. */
  get shown(): Alert[] {
    return this.list.length > ALERT.max ? this.list.slice(0, ALERT.max) : this.list;
  }

  /** 1 while live, falling to 0 over the last `fade` seconds of its linger. */
  life(a: Alert, tick: number): number {
    const left = (LINGER - (tick - a.last)) / TICK_HZ;
    return Math.max(0, Math.min(1, left / ALERT.fade));
  }

  /** Shown alerts newest-announced first: what the jump key steps through. */
  byRecent(): Alert[] {
    return [...this.shown].sort((a, b) => b.said - a.said || b.last - a.last || b.id - a.id);
  }

  /** The alert nest `id` belongs to: the one that has it, else one with a nest within `merge` of it. */
  private near(w: World, id: number): Alert | null {
    for (const a of this.list) if (a.nests.includes(id)) return a;
    const n = w.nests[id];
    for (const a of this.list) {
      for (const k of a.nests) if ((w.nests[k].x - n.x) ** 2 + (w.nests[k].y - n.y) ** 2 <= ALERT.merge ** 2) return a;
    }
    return null;
  }

  private raise(nest: number, x: number, y: number, now: number, saidAt: number): Alert {
    // its nest was announced a moment ago: the same fight, so no second sound
    const said = now - saidAt < QUIET ? saidAt : -1;
    const a: Alert = { id: this.nextId++, nest, x, y, nests: [], attackers: 0, hurt: 0, lost: false, t0: now, last: now, said };
    this.list.push(a);
    return a;
  }

  /** Dots hostile to `p` within r of (x, y): the wild ones count too. */
  private enemies(w: World, p: number, x: number, y: number, r: number): number {
    const s = this.scratch;
    queryRadius(w, x, y, r, s);
    let k = 0;
    for (const j of s) if (w.hostile(w.owner[j], p)) k++;
    return k;
  }
}
