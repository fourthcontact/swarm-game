import { NEUTRAL, TICK_HZ } from './constants';
import type { World } from './world';

/**
 * Map pings and flags (#402): a way to point at a place for your allies.
 * They change nothing in the world, but they go through the command log so
 * every peer holds the same flags and bots can read them (#403). The client
 * shows only its own team's flags.
 *
 * Emotes (#406) ride the same command and list: a cheer or a jeer on the map
 * that everyone sees. A player who is out keeps pinging and emoting, and
 * keeps their flags; bots act only on `heard` flags, so a defeated player
 * can't steer one.
 */

/** What a flag says. 0 is a plain ping ("here"); the rest come from the wheel. */
export const PING_KINDS = ['ping', 'help', 'attack', 'defend', 'going', 'danger'] as const;
export type PingKind = (typeof PING_KINDS)[number];

/** Emotes (#406): kinds after the flags, `PING_KINDS.length + i`. */
export const EMOTE_KINDS = ['cheer', 'jeer', 'laugh', 'wow'] as const;
export type EmoteKind = (typeof EMOTE_KINDS)[number];
/** Every kind a `ping` command may carry: flags, then emotes. */
export const KIND_COUNT = PING_KINDS.length + EMOTE_KINDS.length;
/** Is kind k an emote (#406), not a flag? */
export const isEmote = (k: number): boolean => k >= PING_KINDS.length;
/** Emote i's kind, as a ping command carries it. */
export const emoteKind = (e: EmoteKind): number => PING_KINDS.length + EMOTE_KINDS.indexOf(e);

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
  /** seconds an emote lasts (#406) */
  emoteSecs: 3,
  /** live emotes per player, apart from their flags: a new one replaces the oldest */
  emotes: 2,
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

/**
 * Add p's flag, or emote (#406). False if p is over the spam limit, which
 * flags and emotes share. Inputs are sanitized already.
 */
export function addPing(w: World, p: number, k: number, x: number, y: number, nest: number, unit: number): boolean {
  if (pingWait(w, p) > 0) return false;
  w.pingTat[p] = Math.max(w.pingTat[p], w.tick) + EVERY;
  // An emote sits where it was put: it marks nothing.
  const emote = isEmote(k);
  if (emote) (nest = -1), (unit = 0);
  // Only a live unit is followed; a nest's flag sits on the nest.
  const s = unit > 0 ? w.uidToSlot.get(unit) : undefined;
  const n = nest >= 0 ? w.nests[nest] : undefined;
  if (s !== undefined) (x = w.x[s]), (y = w.y[s]);
  else if (n) (x = n.x), (y = n.y);
  // Flags and emotes each have their own cap, so a cheer never takes down a flag.
  const mine = w.pings.filter((g) => g.p === p && isEmote(g.k) === emote);
  if (mine.length >= (emote ? PING.emotes : PING.live)) w.pings.splice(w.pings.indexOf(mine[0]), 1);
  const secs = emote ? PING.emoteSecs : k === 0 ? PING.pingSecs : PING.flagSecs;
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

/** Can flag kind k be answered (#403, #439)? A flag that asks something: not a plain ping, an emote or a Danger warning (#451). */
export const answerable = (k: number): boolean => k !== 0 && k !== DANGER && !isEmote(k);
const DANGER = PING_KINDS.indexOf('danger');

/**
 * p answers flag `id` (#403): yes or no. Only an ally of the flagger can, not
 * the flagger, and only an `answerable` flag. Each player answers a flag once
 * (#439), so a human can't spam answers; the answer goes when the flag does.
 * False if there's no such live flag, or p answered it. (A player who is out
 * can't send an ack at all: `applyCommand` lets them ping, nothing else.)
 */
export function ackPing(w: World, p: number, id: number, ok: boolean): boolean {
  const g = w.pings.find((q) => q.id === id);
  if (!g || !answerable(g.k) || g.p === p || w.hostile(g.p, p)) return false;
  const bit = 1 << p;
  if ((g.yes | g.no) & bit) return false;
  if (ok) g.yes |= bit;
  else g.no |= bit;
  return true;
}

/**
 * Each tick: flags follow their unit, and drop when they expire or their nest
 * changes hands. A player who goes out keeps theirs (#406).
 */
export function updatePings(w: World): void {
  if (w.pings.length === 0) return;
  w.pings = w.pings.filter((g) => {
    if (g.until <= w.tick) return false;
    if (g.nest >= 0 && w.nests[g.nest].owner !== g.nestOwner) return false;
    if (g.unit) {
      const s = w.uidToSlot.get(g.unit);
      if (s === undefined) g.unit = 0;
      else (g.x = w.x[s]), (g.y = w.y[s]);
    }
    return true;
  });
}

/**
 * What `viewer` sees: their team's flags (#402: enemies never see yours),
 * and everyone's emotes (#406). A spectator with no seat (-1) sees only emotes.
 */
export function pingsFor(w: World, viewer: number): Ping[] {
  const seat = viewer >= 0 && viewer < NEUTRAL;
  return w.pings.filter((g) => isEmote(g.k) || (seat && !w.hostile(g.p, viewer)));
}

/**
 * A flag a bot may act on (#403, #406): not an emote, and from a player still
 * in. Bots read flags only through this, so whatever a defeated player sends
 * changes nothing a bot decides, and nothing in `worldHash`.
 */
export const heard = (w: World, g: Ping): boolean => !isEmote(g.k) && !w.factions[g.p].eliminated;
