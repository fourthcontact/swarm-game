import { NEUTRAL, TICK_HZ } from './constants';
import type { World } from './world';

/**
 * Map pings and flags (#402): a way to point at a place for your allies.
 * They change nothing in the world, but they go through the command log so
 * every peer holds the same flags and bots can read them (#403). The client
 * shows only its own team's flags.
 */

/** What a flag says. 0 is a plain ping ("here"); the rest come from the wheel. */
export const PING_KINDS = ['ping', 'help', 'attack', 'defend', 'going', 'danger'] as const;
export type PingKind = (typeof PING_KINDS)[number];

export const PING = {
  /** seconds a plain ping lasts */
  pingSecs: 4,
  /** seconds a flag lasts */
  flagSecs: 10,
  /** live flags per player: a new one replaces that player's oldest */
  live: 3,
  /** spam limit: this many pings at once, then one per `every` seconds */
  burst: 3,
  every: 1.5,
} as const;

const EVERY = Math.round(PING.every * TICK_HZ);

export interface Ping {
  /** unique in the match, in the order they landed */
  id: number;
  /** who flagged it */
  p: number;
  /** index into PING_KINDS */
  k: number;
  x: number;
  y: number;
  /** a nest it sits on (-1: none), and that nest's owner when flagged: it clears when the nest changes hands */
  nest: number;
  nestOwner: number;
  /** a unit it follows (uid; 0: none). Once the unit dies the flag stays where it was. */
  unit: number;
  t0: number;
  until: number;
  /** allies who answered it (#403), as faction bitmasks: yes, help is coming; no, it isn't */
  yes: number;
  no: number;
}

/**
 * Ticks until p may ping again (0: now). A GCRA limit: `pingTat` is when p's
 * budget is next full, so a burst of PING.burst goes at once, then one per
 * PING.every.
 */
export function pingWait(w: World, p: number): number {
  return Math.max(0, w.pingTat[p] - w.tick - (PING.burst - 1) * EVERY);
}

/** Add p's flag. False if p is over the spam limit. Inputs are sanitized already. */
export function addPing(w: World, p: number, k: number, x: number, y: number, nest: number, unit: number): boolean {
  if (pingWait(w, p) > 0) return false;
  w.pingTat[p] = Math.max(w.pingTat[p], w.tick) + EVERY;
  // Only a live unit is followed; a nest's flag sits on the nest.
  const s = unit > 0 ? w.uidToSlot.get(unit) : undefined;
  const n = nest >= 0 ? w.nests[nest] : undefined;
  if (s !== undefined) (x = w.x[s]), (y = w.y[s]);
  else if (n) (x = n.x), (y = n.y);
  const mine = w.pings.filter((g) => g.p === p);
  if (mine.length >= PING.live) w.pings.splice(w.pings.indexOf(mine[0]), 1);
  const secs = k === 0 ? PING.pingSecs : PING.flagSecs;
  // One anchor: a flag following a unit doesn't also clear with a nest.
  const onNest = s === undefined && !!n;
  w.pings.push({
    id: w.pingSeq++,
    p,
    k,
    x,
    y,
    nest: onNest ? nest : -1,
    nestOwner: onNest ? n.owner : -1,
    unit: s !== undefined ? unit : 0,
    t0: w.tick,
    until: w.tick + Math.round(secs * TICK_HZ),
    yes: 0,
    no: 0,
  });
  return true;
}

/**
 * p answers flag `id` (#403): yes or no. Only an ally of the flagger can, not
 * the flagger, and a later answer replaces p's earlier one. False if there's
 * no such live flag.
 */
export function ackPing(w: World, p: number, id: number, ok: boolean): boolean {
  const g = w.pings.find((q) => q.id === id);
  if (!g || g.p === p || w.hostile(g.p, p)) return false;
  const bit = 1 << p;
  g.yes = ok ? g.yes | bit : g.yes & ~bit;
  g.no = ok ? g.no & ~bit : g.no | bit;
  return true;
}

/** Each tick: flags follow their unit, and drop when they expire, their nest changes hands, or their player is out. */
export function updatePings(w: World): void {
  if (w.pings.length === 0) return;
  w.pings = w.pings.filter((g) => {
    if (g.until <= w.tick || w.factions[g.p].eliminated) return false;
    if (g.nest >= 0 && w.nests[g.nest].owner !== g.nestOwner) return false;
    if (g.unit) {
      const s = w.uidToSlot.get(g.unit);
      if (s === undefined) g.unit = 0;
      else (g.x = w.x[s]), (g.y = w.y[s]);
    }
    return true;
  });
}

/** The flags `viewer` sees: their team's (#402: enemies never see yours). A spectator (-1) sees none. */
export function pingsFor(w: World, viewer: number): Ping[] {
  if (viewer < 0 || viewer >= NEUTRAL) return [];
  return w.pings.filter((g) => !w.hostile(g.p, viewer));
}
