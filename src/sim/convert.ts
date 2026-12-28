// Convert (the `convert` rule, #456): dots walk into a Hive,
// Forge, Spire or Den of yours and come out as its kind, for a share of their worth.
// (Into a machine that stands beside the nest for as long as the batch lasts.)
// It makes a nest of a type you need worth holding, and a level on it worth
// feeding: a better nest takes bigger batches, in the same time.
//
// One order is one batch of one kind: the commonest kind among the units
// ordered that the nest doesn't make itself, nearest first. A dot is worth its spawn time,
// less the fee; new dots come out as that time is worked off. Units on their
// way in are UNIT_FEEDING, like those feeding an upgrade, but with
// `feedNest` at -2 - nest id, so the upgrade's counters never see them.
//
// Every number is a proposal (CONVERT env option in probes).
// Reached through playtest.ts, and loaded with the other playtest rules' code.
import { DT, FACTION_UNIT_CAP, Kind, LEVEL_SPAWN_MULT, NEST_KIND, NestType, UNIT_STATS } from './constants';
import { dcos, dsin, TAU } from './mathx';
import { hatch } from './nests';
import { registerConvert } from './playtest';
import { sizeOf } from './rules';
import { inArmy, removeUnit, UNIT_FEEDING, type Convert, type Nest, type World } from './world';

export const CONVERT = {
  /**
   * a batch is worth this much spawn time (s) at level 1: 24 Swarmers, 15 Spears, 9 Shields or 37 Raiders.
   * Levels multiply it, as they do the rate: 36 and 48 Swarmers, over the same 30 s.
   */
  batch: 33.6,
  /**
   * The share of it lost. A quarter was the first idea, as a brake on one perfect mix. Probes found no such
   * mix (a blob that converts all the time loses, even for free), and a quarter ate the gain of a right counter.
   */
  fee: 0.1,
  /** only dots this close to the nest go (px) */
  reach: 400,
  /** seconds of spawn time worked off a second at level 1 (levels multiply it, as they do spawning) */
  rate: 1,
};

/** The machine beside a nest at work: its radius, and how far its centre stands outside the nest's edge (px). */
export const MACHINE = { r: 16, out: 38 };

/** The machine's radius in this match. */
export const machineR = (w: World): number => MACHINE.r * sizeOf(w, 'machine');

/** The nest types that convert: not a Bastion, whose job is defence. */
const CONVERTERS: readonly number[] = [NestType.Hive, NestType.Forge, NestType.Spire, NestType.Swift];

/** Rounding slack when spawn times are added up. */
const EPS = 1e-6;

/** What a dot of kind `k` is worth inside a nest, in seconds of spawn time. */
export const convertWorth = (k: number): number => UNIT_STATS[k].interval * (1 - CONVERT.fee);

/** The batch nest `id` is working on, or undefined. */
export const convertAt = (w: World, id: number): Convert | undefined => w.converts?.find((c) => c.nest === id);

/** Is `n` a nest p could convert at, busy or not? */
export function converter(w: World, p: number, n: Nest | undefined): boolean {
  return !!w.rules.convert && !!n && n.owner === p && CONVERTERS.includes(n.type) && !!(w.factions[p].nestTypes & (1 << n.type));
}

/** No work at `n`: it is fought over, locked, or not whole (Spears drain it from out of its ring). Dots on their way in defend it. */
export const convertHalted = (w: World, n: Nest): boolean => n.contested || n.control < 1 || n.lockedUntil > w.tick;

/** Why p can't convert at `n` right now, or null. */
export function convertBlock(w: World, p: number, n: Nest | undefined): 'locked' | 'target' | 'needless' | null {
  if (!w.rules.convert) return 'locked';
  if (!n || !converter(w, p, n) || convertHalted(w, n)) return 'target';
  return convertAt(w, n.id) ? 'needless' : null;
}

export interface ConvertPick {
  /** the kind that goes in, and the slots, nearest first */
  kind: number;
  slots: number[];
  /** the kind that comes out, and how many */
  out: number;
  count: number;
}

/** The dots of `slots` that would go into `n`, and what would come out; null if nothing would. The client's badges ask this too. */
export function convertPick(w: World, p: number, n: Nest, slots: readonly number[]): ConvertPick | null {
  if (!converter(w, p, n)) return null;
  const out = NEST_KIND[n.type];
  const d2 = (s: number) => (w.x[s] - n.x) ** 2 + (w.y[s] - n.y) ** 2;
  const by: number[][] = [[], [], [], []];
  for (const s of slots) {
    // Not wall Shields, dots walking into a gate, or dots in a fight: going in is no way out of one.
    if (w.owner[s] !== p || !inArmy(w, s) || w.wallHold[s] || w.via[s] || w.engaged[s] || w.kind[s] > Kind.Swift) continue;
    if (w.kind[s] !== out && d2(s) <= CONVERT.reach * CONVERT.reach) by[w.kind[s]].push(s);
  }
  let kind = 0;
  for (let k = 1; k < by.length; k++) if (by[k].length > by[kind].length) kind = k;
  const most = Math.floor((CONVERT.batch * LEVEL_SPAWN_MULT[n.level]) / UNIT_STATS[kind].interval + EPS);
  const take = by[kind].sort((a, b) => d2(a) - d2(b) || a - b).slice(0, most);
  const count = Math.floor((take.length * convertWorth(kind)) / UNIT_STATS[out].interval + EPS);
  return count > 0 ? { kind, slots: take, out, count } : null;
}

/**
 * Where nest `n`'s machine stands: on the side the dots come from, or the nearest side to it with room.
 * Hemmed in, by rock or a ring of wall Shields, it stands closer; with no room at all, on the nest itself.
 */
function site(w: World, n: Nest, slots: readonly number[]): [number, number] {
  let dx = 0, dy = 0;
  for (const s of slots) (dx += w.x[s] - n.x), (dy += w.y[s] - n.y);
  const d = Math.sqrt(dx * dx + dy * dy);
  d > 1e-6 ? ((dx /= d), (dy /= d)) : ((dx = 1), (dy = 0));
  const r = machineR(w), room = r + 6;
  for (const far of [MACHINE.out * sizeOf(w, 'machine'), r]) {
    for (let k = 0; k < 16; k++) {
      // 0, then a sixteenth of a turn to one side and the other, and so on round
      const a = ((k & 1 ? 1 : -1) * ((k + 1) >> 1) * TAU) / 16, c = dcos(a), s = dsin(a);
      const x = n.x + (dx * c - dy * s) * (n.r + far), y = n.y + (dx * s + dy * c) * (n.r + far);
      if (x < room || y < room || x > w.width - room || y > w.height - room) continue;
      // (nor behind a thin wall from its nest)
      if (w.terrain.hasWalls && (w.terrain.clearance(x, y) < room || !w.terrain.los(n.x, n.y, x, y))) continue;
      if (w.nests.some((m) => m !== n && (m.x - x) ** 2 + (m.y - y) ** 2 < (m.r + room) ** 2)) continue;
      let clear = true;
      for (let i = 0; clear && i < w.n; i++) clear = !w.alive[i] || !w.wallHold[i] || (w.x[i] - x) ** 2 + (w.y[i] - y) ** 2 >= room * room;
      if (clear) return [x, y];
    }
  }
  return [n.x, n.y];
}

/** Where new dots leave the machine, and which way: the side a quarter turn round from the nest. */
export function outlet(c: Convert, n: Nest, r: number): { x: number; y: number; dx: number; dy: number } {
  const ux = c.x - n.x, uy = c.y - n.y, d = Math.sqrt(ux * ux + uy * uy) || 1;
  const dx = -uy / d, dy = ux / d;
  return { x: c.x + dx * r, y: c.y + dy * r, dx, dy };
}

/** The `convert` order. */
function order(w: World, p: number, id: number, slots: number[]): 'locked' | 'target' | 'needless' | 'units' | null {
  const n = w.nests[id];
  const why = convertBlock(w, p, n);
  if (why) return why;
  const pick = convertPick(w, p, n, slots);
  if (!pick) return 'units';
  const [x, y] = site(w, n, pick.slots);
  for (const s of pick.slots) {
    w.state[s] = UNIT_FEEDING;
    w.feedNest[s] = -2 - id;
    w.march[s] = w.thenAr[s] = w.outNest[s] = 0;
  }
  (w.converts ??= []).push({ nest: id, p, kind: pick.kind, out: pick.out, x, y, coming: pick.slots.length, back: [], inside: 0, bank: 0, work: 0 });
  return null;
}

/** Back to the army: to the nest while it's still theirs (it is under attack), else where the dot stands. */
function standDown(w: World, s: number, n: Nest): void {
  const home = n.owner === w.owner[s];
  w.state[s] = 0;
  w.feedNest[s] = -1;
  w.ox[s] = home ? n.x : w.x[s];
  w.oy[s] = home ? n.y : w.y[s];
  w.arrive[s] = home ? n.r + 14 : 20 * (w.rules.spacing ?? 1);
  w.settled[s] = 0;
}

/** Dots called off go in again once nobody fights over the nest. One with any other order by then, from its player or a gate, is let go. */
function resume(w: World, c: Convert, n: Nest): void {
  c.back = c.back.filter((u) => {
    const s = w.uidToSlot.get(u);
    // (an outrider is on an errand of its own, and comes back to its order)
    if (s !== undefined && w.outNest[s]) return true;
    if (s === undefined || !inArmy(w, s) || w.via[s] || w.ox[s] !== n.x || w.oy[s] !== n.y || w.arrive[s] !== n.r + 14) return false;
    if (convertHalted(w, n) || w.engaged[s]) return true;
    w.state[s] = UNIT_FEEDING;
    w.feedNest[s] = -2 - n.id;
    return false;
  });
}

/** A converting unit's step, before it moves: false once it has gone in. It may have rejoined the army instead. */
function walk(w: World, s: number): boolean {
  const n = w.nests[-2 - w.feedNest[s]];
  const c = convertAt(w, n.id);
  if (!c || c.p !== w.owner[s] || n.owner !== c.p || convertHalted(w, n)) {
    standDown(w, s, n);
    if (c && c.p === w.owner[s]) c.back.push(w.uid[s]);
    return true;
  }
  if ((c.x - w.x[s]) ** 2 + (c.y - w.y[s]) ** 2 >= machineR(w) ** 2) return true;
  c.bank += convertWorth(w.kind[s]);
  c.inside++;
  removeUnit(w, s);
  return false;
}

/** Every batch's step: work off the time banked, and let the new dots out. */
function update(w: World): void {
  const list = w.converts!;
  if (!list.length) return;
  for (const c of list) {
    c.coming = 0;
    if (c.back.length) resume(w, c, w.nests[c.nest]);
  }
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i] || w.state[i] !== UNIT_FEEDING || w.feedNest[i] > -2) continue;
    const c = convertAt(w, -2 - w.feedNest[i]);
    if (c) c.coming++;
  }
  w.converts = list.filter((c) => {
    const n = w.nests[c.nest];
    if (n.owner !== c.p) {
      // The nest fell with them inside.
      w.factions[c.p].stats.lost += Math.ceil(c.inside);
      return false;
    }
    if (convertHalted(w, n)) return true;
    const each = UNIT_STATS[c.out].interval;
    if (c.bank + EPS >= each) {
      c.work += DT * CONVERT.rate * LEVEL_SPAWN_MULT[n.level];
      // Past the supply cap is fine: what comes out is worth no more than what went in, and spawning
      // stays blocked until the army is back under it. The hard cap on dots holds.
      if (c.work < each || w.unitCount[c.p] >= FACTION_UNIT_CAP || hatch(w, n, c.out, outlet(c, n, machineR(w))) < 0) return true;
      c.work -= each;
      // The new dot frees its share of the supply the old ones hold.
      c.inside -= (c.inside * each) / c.bank;
      c.bank -= each;
      return true;
    }
    if (c.coming || c.back.length) return true;
    // What's too little for a dot goes toward the nest's next one.
    n.spawnAcc += Math.max(0, c.bank);
    return false;
  });
}

/** Supply p's dots inside nests still use: none is freed before what they became is out. */
function held(w: World, p: number): number {
  let k = 0;
  for (const c of w.converts!) if (c.p === p) k += c.inside;
  return k;
}

registerConvert({ order, pick: (w, p, n, slots) => (convertBlock(w, p, n) ? null : convertPick(w, p, n, slots)), walk, at: convertAt, update, held });
