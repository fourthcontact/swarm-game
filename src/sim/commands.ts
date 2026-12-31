import { ATTUNE, Kind, LEVEL, MAX_LEVEL, NEUTRAL, PACTS, POWER, POWER_NEST, UNIT_STATS, UPGRADE_COST, UPGRADE_PICK_RADIUS, TICK_HZ, VARIANTS, WARP, type NestPower } from './constants';
import { formationMove, paceMove } from './formation';
import { gateAt, openGate, routeMove, sendInto, warpPlan } from './gates';
import { attuneBlock, attuneNest } from './doctrine';
import { loseHold } from './nests';
import { steerEcho } from './echoes';
import { dropR } from './events';
import { clamp } from './mathx';
import { POWER_LOCK } from './mods';
import { sizeOf } from './rules';
import { sanitizeCommand } from './sanitize';
import { pickStart } from './starts';
import { convertSim, paceOf, wallsSim } from './playtest';
import { takeBoon } from './modes/siege';
import { ackPing, addPing } from './pings';
import { groupPick, orderCost, orderSpend, slotsCost } from './powerPrice';
import { queryRadius } from './spatial';
import { inArmy, pushFx, removeUnit, spawnUnit, UNIT_FEEDING, type Nest, type World } from './world';

/**
 * Everything a player (human, bot, or later a remote peer) can do.
 * Units are referenced by uid, never by slot, so commands stay valid
 * across machines and ticks. Selection itself is client-only state.
 */
export type Command =
  /** `loose` (#505): skip the formation a mixed group would otherwise take (FORMATION in constants.ts) */
  | { t: 'move'; p: number; units: number[]; x: number; y: number; nest: number; loose?: boolean }
  | { t: 'rally'; p: number; nests: number[]; x: number; y: number }
  | { t: 'upgrade'; p: number; nest: number }
  | { t: 'surge'; p: number; units: number[] }
  | { t: 'nova'; p: number; units: number[] }
  | { t: 'fortify'; p: number; units: number[] }
  | { t: 'barrage'; p: number; x: number; y: number }
  | { t: 'blink'; p: number; units: number[]; x: number; y: number }
  | { t: 'lockdown'; p: number; nest: number }
  /** Attune (#461): p retypes its nest `nest` to NestType `type`, for ATTUNE.cost energy */
  | { t: 'attune'; p: number; nest: number; type: number }
  /** Drawn walls (#534): p's selected Shields hold a wall along the stroke `pts` [x, y, x, y, ...] (walls.ts) */
  | { t: 'wall'; p: number; units: number[]; pts: number[] }
  /** Drawn walls (#534): p's selected units take guard posts behind p's wall nearest (x, y) (walls.ts) */
  | { t: 'guard'; p: number; units: number[]; x: number; y: number }
  /** Convert (convert.ts): of p's selected units, one kind goes into p's nest `nest` and comes out as its type */
  | { t: 'convert'; p: number; nest: number; units: number[] }
  /** tutorial missions only (endless worlds): bring the next wild swarm forward to `secs` from now */
  | { t: 'summon'; p: number; secs: number }
  /** Hold the line (#67): take boon `k` of the current offer */
  | { t: 'boon'; p: number; k: number }
  /** Resignation (#291): p gives up; its dots die and its nests go unowned */
  | { t: 'resign'; p: number }
  /** The slower pace: p lets the bots of `team`, who asked, resign (ok) or has them play on (ai/bot/resign.ts) */
  | { t: 'concede'; p: number; team: number; ok: boolean }
  /**
   * A map ping or flag for p's allies (#402): kind `k` (PING_KINDS) at (x, y),
   * on nest `nest` (-1: none) or following unit uid `unit` (0: none). Kinds
   * past the flags are emotes, for everyone (#406). A player who is out may
   * still send these, and nothing else.
   */
  | { t: 'ping'; p: number; k: number; x: number; y: number; nest: number; unit: number }
  /** p answers an ally's flag `id` (#403): help is coming (ok) or it isn't. Bots and players (#439), once each per flag. */
  | { t: 'ack'; p: number; id: number; ok: boolean }
  /** Warp (#407): p opens a gate from near (x, y) to near (tx, ty), each end by a nest p's team holds */
  | { t: 'warp'; p: number; x: number; y: number; tx: number; ty: number; units: number[] }
  /** Echoes (#443): p, knocked out, sends their wisp drifting toward (x, y); on a drop spot it votes there */
  | { t: 'echo'; p: number; x: number; y: number }
  /** Choose your start (#514): p's start nest becomes `type` (START_PICK.types), early in a match that has picks */
  | { t: 'start'; p: number; type: number };

/** True if p holds (fully controls) a nest that grants this power. */
export function hasPower(w: World, p: number, power: NestPower): boolean {
  const mods = w.factions[p].mods;
  if (mods.noPowers || mods.lockedPowers & POWER_LOCK[power]) return false;
  const type = POWER_NEST[power];
  if (!(w.factions[p].nestTypes & (1 << type))) return false;
  for (const n of w.nests) if (n.owner === p && n.type === type && n.control >= 1) return true;
  return false;
}

/** Power multiplier from the best nest of its type held: level 3 boosts it. */
export function powerBoost(w: World, p: number, power: NestPower): number {
  const type = POWER_NEST[power];
  for (const n of w.nests) if (n.owner === p && n.type === type && n.control >= 1 && n.level >= 3) return LEVEL.powerBoost;
  return 1;
}

/** The nest a Barrage at (x, y) launches from: the nearest one p owns within range, or null. */
export function barrageLaunch(w: World, p: number, x: number, y: number): Nest | null {
  let best: Nest | null = null, bd = (POWER.barrageRange * sizeOf(w, 'launch')) ** 2;
  for (const n of w.nests) {
    if (n.owner !== p) continue;
    const d = (n.x - x) ** 2 + (n.y - y) ** 2;
    if (d <= bd) {
      bd = d;
      best = n;
    }
  }
  return best;
}

/** Ticks a Barrage shell takes to land: a short launch, then a fixed speed over the distance. */
export function barrageFlight(dx: number, dy: number): number {
  return Math.round((POWER.barrageLaunch + Math.sqrt(dx * dx + dy * dy) / POWER.barrageSpeed) * TICK_HZ);
}

/** Dots still needed to repair a nest's control and finish its next level. */
export function feedNeed(n: { control: number; level: number; feedProgress: number; feedIncoming: number }): number {
  const repair = n.control < 1 ? Math.ceil((1 - n.control) / LEVEL.repair - 1e-9) : 0;
  const grow = n.level < MAX_LEVEL ? UPGRADE_COST[n.level] - n.feedProgress : 0;
  return repair + grow - n.feedIncoming;
}

const scratch: number[] = [];
/** blinkStop's output, reused (#534) */
const blinkOut = [0, 0];

/**
 * Cluster's three aim points (#125): greedily, the enemy within `reach` of
 * (x, y) with the most enemies within `r` of it not yet under a shell. A shell
 * with nobody left to cover lands on the aim point.
 */
function clusterAims(w: World, p: number, x: number, y: number, reach: number, r: number): [number, number][] {
  queryRadius(w, x, y, reach, scratch);
  const foes = scratch.filter((j) => w.hostile(w.owner[j], p));
  const near = (a: number, b: number) => (w.x[a] - w.x[b]) ** 2 + (w.y[a] - w.y[b]) ** 2 <= r * r;
  const covered = new Set<number>();
  const out: [number, number][] = [];
  for (let k = 0; k < 3; k++) {
    let best = -1, most = 0;
    for (const a of foes) {
      let m = 0;
      for (const b of foes) if (!covered.has(b) && near(a, b)) m++;
      if (m > most) (most = m), (best = a);
    }
    if (best < 0) {
      out.push([x, y]);
      continue;
    }
    out.push([w.x[best], w.y[best]]);
    for (const b of foes) if (near(best, b)) covered.add(b);
  }
  return out;
}

/** uids -> slots, keeping only idle-able units owned by p */
function resolve(w: World, p: number, uids: number[]): number[] {
  const out: number[] = [];
  for (const u of uids) {
    const s = w.uidToSlot.get(u);
    if (s === undefined || w.owner[s] !== p || !inArmy(w, s)) continue;
    out.push(s);
  }
  return out;
}

function centroid(w: World, slots: number[]): [number, number] {
  let sx = 0, sy = 0;
  for (const s of slots) {
    sx += w.x[s];
    sy += w.y[s];
  }
  return [sx / slots.length, sy / slots.length];
}

/** How far a Nova reaches from the middle of the `n` dots casting it (`mult`: the caster's mods). */
export function novaRadius(n: number, mult = 1): number {
  return Math.min(POWER.novaRadiusMax, POWER.novaRadiusBase + Math.sqrt(n) * POWER.novaRadiusGrowth) * mult;
}

/** Enemies a Nova of `n` of p's dots round (x, y) would hit. Bots ask before one that reaches less far than usual (#456). */
export function novaHits(w: World, p: number, x: number, y: number, n: number): number {
  queryRadius(w, x, y, novaRadius(n, w.factions[p].mods.novaRadius) * sizeOf(w, 'nova'), scratch);
  let k = 0;
  for (const j of scratch) if (w.hostile(w.owner[j], p)) k++;
  return k;
}

/** A Surge's price on `n` dots before mods (#469): a base plus `surgePerDot` for each dot. */
export const surgePrice = (n: number): number => POWER.surgeCost + POWER.surgePerDot * n;

/** What a Surge on `n` of p's dots costs p. */
export function surgeCost(w: World, p: number, n: number): number {
  return surgePrice(n) * w.factions[p].mods.surgeCost;
}

/** How many of `n` dots p can Surge with `energy` (#469): the most whose price it covers. */
export function surgeFits(w: World, p: number, n: number, energy: number): number {
  let k = n;
  while (k > 0 && surgeCost(w, p, k) > energy) k--;
  return k;
}

/** The full price of a Surge order on these uids: the price of the dots it reaches (#469). For the client's button. */
export const surgeOrderCost = (w: World, p: number, uids: Iterable<number>): number => orderCost(w, p, 'surge', uids);

/**
 * What a Surge order on these uids would spend now (#469): its full price, or,
 * when p's energy is short, the price of the dots that energy covers. 0: none.
 */
export const surgeOrderSpend = (w: World, p: number, uids: Iterable<number>): number => orderSpend(w, p, 'surge', uids);

/**
 * The dots of `slots` that p can Surge (#469): all of them if `afford` passes
 * their price, else as many as it passes, nearest (x, y) first (ties by slot),
 * else none. Bots and the proxy pick their Surge group with this.
 */
export const surgePick = (w: World, p: number, afford: (cost: number) => boolean, slots: number[], x: number, y: number): number[] =>
  groupPick(w, p, 'surge', afford, slots, x, y);

/** How far n dots spread round an order point; in `w`, at its own spacing (#456). */
export function groupArrive(n: number, w?: World): number {
  return 6 + Math.sqrt(n) * 4.2 * (w ? sizeOf(w, 'spacing') : 1);
}

/**
 * The crystal or supply drop an order to (x, y) is for (#456): the nearest
 * whose zone, or just outside it, the point is in. Only where zones are
 * smaller than usual: a group then goes to the middle of one, as it does to a
 * nest's, or half of it stops outside.
 */
export function zoneAt(w: World, x: number, y: number): { x: number; y: number; r: number } | null {
  // (an order onto a gate's ring is for the gate, whatever lies beside it)
  if (!w.rules.small || gateAt(w, x, y)) return null;
  let best: { x: number; y: number; r: number } | null = null, bd = Infinity;
  const look = (z: { x: number; y: number }, r: number) => {
    const d = Math.sqrt((z.x - x) ** 2 + (z.y - y) ** 2);
    if (d <= r * 1.25 && d < bd) (bd = d), (best = { x: z.x, y: z.y, r });
  };
  for (const c of w.crystals) look(c, c.r);
  for (const from of [w.events, w.siege]) for (const d of from?.drops ?? []) look(d, dropR(w));
  return best;
}

/** dots in the same or touching squares this wide (px) share one Blink effect */
const KNOT = 48;

/**
 * The knots of dots in a Blink, biggest first, and the middle of each before
 * the jump. Every dot jumps by the same vector from where it stands, so a
 * scattered group needs an effect at each knot: with one in the middle of
 * them all, the outliers looked like dots teleporting on their own. Render
 * only: it decides nothing but the fx.
 */
function blinkKnots(w: World, slots: number[]): { slots: number[]; x: number; y: number }[] {
  const cols = Math.ceil(w.width / KNOT) + 2;
  const cells = new Map<number, number[]>();
  for (const s of slots) {
    const c = (Math.floor(w.y[s] / KNOT) + 1) * cols + Math.floor(w.x[s] / KNOT) + 1;
    const at = cells.get(c);
    if (at) at.push(s);
    else cells.set(c, [s]);
  }
  const out: { slots: number[]; x: number; y: number }[] = [];
  for (const first of [...cells.keys()]) {
    if (!cells.has(first)) continue;
    const knot: number[] = [], todo = [first];
    while (todo.length) {
      const c = todo.pop()!;
      const at = cells.get(c);
      if (!at) continue;
      cells.delete(c);
      knot.push(...at);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) todo.push(c + dy * cols + dx);
    }
    const [x, y] = centroid(w, knot);
    out.push({ slots: knot, x, y });
  }
  return out.sort((a, b) => b.slots.length - a.slots.length || a.slots[0] - b.slots[0]);
}

/**
 * Blink Echo (#60): harmless ghosts stay behind where the group was. They draw
 * fire like Shields, never fight or capture, and don't count toward the army.
 */
function echo(w: World, p: number, slots: number[], cx: number, cy: number): void {
  const E = VARIANTS.echo;
  const n = Math.min(E.max, Math.max(1, Math.round(slots.length * E.per)));
  for (let k = 0; k < n; k++) {
    // Evenly through the group, so a mixed group leaves a mixed echo, each
    // ghost in the shape of the unit it copies and spread over the footprint.
    const s = slots[Math.floor((k * slots.length) / n)];
    const x = (w.x[s] + cx) / 2, y = (w.y[s] + cy) / 2;
    const g = spawnUnit(w, p, w.kind[s], x, y, x, y, 4);
    if (g < 0) return;
    w.ghost[g] = w.tick + E.ticks;
    w.hp[g] = E.hp;
    w.unitCount[p]--;
    w.ghosts++;
  }
}

/** Lockdown Siphon (#60): ticks until p may lock again (one siphon at a time, then a rest). */
export function siphonWait(w: World, p: number): number {
  if (!w.factions[p].mods.siphon) return 0;
  let until = 0;
  for (const n of w.nests) if (n.lockedBy === p) until = Math.max(until, n.lockedUntil + VARIANTS.siphon.rest);
  return Math.max(0, until - w.tick);
}

/** Blood price (#60): the units a power costs instead of `energy`. */
export const bloodCost = (energy: number): number => Math.ceil(energy / PACTS.bloodPerUnit);

/**
 * Sacrifice n of p's units from `slots` for a power, those nearest (x, y)
 * first. Returns the rest.
 */
function sacrifice(w: World, p: number, slots: number[], n: number, x: number, y: number): number[] {
  const d2 = (s: number) => (w.x[s] - x) ** 2 + (w.y[s] - y) ** 2;
  const order = [...slots].sort((a, b) => d2(a) - d2(b) || a - b);
  for (let k = 0; k < n; k++) {
    const s = order[k];
    w.deaths.push(w.x[s], w.y[s], p, 0);
    w.factions[p].stats.lost++;
    removeUnit(w, s);
  }
  return order.slice(n);
}

/**
 * Short of energy, a Surge or Fortify takes the dots it covers, nearest the
 * group's middle (#469); none, and the group is empty. Under Blood price the
 * whole group (it pays in units).
 */
function afford(w: World, p: number, power: 'surge' | 'fortify', group: number[]): number[] {
  const f = w.factions[p];
  if (f.mods.bloodPrice || !group.length) return group;
  return groupPick(w, p, power, (cost) => f.energy >= cost, group, ...centroid(w, group));
}

/**
 * Pay for a power: its energy, or under Blood price its units. A group power
 * (`group` given) needs someone in it and pays from it (those nearest its
 * middle, as Nova does), leaving at least `keep`; other powers (`group` null)
 * pay with p's units nearest (x, y). Returns the group left to cast with, or
 * null if p can't cast.
 */
function pay(w: World, p: number, cost: number, group: number[] | null, keep: number, x = 0, y = 0): number[] | null {
  if (group && group.length < Math.max(1, keep)) return null;
  const f = w.factions[p];
  if (!f.mods.bloodPrice) {
    if (f.energy < cost) return null;
    f.energy -= cost;
    return group ?? [];
  }
  const n = bloodCost(cost);
  let from = group;
  if (from) [x, y] = centroid(w, from);
  else {
    from = [];
    for (let i = 0; i < w.n; i++) if (w.owner[i] === p && inArmy(w, i)) from.push(i);
  }
  if (from.length - n < Math.max(1, keep)) return null;
  const rest = sacrifice(w, p, from, n, x, y);
  return group ? rest : [];
}

/**
 * Why a command did nothing (#161): the sender's client clears its pending
 * marker and says so. `upgrade` already has its own effect (upgradeFail).
 */
export type Reject = 'invalid' | 'locked' | 'units' | 'cost' | 'power' | 'target' | 'needless' | 'upgrade';
export const REJECTS: readonly Reject[] = ['invalid', 'locked', 'units', 'cost', 'power', 'target', 'needless', 'upgrade'];

const isPower = (t: Command['t']): t is keyof typeof POWER_LOCK => t in POWER_LOCK;

/**
 * Apply one command. It may come from a remote peer, so it is sanitized first
 * (#154) and dropped if malformed; then it is checked against what p may do.
 */
export function applyCommand(w: World, cmd: Command): Reject | null {
  const c = sanitizeCommand(w, cmd);
  if (!c) return 'invalid';
  const f = w.factions[c.p];
  // Out of the match, a player can still ping and emote (#406): nothing that changes the world.
  // An Echo (#443) is only for players who are out, and only where the room turned them on.
  if (c.t === 'echo') return f && !w.over && steerEcho(w, c.p, c.x, c.y) ? null : 'invalid';
  if (!f || !f.active || (f.eliminated && c.t !== 'ping') || w.over) return 'invalid';
  // Feral (#60): no powers at all; and powers the match locks (the campaign's Nova before it's unlocked).
  if (isPower(c.t) && (f.mods.noPowers || f.mods.lockedPowers & POWER_LOCK[c.t])) return 'locked';

  switch (c.t) {
    case 'move': {
      // Drawn walls (#534): a box drag that catches holders leaves them on the wall.
      const slots = w.walls?.length ? wallsSim().keepHolders(w, resolve(w, c.p, c.units)) : resolve(w, c.p, c.units);
      if (slots.length === 0) return 'units';
      let x = c.x, y = c.y, nestR = 0;
      const nest = w.nests[c.nest];
      if (nest) {
        x = nest.x;
        y = nest.y;
        nestR = nest.r;
      }
      x = clamp(x, 4, w.width - 4);
      y = clamp(y, 4, w.height - 4);
      const zone = nest ? null : zoneAt(w, x, y);
      if (zone) ({ x, y, r: nestR } = zone);
      if (!nest) [x, y] = w.terrain.freePoint(x, y);
      // onto a small zone, a big group packs closer rather than stand outside it (#456)
      const ar = Math.max(nestR * 0.8, groupArrive(slots.length, w) * (zone ? 0.7 : 1));
      const plain = () => {
        for (const s of slots) {
          // A repeated order (bots re-send theirs) leaves a settled pack settled (#481).
          if (w.ox[s] !== x || w.oy[s] !== y) w.settled[s] = 0;
          w.ox[s] = x;
          w.oy[s] = y;
          w.arrive[s] = ar;
          w.march[s] = w.thenAr[s] = 0;
        }
      };
      // A mixed group takes a formation (#505) unless the order is loose; onto a nest, it marches in
      // formation to a staging point, then settles on the nest.
      const formed = !c.loose && formationMove(w, slots, x, y, nest ?? zone, ar);
      if (!formed) {
        plain();
        // part of a timed flank: arrive with the dots already marching there
        if (!c.loose) paceMove(w, c.p, slots, x, y, ar);
      }
      routeMove(w, c.p, slots, x, y, ar, !!nest);
      // A formation can't go through a gate: if any dot takes one, it's a plain order after all (#505).
      if (formed && slots.some((s) => w.via[s] !== 0)) {
        plain();
        routeMove(w, c.p, slots, x, y, ar, !!nest);
      }
      return null;
    }

    case 'rally': {
      for (const id of c.nests) {
        const n = w.nests[id];
        if (!n || n.owner !== c.p) continue;
        // Onto the nest itself (#532): exactly home, so its dots gather round it as they did before any rally.
        // Orders arrive rounded (normalizeCommand), so a point within a pixel of the centre counts.
        if ((c.x - n.x) ** 2 + (c.y - n.y) ** 2 <= 1) {
          n.rallyX = n.x;
          n.rallyY = n.y;
          continue;
        }
        const to = zoneAt(w, c.x, c.y) ?? c;
        [n.rallyX, n.rallyY] = w.terrain.freePoint(clamp(to.x, 4, w.width - 4), clamp(to.y, 4, w.height - 4));
      }
      return null;
    }

    case 'upgrade': {
      const n = w.nests[c.nest];
      // Feeding repairs a damaged nest's control first, then levels it up.
      if (!n || n.owner !== c.p) return 'target';
      const need = feedNeed(n);
      if (need <= 0) return 'needless';
      queryRadius(w, n.x, n.y, UPGRADE_PICK_RADIUS, scratch);
      const cand: number[] = [];
      for (const s of scratch) {
        if (w.owner[s] === c.p && inArmy(w, s) && !w.wallHold[s]) cand.push(s);
      }
      if (cand.length < need) {
        pushFx(w, 'upgradeFail', n.x, n.y, c.p, need - cand.length, n.id);
        return 'upgrade';
      }
      const d2 = (s: number) => (w.x[s] - n.x) ** 2 + (w.y[s] - n.y) ** 2;
      cand.sort((a, b) => d2(a) - d2(b) || a - b);
      for (let k = 0; k < need; k++) {
        const s = cand[k];
        w.state[s] = UNIT_FEEDING;
        w.via[s] = 0;
        w.feedNest[s] = n.id;
        n.feedIncoming++;
      }
      return null;
    }

    case 'surge': {
      const group = afford(w, c.p, 'surge', resolve(w, c.p, c.units));
      const slots = pay(w, c.p, slotsCost(w, c.p, 'surge', group), group, 1);
      if (!slots) return 'cost';
      const until = w.tick + Math.round(POWER.surgeTicks * f.mods.surgeTicks);
      for (const s of slots) w.surge[s] = until;
      const [cx, cy] = centroid(w, slots);
      pushFx(w, 'surge', cx, cy, c.p, groupArrive(slots.length, w) + 20);
      return null;
    }

    case 'boon':
      takeBoon(w, c.p, c.k);
      return null;
    case 'summon': {
      const ev = w.events;
      if (!w.endless || !ev?.spec.params.swarm) return 'invalid';
      const at = w.tick + Math.max(1, Math.round(c.secs * TICK_HZ));
      if (ev.nextSwarm < 0 || ev.nextSwarm > at) ev.nextSwarm = at;
      return null;
    }
    case 'nova': {
      const slots = pay(w, c.p, POWER.novaCost, resolve(w, c.p, c.units), 4);
      if (!slots) return 'cost';
      const [cx, cy] = centroid(w, slots);
      const R = novaRadius(slots.length, f.mods.novaRadius) * sizeOf(w, 'nova');

      // Sacrifice the units closest to the center.
      sacrifice(w, c.p, slots, Math.max(2, Math.floor(slots.length * POWER.novaSacrifice)), cx, cy);

      queryRadius(w, cx, cy, R, scratch);
      for (const j of scratch) {
        if (!w.hostile(w.owner[j], c.p)) continue;
        const dx = w.x[j] - cx, dy = w.y[j] - cy;
        const d = Math.sqrt(dx * dx + dy * dy) || 1;
        const fall = 1 - 0.5 * (d / R);
        // Implode: weaker, and it pulls them in instead of throwing them out.
        const implode = f.mods.implode;
        w.dmg[j] += POWER.novaDamage * f.mods.novaDamage * fall * (UNIT_STATS[w.kind[j]].hp > 20 ? 1.6 : 1) * (implode ? VARIANTS.implode.damage : 1);
        w.lastHit[j] = c.p;
        const knock = POWER.novaKnock * fall * (implode ? -1 : 1);
        w.vx[j] += (dx / d) * knock;
        w.vy[j] += (dy / d) * knock;
      }
      // Drawn walls (#534): the blast hits segments too.
      if (w.walls?.length) wallsSim().blast(w, c.p, cx, cy, R, POWER.novaDamage * f.mods.novaDamage * (f.mods.implode ? VARIANTS.implode.damage : 1), 0.5);
      pushFx(w, 'nova', cx, cy, c.p, R);
      return null;
    }

    case 'fortify': {
      if (!hasPower(w, c.p, 'fortify')) return 'power';
      const group = afford(w, c.p, 'fortify', resolve(w, c.p, c.units));
      const slots = pay(w, c.p, slotsCost(w, c.p, 'fortify', group), group, 1);
      if (!slots) return 'cost';
      const until = w.tick + Math.round(POWER.fortifyTicks * powerBoost(w, c.p, 'fortify'));
      for (const s of slots) w.fortify[s] = until;
      const [cx, cy] = centroid(w, slots);
      pushFx(w, 'fortify', cx, cy, c.p, groupArrive(slots.length, w) + 14);
      return null;
    }

    case 'barrage': {
      if (!hasPower(w, c.p, 'barrage')) return 'power';
      const x = clamp(c.x, 0, w.width), y = clamp(c.y, 0, w.height);
      const from = barrageLaunch(w, c.p, x, y);
      if (!from) return 'target';
      if (!pay(w, c.p, POWER.barrageCost, null, 1, from.x, from.y)) return 'cost';
      const r = POWER.barrageRadius * powerBoost(w, c.p, 'barrage') * sizeOf(w, 'barrage');
      const impact = w.tick + barrageFlight(x - from.x, y - from.y);
      if (f.mods.cluster) {
        // Cluster: three smaller shells, each on a different knot of enemies near the aim point, one after another.
        const C = VARIANTS.cluster;
        clusterAims(w, c.p, x, y, C.reach, r * C.r).forEach(([bx, by], k) => {
          w.barrages.push({ x: bx, y: by, owner: c.p, impact: impact + k * C.stagger, r: r * C.r, x0: from.x, y0: from.y, t0: w.tick, budget: C.budget });
        });
      } else w.barrages.push({ x, y, owner: c.p, impact, r, x0: from.x, y0: from.y, t0: w.tick });
      pushFx(w, 'barrage', x, y, c.p, f.mods.cluster ? VARIANTS.cluster.reach : r);
      return null;
    }

    case 'blink': {
      if (!hasPower(w, c.p, 'blink')) return 'power';
      const group = resolve(w, c.p, c.units);
      const slots = pay(w, c.p, slotsCost(w, c.p, 'blink', group), group, 1);
      if (!slots) return 'cost';
      const [cx, cy] = centroid(w, slots);
      let dx = c.x - cx, dy = c.y - cy;
      const d = Math.sqrt(dx * dx + dy * dy);
      const range = POWER.blinkRange * powerBoost(w, c.p, 'blink') * f.mods.blinkRange * sizeOf(w, 'blink');
      if (d > range) {
        dx *= range / d;
        dy *= range / d;
      }
      const ar = groupArrive(slots.length, w);
      if (f.mods.echo) echo(w, c.p, slots, cx, cy);
      // Blink jumps walls, but nobody lands inside one.
      const tr = w.terrain;
      const knots = blinkKnots(w, slots);
      for (const s of slots) {
        let nx = clamp(w.x[s] + dx, 2, w.width - 2), ny = clamp(w.y[s] + dy, 2, w.height - 2);
        if (tr.hasWalls && tr.collide(nx, ny, UNIT_STATS[w.kind[s]].size * 0.5)) {
          nx = tr.ox;
          ny = tr.oy;
        }
        // Drawn walls (#534): Blink doesn't cross an enemy's wall.
        if (w.walls?.length) {
          wallsSim().blinkStop(w, s, w.x[s], w.y[s], nx, ny, blinkOut);
          [nx, ny] = blinkOut;
        }
        w.x[s] = w.px[s] = nx;
        w.y[s] = w.py[s] = ny;
        [w.ox[s], w.oy[s]] = tr.freePoint(cx + dx, cy + dy);
        w.arrive[s] = ar;
        w.via[s] = 0;
      }
      for (const k of knots) {
        const [x, y] = centroid(w, k.slots);
        pushFx(w, 'blink', x, y, c.p, groupArrive(k.slots.length, w) + 10, -1, -1, k.x, k.y);
      }
      return null;
    }

    case 'lockdown': {
      if (!hasPower(w, c.p, 'lockdown')) return 'power';
      const n = w.nests[c.nest];
      if (!n || n.owner < 0 || n.owner === NEUTRAL || !w.hostile(n.owner, c.p) || siphonWait(w, c.p) > 0) return 'target';
      if (!pay(w, c.p, POWER.lockdownCost, null, 1, n.x, n.y)) return 'cost';
      n.lockedUntil = w.tick + Math.round(POWER.lockdownTicks * powerBoost(w, c.p, 'lockdown') * f.mods.lockdownTicks);
      n.lockedBy = c.p;
      pushFx(w, 'lockdown', n.x, n.y, c.p, n.r, n.id, n.owner);
      return null;
    }
    case 'attune': {
      const n = w.nests[c.nest];
      const why = attuneBlock(w, c.p, n, c.type);
      if (why) return why;
      if (!pay(w, c.p, ATTUNE.cost, null, 1, n.x, n.y)) return 'cost';
      attuneNest(w, n, c.type, c.p);
      return null;
    }
    case 'wall':
    case 'guard': {
      if (!w.rules.walls) return 'locked';
      const slots = resolve(w, c.p, c.units);
      return c.t === 'wall' ? wallsSim().wallOrder(w, c.p, slots, c.pts) : wallsSim().guardOrder(w, c.p, slots, c.x, c.y);
    }
    case 'convert':
      return w.rules.convert ? convertSim().order(w, c.p, c.nest, resolve(w, c.p, c.units)) : 'locked';
    case 'resign':
      resign(w, c.p);
      return null;
    case 'concede':
      return paceOf(w)?.answerConcede(w, c.p, c.team, c.ok) ? null : 'needless';
    case 'start':
      return pickStart(w, c.p, c.type);
    case 'ping':
      return addPing(w, c.p, c.k, c.x, c.y, c.nest, c.unit) ? null : 'needless';
    case 'ack':
      return ackPing(w, c.p, c.id, c.ok) ? null : 'target';
    case 'warp': {
      const plan = warpPlan(w, c.p, c.x, c.y, c.tx, c.ty);
      if (typeof plan === 'string') return plan;
      if (!pay(w, c.p, WARP.cost, null, 1, plan[0].x, plan[0].y)) return 'cost';
      const g = openGate(w, c.p, plan[0], plan[1]);
      // the dots selected when it was cast go in (#452)
      sendInto(w, g, resolve(w, c.p, c.units));
      return null;
    }
  }
  return null;
}

/**
 * Resignation (#291): knock p out now rather than at the next victory check,
 * so a skirmish ends on the same frame. checkVictory ends the match once no
 * human is left standing.
 */
function resign(w: World, p: number): void {
  for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === p) removeUnit(w, i);
  for (const n of w.nests) {
    if (n.owner !== p) continue;
    n.owner = -1;
    n.control = 0;
    n.feedProgress = 0;
    loseHold(w, n, p);
    pushFx(w, 'neutralize', n.x, n.y, p, n.r, n.id, p);
  }
  const f = w.factions[p];
  f.resigned = true;
  f.eliminated = true;
  f.eliminatedTick = w.tick;
  f.energy = 0;
  pushFx(w, 'eliminated', 0, 0, p);
}
