import { rangeOf, sizeOf } from './rules';
import {
  BALANCE,
  BASTION,
  CAPITAL,
  bastionTurret,
  DT,
  ENERGY,
  FACTION_UNIT_CAP,
  LEVEL,
  LEVEL_SPAWN_MULT,
  NEST_KIND,
  NEST_SPAWN_MULT,
  Kind,
  TRAITS,
  NEUTRAL,
  NUM_FACTIONS,
  NestType,
  SPEAR_SIEGE,
  SUPPLY,
  UNIT_STATS,
} from './constants';
import { arsonOf, updateDoctrine } from './doctrine';
import { TAU, dcos, dpow, dsin } from './mathx';
import { queryRadius } from './spatial';
import { inArmy, pushFx, spawnUnit, type Nest, type World } from './world';
import { convertSim, escalationOf, fightOf, paceOf, wallsSim } from './playtest';

const scratch: number[] = [];
const counts = new Float64Array(NUM_FACTIONS);
/** factions with Raiders on the nest this tick (Arsonist) */
const raiders = new Uint8Array(NUM_FACTIONS);

/** Control gained a tick by `count` dots on a nest of `level`; map gate ends use it too (#408). */
export function captureRate(count: number, level: number): number {
  return (DT * (0.12 + 0.025 * Math.min(count, 24))) / (0.8 + 0.2 * level);
}

const nestCount = new Int32Array(NUM_FACTIONS);
/** supply cap per faction, refreshed each tick in updateNests */
const capOf = new Float64Array(NUM_FACTIONS);
const levelCount = new Int32Array(NUM_FACTIONS);

/** Max army for a faction right now (see SUPPLY). */
export function supplyCap(w: World, f: number): number {
  let nests = 0, levels = 0;
  for (const n of w.nests) {
    if (n.owner !== f) continue;
    nests++;
    levels += n.level - 1;
  }
  const cap = capFor(nests, levels, escalationOf(w)) + nests * (w.factions[f]?.mods.supplyPerNest ?? 0);
  const hard = w.factions[f]?.unitCap ?? 0;
  return hard > 0 ? Math.min(cap, hard) : cap;
}

/** How far a Bastion's turret and armor aura reach (its owner's mods stretch it). */
export function bastionRange(w: World, n: Nest): number {
  return (BASTION.range + BASTION.rangePerLevel * (n.level - 1)) * w.factions[n.owner].mods.bastionRange * sizeOf(w, 'turret');
}

function capFor(nests: number, levels: number, L: number): number {
  const full = Math.min(nests, SUPPLY.fullNests);
  const counted = full + (nests - full) * SUPPLY.tail;
  return Math.floor(SUPPLY.base + (SUPPLY.perNest * counted + SUPPLY.perLevel * levels) * (1 + SUPPLY.escalation * L));
}

export function updateNests(w: World): void {
  if (w.converts) convertSim().update(w);
  updateDoctrine(w);
  w.armor.fill(1, 0, w.n);
  nestCount.fill(0);
  levelCount.fill(0);
  for (const n of w.nests) {
    if (n.owner < 0) continue;
    nestCount[n.owner]++;
    levelCount[n.owner] += n.level - 1;
  }
  const L = escalationOf(w);
  for (let f = 0; f < NUM_FACTIONS; f++) {
    capOf[f] = capFor(nestCount[f], levelCount[f], L) + nestCount[f] * (w.factions[f]?.mods.supplyPerNest ?? 0);
    const hard = w.factions[f]?.unitCap ?? 0;
    if (hard > 0) capOf[f] = Math.min(capOf[f], hard);
  }
  if (w.keys.length && w.tick === w.keySealUntil) regarrisonKeys(w);
  for (const n of w.nests) {
    updateControl(w, n);
    applyArmor(w, n);
    if (n.owner >= 0) {
      if (n.type === NestType.Bastion && n.control >= BASTION.minControl) {
        const t = bastionTurret(n.owner, n.level);
        turretFire(w, n, bastionRange(w, n), t.targets, t.dps);
      }
      if (n.capital && n.owner !== NEUTRAL && n.control >= 1) turretFire(w, n, CAPITAL.range * sizeOf(w, 'turret'), CAPITAL.targets, CAPITAL.dps);
      else if (n.level >= 2 && n.type !== NestType.Bastion && n.owner !== NEUTRAL && n.control >= 1) {
        turretFire(w, n, LEVEL.turret.range * sizeOf(w, 'turret'), LEVEL.turret.targets, LEVEL.turret.dps);
      }
    }
    spawn(w, n);
  }
}

/**
 * As the seal opens (#87), each key nest still neutral gets its guards back up
 * to full, so killing them while it was sealed buys a rusher nothing.
 */
function regarrisonKeys(w: World): void {
  for (const k of w.keys) {
    const n = w.nests[k];
    if (n.owner !== NEUTRAL) continue;
    // Once a battle, so a plain scan: the grid misses guards spawned this tick.
    const r2 = (n.r + 30) * (n.r + 30);
    let guards = 0;
    for (let i = 0; i < w.n; i++) {
      if (!w.alive[i] || w.owner[i] !== NEUTRAL || w.wild[i] !== 0) continue;
      const dx = w.x[i] - n.x, dy = w.y[i] - n.y;
      if (dx * dx + dy * dy <= r2) guards++;
    }
    const kind = NEST_KIND[n.type] < 0 ? Kind.Dot : NEST_KIND[n.type];
    // (multiplied in last: grouped otherwise it rounds differently, and every match changes)
    const near = sizeOf(w, 'home');
    for (let g = guards; g < n.garrison; g++) {
      const a = (g / n.garrison) * TAU;
      const x = n.x + dcos(a) * n.r * 0.7 * near, y = n.y + dsin(a) * n.r * 0.7 * near;
      spawnUnit(w, NEUTRAL, kind, x, y, x, y, 6);
    }
  }
}

/** Defender's advantage: own units near a held nest take less damage. */
function applyArmor(w: World, n: Nest): void {
  // Neutral garrisons don't get it, so the early expansion pace stays the same.
  if (n.owner < 0 || n.owner === NEUTRAL || n.control < 1) return;
  const bastion = n.type === NestType.Bastion;
  const r = bastion ? bastionRange(w, n) : n.r + BALANCE.homeRadius;
  // Home turf fades fully during escalation; capitals keep half their armor.
  const L = escalationOf(w);
  const home = 1 - (1 - BALANCE.homeArmor) * (1 - L);
  const cap = 1 - (1 - CAPITAL.armor) * (1 - 0.5 * L);
  const k = Math.min(bastion ? BASTION.aura : home, n.capital ? cap : 1);
  const team = w.teamOf[n.owner];
  queryRadius(w, n.x, n.y, r, scratch);
  for (const s of scratch) {
    if (w.teamOf[w.owner[s]] === team && w.armor[s] > k) w.armor[s] = k;
  }
}

function updateControl(w: World, n: Nest): void {
  counts.fill(0);
  queryRadius(w, n.x, n.y, n.r, scratch);
  raiders.fill(0);
  for (const s of scratch) {
    if (!inArmy(w, s)) continue;
    // Swifts are raiders: they capture and drain nests several times faster.
    const o = w.owner[s];
    if (w.kind[s] === Kind.Swift) {
      counts[o] += TRAITS.raidCapture * w.factions[o].mods.kind[Kind.Swift].capture;
      raiders[o] = 1;
    } else counts[o] += 1;
  }

  // Which teams are standing on the nest, and which faction leads each?
  let teamA = -1, leadA = -1, totalA = 0;
  let multiTeam = false;
  for (let f = 0; f < NUM_FACTIONS; f++) {
    if (counts[f] === 0) continue;
    const t = w.teamOf[f];
    if (teamA === -1) {
      teamA = t;
      leadA = f;
      totalA = counts[f];
    } else if (t === teamA) {
      totalA += counts[f];
      if (counts[f] > counts[leadA]) leadA = f;
    } else {
      multiTeam = true;
    }
  }

  const ownerTeam = n.owner >= 0 ? w.teamOf[n.owner] : -1;
  n.contested = multiTeam || (teamA !== -1 && teamA !== ownerTeam);

  if (multiTeam) return; // fighting on the nest freezes control
  // A key nest (#87) can't be taken while it's sealed.
  if (w.keySealUntil > w.tick && w.keys.includes(n.id)) return;

  if (teamA === -1) {
    // Nobody here: owned nests recover, unowned ones decay.
    if (n.owner < 0) n.control = Math.max(0, n.control - DT * 0.08);
    else if (n.lockedUntil <= w.tick && !sieged(w, n)) n.control = Math.min(1, n.control + DT * 0.08 * (n.level >= 2 ? LEVEL.recovery : 1));
    return;
  }

  // Neutral garrison units only defend; they never capture. In a siege (#67)
  // the Bloom's waves do tear down a player's nests, though never take them.
  if (leadA === NEUTRAL && n.owner !== NEUTRAL && (!w.siege || n.owner < 0)) return;

  const rate = captureRate(totalA, n.level) * (paceOf(w)?.capture(w) ?? 1) * w.factions[leadA].mods.captureRate;
  // The slower pace: standing on a nest never repairs it, or clears a rival's part claim, slower than leaving it alone does.
  const tend = paceOf(w) ? Math.max(rate, DT * 0.08) : rate;
  if (n.owner >= 0 && teamA === ownerTeam) {
    if (n.lockedUntil <= w.tick && !sieged(w, n)) n.control = Math.min(1, n.control + tend * (n.level >= 2 ? LEVEL.recovery : 1));
    return;
  }

  if (n.owner >= 0) {
    // Enemy-held: drain control until it flips to unowned. Arsonist Raiders burn it down faster.
    drainNest(w, n, raiders[leadA] ? rate * arsonOf(w, leadA, w.factions[leadA].mods.kind[Kind.Swift].arson) : rate, leadA);
    return;
  }

  // Unowned: someone else's partial control must drain first.
  if (n.controller >= 0 && w.teamOf[n.controller] !== teamA && n.control > 0) {
    n.control -= tend;
    if (n.control <= 0) {
      n.control = 0;
      n.controller = leadA;
    }
    return;
  }
  n.controller = leadA;
  n.control += rate;
  if (n.control >= 1) {
    // Scorched earth: a fresh capture starts part-held and must recover before it spawns.
    n.control = w.factions[leadA].mods.captureControl;
    if (n.heldBy !== undefined) changeHands(w, n, leadA);
    n.owner = leadA;
    n.spawnAcc = 0;
    n.rallyX = n.x;
    n.rallyY = n.y;
    const f = w.factions[leadA];
    f.stats.captured++;
    f.energy = Math.min(ENERGY.max, f.energy + ENERGY.capture);
    pushFx(w, 'capture', n.x, n.y, leadA, n.r, n.id);
  }
}

/**
 * Take `amount` of control from a player's nest on behalf of faction `by`;
 * at 0 the nest is knocked to unowned, with `by` as its controller. Standing
 * drain and Spear siege (#468) both come here.
 */
export function drainNest(w: World, n: Nest, amount: number, by: number): void {
  n.control -= amount;
  if (n.control > 0) return;
  const prev = n.owner;
  n.owner = -1;
  n.control = 0;
  n.controller = by;
  n.feedProgress = 0;
  loseHold(w, n, prev);
  pushFx(w, 'neutralize', n.x, n.y, by, n.r, n.id, prev);
}

/**
 * The enemy-held nest Spear `i` would siege (#468): the nearest whose ring is
 * within its range and in sight, ties by id; -1 if none. Nests of no player
 * and sealed key nests can't be sieged. The renderer draws its shots with it.
 */
export function siegeNest(w: World, i: number): number {
  const range = UNIT_STATS[Kind.Lancer].range * w.factions[w.owner[i]].mods.kind[Kind.Lancer].range * rangeOf(w, Kind.Lancer);
  const team = w.teamOf[w.owner[i]];
  const x = w.x[i], y = w.y[i];
  const sealed = w.keySealUntil > w.tick;
  let best = -1, bd = Infinity;
  for (const n of w.nests) {
    if (n.owner < 0 || n.owner === NEUTRAL || w.teamOf[n.owner] === team) continue;
    const reach = range + n.r;
    const d2 = (n.x - x) ** 2 + (n.y - y) ** 2;
    if (d2 > reach * reach || d2 >= bd) continue;
    if (sealed && w.keys.includes(n.id)) continue;
    if (w.terrain.hasWalls && !w.terrain.los(x, y, n.x, n.y)) continue;
    bd = d2;
    best = n.id;
  }
  return best;
}

/**
 * The enemy-held nest unit `t` stands on, to a shooter of `team` (#468): the
 * first by id whose ring holds it; -1 if none. A Spear's hit on it drains the
 * nest too, so Spears break nests in the assault itself.
 */
export function nestUnder(w: World, t: number, team: number): number {
  const x = w.x[t], y = w.y[t];
  const sealed = w.keySealUntil > w.tick;
  for (const n of w.nests) {
    if (n.owner < 0 || n.owner === NEUTRAL || w.teamOf[n.owner] === team) continue;
    if ((n.x - x) ** 2 + (n.y - y) ** 2 > n.r * n.r) continue;
    if (sealed && w.keys.includes(n.id)) continue;
    return n.id;
  }
  return -1;
}

/** Sieged last tick (#468): combat runs after nests in a step, so last tick's siege holds this tick's recovery. */
function sieged(w: World, n: Nest): boolean {
  return n.siegedAt !== undefined && n.siegedAt >= w.tick - 1;
}

/** Control one siege tick takes from `n` (#468): SPEAR_SIEGE.drain, slower on higher levels, halved on a capital. */
export function siegeDrain(n: Nest): number {
  return (SPEAR_SIEGE.drain * DT) / (0.8 + 0.2 * n.level) * (n.capital ? SPEAR_SIEGE.capital : 1);
}

/**
 * A player's nest was knocked to unowned (#460). Neutral nests (never a
 * player's) are left alone. With LEVEL.handover 'off' this changes nothing.
 */
export function loseHold(w: World, n: Nest, prev: number): void {
  if (prev < 0 || prev === NEUTRAL) return;
  if (LEVEL.handover === 'neutralize') {
    if (n.level > 1) {
      n.level--;
      pushFx(w, 'leveldown', n.x, n.y, prev, n.r, n.id);
    }
  } else if (LEVEL.handover === 'capture') n.heldBy = prev;
}

/** Captured by `by`: another team taking a player's old nest gets it a level lower (#460). */
function changeHands(w: World, n: Nest, by: number): void {
  if (w.teamOf[n.heldBy!] !== w.teamOf[by] && n.level > 1) {
    n.level--;
    pushFx(w, 'leveldown', n.x, n.y, by, n.r, n.id);
  }
  delete n.heldBy;
}

/** Whether `team` taking this nest now would get it a level lower (#460), for bots weighing it. */
export function dropsOnTake(w: World, n: Nest, team: number): boolean {
  if (n.level <= 1 || LEVEL.handover === 'off') return false;
  if (n.owner >= 0 && n.owner !== NEUTRAL) return w.teamOf[n.owner] !== team;
  return LEVEL.handover === 'capture' && n.heldBy !== undefined && w.teamOf[n.heldBy] !== team;
}

function spawn(w: World, n: Nest): void {
  if (n.owner < 0 || n.owner === NEUTRAL || n.control < 1 || n.contested || n.lockedUntil > w.tick) return;
  // A nest type the owner hasn't unlocked (campaign) spawns plain Swarmers.
  const kind = w.factions[n.owner].nestTypes & (1 << n.type) ? NEST_KIND[n.type] : Kind.Dot;
  if (kind < 0) return;
  // Supply blocked: no production until the army shrinks or the cap grows.
  const cap = capOf[n.owner];
  // Convert: dots inside a nest still use supply.
  const army = w.unitCount[n.owner] + (w.converts?.length ? convertSim().held(w, n.owner) : 0);
  if (army >= Math.min(FACTION_UNIT_CAP, cap)) return;
  const f = w.factions[n.owner];
  const L = escalationOf(w);
  // Upkeep: the closer to the cap, the slower the nests (big armies cost more
  // to feed). Fades with escalation like the other comeback rules.
  const fill = army / cap;
  const upkeep = 1 - SUPPLY.upkeep * (1 - L) * fill * fill;
  // Diminishing returns on width: k nests produce like k^exp nests. Relaxes
  // as the match escalates.
  const k = nestCount[n.owner];
  const exp = BALANCE.nestExponent + (1 - BALANCE.nestExponent) * L;
  const wide = k > 1 ? dpow(k, exp - 1) : 1;
  // Shelter (#534): a nest inside its owner's closed wall spawns faster; 1 with walls off.
  n.spawnAcc += DT * (paceOf(w)?.spawn(w) ?? 1) * LEVEL_SPAWN_MULT[n.level] * NEST_SPAWN_MULT[n.type] * f.prodMult * f.mods.spawnRate * wide * upkeep * (w.shelter ? wallsSim().shelterMult(w, n) : 1);
  const interval = UNIT_STATS[kind].interval;
  if (n.spawnAcc < interval) return;
  n.spawnAcc -= interval;
  if (hatch(w, n, kind) < 0) return;
  f.stats.spawned++;
  if (w.unitCount[n.owner] > f.stats.peak) f.stats.peak = w.unitCount[n.owner];
}

/**
 * A new dot of `kind` pops out of nest `n`, bound for its rally point. Its slot, or -1 with no room left.
 * `from` is another place it comes out of, and the way it faces (Convert's machine).
 */
export function hatch(w: World, n: Nest, kind: number, from?: { x: number; y: number; dx: number; dy: number }): number {
  const a = from ? 0 : w.rng.next() * TAU;
  const dx = from ? from.dx : dcos(a), dy = from ? from.dy : dsin(a);
  const near = sizeOf(w, 'home');
  const sx = from ? from.x : n.x + dx * n.r * 0.7 * near;
  const sy = from ? from.y : n.y + dy * n.r * 0.7 * near;
  const atHome = n.rallyX === n.x && n.rallyY === n.y;
  const s = spawnUnit(w, n.owner, kind, sx, sy, n.rallyX, n.rallyY, atHome ? n.r + 14 : 28 * (w.rules.spacing ?? 1));
  if (s < 0) return s;
  if (from && atHome && w.rules.sizes) {
    // Out of the machine one by one from the same side, they'd stop behind each other in a row (#456):
    // each takes a place of its own in the nest instead.
    const t = w.rng.next() * TAU, far = n.r * near * (0.3 + 0.7 * w.rng.next());
    w.ox[s] = n.x + dcos(t) * far;
    w.oy[s] = n.y + dsin(t) * far;
    w.arrive[s] = 6;
  }
  if (n.level >= w.factions[n.owner].mods.vetLevel) {
    w.vet[s] = 1;
    w.hp[s] *= LEVEL.veteranHp;
  }
  // Give it an outward nudge so it visibly pops out of the nest.
  w.vx[s] = dx * 30;
  w.vy[s] = dy * 30;
  n.lastSpawn = w.tick;
  return s;
}

const bestSlot = new Int32Array(4);
const bestD = new Float64Array(4);

/** Beam turret: hits the k nearest hostile units in range. */
function turretFire(w: World, n: Nest, range: number, k: number, dps: number): void {
  for (let i = 0; i < k; i++) {
    bestSlot[i] = -1;
    bestD[i] = Infinity;
  }
  queryRadius(w, n.x, n.y, range, scratch);
  const walls = w.terrain.hasWalls && w.terrain.wallsNear(n.x - range, n.y - range, n.x + range, n.y + range);
  for (const s of scratch) {
    // (a wall's Shield can't be hurt, #534: a turret that picked it wasted its fire)
    if (!w.hostile(w.owner[s], n.owner) || w.wallHold[s] === 2) continue;
    const d = (w.x[s] - n.x) ** 2 + (w.y[s] - n.y) ** 2;
    if (walls && d < bestD[k - 1] && !w.terrain.los(n.x, n.y, w.x[s], w.y[s])) continue;
    // insertion into the k nearest
    for (let i = 0; i < k; i++) {
      if (d < bestD[i]) {
        for (let j = k - 1; j > i; j--) {
          bestD[j] = bestD[j - 1];
          bestSlot[j] = bestSlot[j - 1];
        }
        bestD[i] = d;
        bestSlot[i] = s;
        break;
      }
    }
  }
  const hit = dps * DT * fightOf(w);
  for (let i = 0; i < k; i++) {
    const s = bestSlot[i];
    if (s < 0) break;
    w.dmg[s] += hit;
    w.lastHit[s] = n.owner;
    w.beams[w.beamCount * 2] = -(n.id + 1);
    w.beams[w.beamCount * 2 + 1] = s;
    w.beamCount++;
  }
}
