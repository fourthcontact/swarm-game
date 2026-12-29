// A bot's powers (#344): dodging an enemy Barrage, powers that back an attack,
// and powers at the biggest fight.
import { NEUTRAL, POWER } from '../../constants';
import { barrageLaunch, hasPower, novaHits, surgePick } from '../../commands';
import { sizeOf } from '../../rules';
import { groupPrice, isOwn, slotsCost, type GroupPower } from '../../powerPrice';
import { shieldedHeart } from '../../modes/heart';
import { queryRadius } from '../../spatial';
import { inArmy, type Nest, type World } from '../../world';
import { BLINK_BOT, DODGE_REACT, NOVA_RESERVE } from './config';
import { scratch } from './context';
import type { Bot } from './index';

/** Move dots out from under an enemy Barrage, a moment after it's announced. */
export function dodge(bot: Bot, w: World): void {
  const me = bot.faction;
  for (const b of w.barrages) {
    if (!w.hostile(b.owner, me) || w.tick < b.t0 + DODGE_REACT) continue;
    const key = b.impact * 65536 + Math.round(b.x) * 256 + Math.round(b.y);
    if (bot.seen.has(key)) continue;
    bot.seen.add(key);
    if (bot.d.dodge <= 0 || bot.rng.next() >= bot.d.dodge) continue;
    // Each quarter of the circle scatters its own way, so dots don't cross the blast.
    queryRadius(w, b.x, b.y, b.r + 8, scratch);
    const groups: number[][] = [[], [], [], []];
    for (const s of scratch) {
      if (w.owner[s] !== me || !inArmy(w, s)) continue;
      groups[(w.x[s] >= b.x ? 1 : 0) + (w.y[s] >= b.y ? 2 : 0)].push(s);
    }
    for (const g of groups) {
      if (!g.length) continue;
      let dx = 0, dy = 0;
      for (const s of g) {
        dx += w.x[s] - b.x;
        dy += w.y[s] - b.y;
      }
      const len = Math.sqrt(dx * dx + dy * dy);
      if (len < 1e-6) dx = 1, dy = 0;
      else dx /= len, dy /= len;
      const out = b.r + 35;
      bot.issue(w, { t: 'move', p: me, units: g.map((s) => w.uid[s]), x: b.x + dx * out, y: b.y + dy * out, nest: -1 });
    }
  }
}

/**
 * Can we spend `cost` energy and still keep the Nova reserve? Once a bot's
 * army is big enough for a Nova to matter, other powers leave some energy
 * banked so it can reach a Nova when a big brawl starts.
 */
export function spendable(b: Bot, w: World, cost: number): boolean {
  const reserve = w.unitCount[b.faction] >= NOVA_RESERVE.minArmy ? NOVA_RESERVE.energy : 0;
  return w.factions[b.faction].energy >= cost + reserve;
}

/**
 * The dots of `group` to cast `power` on (#469): while its own kind is priced
 * lower, those of its own kind if there are at least `min`; else the group.
 */
export function castGroup(w: World, power: GroupPower, group: number[], min: number): number[] {
  if (groupPrice(power, 0, 1) >= groupPrice(power, 1, 0)) return group;
  const own = group.filter((s) => isOwn(power, w.kind[s]));
  return own.length >= min ? own : group;
}

/** Powers that help an attack just launched: Lockdown the target, Blink to close distance. */
export function supportAttack(b: Bot, w: World, group: number[], target: Nest): void {
  const me = b.faction;
  const fa = w.factions[me];
  const enemyNest = target.owner >= 0 && target.owner !== NEUTRAL;
  if (enemyNest && spendable(b, w, POWER.lockdownCost + 10) && hasPower(w, me, 'lockdown')) {
    b.issue(w, { t: 'lockdown', p: me, nest: target.id });
    return;
  }
  if (group.length < 8 || !hasPower(w, me, 'blink')) return;
  const jump = blinkGroup(w, group, target);
  if (jump.length >= 8 && spendable(b, w, slotsCost(w, me, 'blink', jump) + 15)) {
    let cx = 0, cy = 0;
    for (const s of jump) {
      cx += w.x[s];
      cy += w.y[s];
    }
    cx /= jump.length;
    cy /= jump.length;
    // Only worth it for long walks (walls make walks longer, and Blink jumps
    // them); land short of the nest, not on its turret.
    const d = Math.sqrt((target.x - cx) ** 2 + (target.y - cy) ** 2);
    const far = POWER.blinkRange * sizeOf(w, 'blink');
    if (w.terrain.pathDist(cx, cy, target.x, target.y, w.tick) > far + 120 && d > 110) {
      const k = Math.min(far, d - 50) / d;
      b.issue(w, { t: 'blink', p: me, units: jump.map((s) => w.uid[s]), x: cx + (target.x - cx) * k, y: cy + (target.y - cy) * k });
    }
  }
}

/**
 * The dots of an attack that Blink together: the biggest knot of them, leaving
 * out those already at the target. An attack is drawn from all over the map,
 * and jumping all of it threw far-off dots away from the nest they stood on.
 */
export function blinkGroup(w: World, group: readonly number[], target: Nest): number[] {
  const far = group.filter((s) => (w.x[s] - target.x) ** 2 + (w.y[s] - target.y) ** 2 > BLINK_BOT.close ** 2);
  const r2 = BLINK_BOT.knot ** 2;
  let best = -1, most = 0;
  for (const s of far) {
    let n = 0;
    for (const o of far) if ((w.x[s] - w.x[o]) ** 2 + (w.y[s] - w.y[o]) ** 2 <= r2) n++;
    // ties go to the lower slot
    if (n > most || (n === most && s < best)) (most = n), (best = s);
  }
  return far.filter((s) => (w.x[s] - w.x[best]) ** 2 + (w.y[s] - w.y[best]) ** 2 <= r2);
}

/** 4) Powers at the biggest fight. */
export function usePowers(b: Bot, w: World): void {
  const me = b.faction;
  const fa = w.factions[me];
  // Sample engaged units as fight centers.
  let bestC = -1, bestH = 0;
  let seen = 0;
  for (let i = 0; i < w.n && seen < 24; i++) {
    if (!w.alive[i] || w.owner[i] !== me || !w.engaged[i]) continue;
    if (b.rng.next() > 0.3) continue;
    seen++;
    queryRadius(w, w.x[i], w.y[i], 90, scratch);
    let h = 0;
    for (const s of scratch) if (w.hostile(w.owner[s], me)) h++;
    if (h > bestH) {
      bestH = h;
      bestC = i;
    }
  }
  if (bestC < 0) return;
  queryRadius(w, w.x[bestC], w.y[bestC], 75, scratch);
  const own = scratch.filter((s) => w.owner[s] === me && inArmy(w, s));
  const uids = own.map((s) => w.uid[s]);
  // Where are the two sides in this fight?
  let ox = 0, oy = 0;
  for (const s of own) {
    ox += w.x[s];
    oy += w.y[s];
  }
  queryRadius(w, w.x[bestC], w.y[bestC], 90, scratch);
  // A shielded heart takes no damage (#252): it's no target for a Barrage.
  const shielded = shieldedHeart(w);
  let ex = 0, ey = 0, ne = 0;
  for (const s of scratch) {
    if (!w.hostile(w.owner[s], me) || s === shielded) continue;
    ex += w.x[s];
    ey += w.y[s];
    ne++;
  }
  const brawl = own.length >= 12 && bestH >= 16;
  /**
   * Surge the dots here that `afford` pays for, nearest the fight first (#469:
   * a big group costs more), if that's at least `min` of them.
   */
  const surge = (afford: (cost: number) => boolean, min: number) => {
    const g = surgePick(w, me, afford, own, w.x[bestC], w.y[bestC]);
    if (g.length >= min) b.issue(w, { t: 'surge', p: me, units: g === own ? uids : g.map((s) => w.uid[s]) });
  };
  const has = (cost: number) => fa.energy >= cost;
  // a smaller Nova (#456) has to reach them from the middle of these dots
  const reaches = sizeOf(w, 'nova') === 1 || novaHits(w, me, ox / own.length, oy / own.length, own.length) >= 12;
  // Fortify the Shields here when they're the cheap way to dig in (#469), else everyone.
  const dig = castGroup(w, 'fortify', own, 4);
  const digCost = slotsCost(w, me, 'fortify', dig);
  const fortify = () => b.issue(w, { t: 'fortify', p: me, units: dig === own ? uids : dig.map((s) => w.uid[s]) });
  // Near full energy: income is being wasted, so spend on whatever fight this is.
  if (fa.energy >= b.d.dumpAt && own.length >= 6 && bestH >= 6) {
    if (fa.energy >= POWER.novaCost && bestH >= 12 && reaches) b.issue(w, { t: 'nova', p: me, units: uids });
    else surge(has, 1);
    return;
  }

  // Nova is the answer to a big brawl right on top of us.
  if (brawl && fa.energy >= POWER.novaCost && reaches) {
    b.issue(w, { t: 'nova', p: me, units: uids });
    return;
  }
  // Barrage is artillery: for enemies massed apart from our own troops
  // (standing off or dug in), or, when energy allows, smaller fights.
  if (ne >= 12 && fa.energy >= POWER.barrageCost && hasPower(w, me, 'barrage') && barrageLaunch(w, me, ex / ne, ey / ne)) {
    const apart = own.length === 0 || (ex / ne - ox / own.length) ** 2 + (ey / ne - oy / own.length) ** 2 > 45 * 45;
    // In small skirmishes keep a cushion so energy can still build to a Nova.
    if (apart ? spendable(b, w, POWER.barrageCost) : !brawl && spendable(b, w, POWER.barrageCost + 20)) {
      b.issue(w, { t: 'barrage', p: me, x: ex / ne, y: ey / ne });
      return;
    }
  }
  // In a brawl, save energy toward Nova rather than spending it piecemeal;
  // only dig in if badly outnumbered. Rushers can't help themselves.
  if (brawl && !b.p.eagerSurge) {
    if (bestH > own.length * 1.5 && spendable(b, w, digCost) && hasPower(w, me, 'fortify')) fortify();
    return;
  }
  if (spendable(b, w, digCost) && bestH >= 10 && own.length >= 8 && hasPower(w, me, 'fortify') && (b.cfg.personality === 'turtler' || bestH > own.length)) {
    // Dig in when outnumbered (Turtlers always like to).
    fortify();
  } else if (b.p.eagerSurge && bestH >= 6 && own.length >= 6) {
    // Rushers spend energy on Surge the moment a fight starts.
    surge(has, 1);
  } else if (bestH >= b.d.surgeAt && own.length >= b.d.surgeAt) {
    surge((cost) => spendable(b, w, cost + b.d.surgeSave), b.d.surgeAt);
  }
}
