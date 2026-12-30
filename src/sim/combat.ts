import { rangeOf, sizeOf } from './rules';
import { AGGRO_EXTRA, ALERT_EVERY, ALERT_RADIUS, DAMAGE_VS, ELBOW, RETALIATE_EXTRA, DT, ENERGY, Kind, MAX_UNITS, NEUTRAL, NUM_FACTIONS, POSITIONING, POWER, RETARGET, SPEAR_SIEGE, STRAINS, TICK_HZ, TRAITS, UNIT_STATS, WALLS } from './constants';
import { fightOf, paceOf, wallsSim } from './playtest';
import { phalanxOf, pierceLineOf } from './doctrine';
import { drainNest, nestUnder, siegeDrain, siegeNest } from './nests';
import { queryRadius } from './spatial';
import { segDist2 } from './terrain';
import { onOutNest } from './outriders';
import { pushFx, removeUnit, UNIT_RETREAT, WILD_HEART, type Nest, type World } from './world';
import { colossusSlain } from './events';
import { gleanDeath } from './echoes';
import { heartSlain, heartWard, shieldedHeart } from './modes/heart';

/**
 * Most in-range enemies one scan weighs before taking the nearest so far.
 * Real matches never reach it (the most seen in 50 bot matches was 106);
 * it only bounds the cost of absurdly dense crowds.
 */
const MAX_SCAN = 160;

/** Elbow room (#511) in this match: Tactical rules (#520), and not switched off in a probe. */
const elbowOn = (w: World): boolean => w.rules.elbow && ELBOW.on;

const TAUNT2 = TRAITS.taunt * TRAITS.taunt;
const pierceScratch: number[] = [];
/** Elbow room (#511): short-range attackers on each unit this tick; copied to `w.crowd` at the end. */
const crowdNow = new Uint8Array(MAX_UNITS);

/**
 * Nearest hostile unit within radius that isn't behind a wall, or -1.
 * Line of sight is only checked on the winner; if a wall blocks it, scan
 * again checking every candidate (rare: only right next to walls).
 * `skip` is a slot never chosen: the shielded heart (#252).
 */
function findTarget(w: World, i: number, radius: number, skip: number): number {
  const best = scanTarget(w, i, radius, false, skip);
  if (best < 0 || !w.terrain.hasWalls || w.terrain.los(w.x[i], w.y[i], w.x[best], w.y[best])) return best;
  return scanTarget(w, i, radius, true, skip);
}

/**
 * Nearest hostile unit within radius, or -1. Tanks draw fire: they count as
 * closer than they are. Scan is capped for dense blobs.
 */
function scanTarget(w: World, i: number, radius: number, walls: boolean, skip: number): number {
  const g = w.grid;
  const { items, start, byFaction, fstart, stale, factions: cellFactions, cols } = g;
  const { teamOf, owner, alive, kind, ghost } = w;
  const xs = w.x, ys = w.y;
  const x = xs[i], y = ys[i];
  const myTeam = teamOf[owner[i]];
  // Cells holding only allies can't hold a target: skip them whole (exact,
  // since every unit skipped would have been passed over below).
  let hostile = 0;
  for (let f = 0; f < NUM_FACTIONS; f++) if (teamOf[f] !== myTeam) hostile |= 1 << f;
  const r2 = radius * radius;
  const x0 = g.cx(x - radius), x1 = g.cx(x + radius);
  const y0 = g.cy(y - radius), y1 = g.cy(y + radius);
  // Positioning (#467): a Shield only draws fire from shooters close to it,
  // and shooters lean toward targets they counter. Tactical rules only (#520).
  const pos = w.rules.positioning;
  const tr = pos ? POSITIONING.tauntRange : 0;
  const tauntR2 = tr > 0 ? tr * tr : Infinity;
  const lean = pos ? POSITIONING.counter : 0;
  const vs = DAMAGE_VS[kind[i]];
  // Elbow room (#511): a short-range shooter passes over a target already
  // full of attackers last tick, unless it is one of them (its current target).
  const crowd = elbowOn(w) && kind[i] !== Kind.Lancer ? w.crowd : null;
  const caps = ELBOW.cap, mine = w.tgt[i];
  let best = -1;
  // A countered target can score past r2 while still in range, so the
  // ceiling goes once the lean is on.
  let bestD = lean > 0 ? Infinity : r2;
  let scanned = 0;
  for (let cy = y0; cy <= y1; cy++) {
    for (let cx = x0; cx <= x1; cx++) {
      const c = cy * cols + cx;
      const enemies = cellFactions[c] & hostile;
      if (!enemies) continue;
      // With one enemy faction here, walk only its list: the same enemies
      // in the same order as walking the whole cell, minus the allies.
      let list = items, k = start[c], e = start[c + 1];
      if (!(enemies & (enemies - 1)) && !stale[c]) {
        const fc = c * NUM_FACTIONS + 31 - Math.clz32(enemies);
        list = byFaction;
        k = fstart[fc];
        e = fstart[fc + 1];
      }
      for (; k < e; k++) {
        const j = list[k];
        // a Shield that is part of a standing wall (#534) can't be struck: the wall is
        if (teamOf[owner[j]] === myTeam || !alive[j] || j === skip || w.wallHold[j] === 2) continue;
        const dx = xs[j] - x, dy = ys[j] - y;
        const raw = dx * dx + dy * dy;
        if (raw > r2) continue;
        if (crowd && caps[kind[j]] > 0 && crowd[j] >= caps[kind[j]] && j !== mine) continue;
        // Echo's ghosts draw fire like Shields.
        let d = kind[j] === Kind.Tank && raw <= tauntR2 ? raw * TAUNT2 * w.factions[owner[j]].mods.kind[Kind.Tank].taunt : ghost[j] ? raw * TAUNT2 : raw;
        if (lean > 0) {
          // Squared, like the distances: a 1.7× counter at full lean looks 1.7× closer.
          const v = 1 + lean * (vs[kind[j]] - 1);
          d /= v * v;
        }
        if (d < bestD && (!walls || w.terrain.los(x, y, xs[j], ys[j]))) {
          bestD = d;
          best = j;
        }
        if (++scanned > MAX_SCAN) return best;
      }
    }
  }
  return best;
}

export function updateCombat(w: World): void {
  const n = w.n;
  const phase = w.tick % RETARGET;
  // The ward gate (#252): a heart that can't be hurt isn't worth a shot, so
  // units pass it by on their way to the wards instead of stalling there.
  const skip = shieldedHeart(w);
  const elbow = elbowOn(w);
  const dt = DT * fightOf(w);
  const siegeOn = w.rules.siege && SPEAR_SIEGE.drain > 0;
  const spearClose = w.rules.positioning && POSITIONING.spearCloseDmg !== 1;
  const guardReach = WALLS.guard.reach * sizeOf(w, 'guard');
  const far = rangeOf(w, Kind.Dot), farSpear = rangeOf(w, Kind.Lancer), close2 = (POSITIONING.spearClose * farSpear) ** 2;
  // The Spear proposals (#456), off by default.
  const trial = paceOf(w)?.trial(), aimTicks = Math.round((paceOf(w)?.aim(w) ?? 0) * TICK_HZ), spearDps = trial ? trial.dps : 1, splashDps = spearDps * (trial ? trial.splash : 1), fade = trial ? trial.fade : 1;
  const turn = paceOf(w)?.turning();
  if (elbow) crowdNow.fill(0, 0, n);
  for (let i = 0; i < n; i++) {
    w.engaged[i] = 0;
    // Retreating Raiders (Skirmish) don't stop to fight; Echo's ghosts never do.
    if (!w.alive[i] || w.state[i] === UNIT_RETREAT || w.ghost[i] || w.wallHold[i] === 2) continue;
    // Outriders (#513) run for their nest without stopping to fight, then fight on it.
    if (w.outNest[i] && !onOutNest(w, i)) continue;
    const st = UNIT_STATS[w.kind[i]];
    const km = w.factions[w.owner[i]].mods.kind[w.kind[i]];
    // Drawn walls (#534): a guard at its post reaches at least WALLS.guard.reach, whatever its kind.
    const own = (w.kind[i] === Kind.Lancer ? farSpear : far) * (st.range * km.range);
    const range = w.wallGuard[i] ? Math.max(own, guardReach) : own;
    const aggro = range + AGGRO_EXTRA;

    // Targets stay valid a little past notice range, so a unit can keep
    // answering an attacker that outranges it.
    const reach = aggro + RETALIATE_EXTRA;
    let t = w.tgt[i];
    let valid = t >= 0 && t !== skip && w.alive[t] === 1 && w.uid[t] === w.tgtUid[i] && w.wallHold[t] !== 2;
    let d2 = 0;
    if (valid) {
      const dx = w.x[t] - w.x[i], dy = w.y[t] - w.y[i];
      d2 = dx * dx + dy * dy;
      if (d2 > reach * reach) valid = false;
    }
    if (!valid || i % RETARGET === phase) {
      let nt = findTarget(w, i, aggro, skip);
      if (nt < 0) {
        // Nothing in sight: turn on whoever shot us, if they're close enough.
        const a = w.attacker[i];
        if (a >= 0 && a !== skip && w.alive[a] && w.uid[a] === w.attackerUid[i]) {
          const ax = w.x[a] - w.x[i], ay = w.y[a] - w.y[i];
          if (ax * ax + ay * ay <= reach * reach && (!w.terrain.hasWalls || w.terrain.los(w.x[i], w.y[i], w.x[a], w.y[a]))) nt = a;
        }
      }
      if (nt !== t) {
        t = nt;
        w.tgt[i] = t;
        w.tgtUid[i] = t >= 0 ? w.uid[t] : 0;
      }
      if (t < 0) {
        w.aim[i] = 0;
        // Drawn walls (#534): nobody to fight and an enemy wall in the way to its order point: break it.
        if (w.wallSegs.length && wallsSim().hitWall(w, i, w.ox[i], w.oy[i], true)) {
          w.engaged[i] = 1;
          continue;
        }
        // Garrisons and the Bloom only defend: they don't siege.
        if (w.kind[i] === Kind.Lancer && siegeOn && w.owner[i] !== NEUTRAL && !w.wild[i]) siege(w, i);
        continue;
      }
      const dx = w.x[t] - w.x[i], dy = w.y[t] - w.y[i];
      d2 = dx * dx + dy * dy;
    }

    // Drawn walls (#534): an enemy wall between a unit and its target takes the fire.
    const hw = w.wallSegs.length ? wallsSim().hitWall(w, i, w.x[t], w.y[t]) : 0;
    if (hw) {
      // 2: only passing, so it lets the target behind the wall go
      if (hw === 1) w.engaged[i] = 1;
      else w.tgt[i] = -1;
      continue;
    }
    if (d2 <= range * range) {
      const k = w.kind[i];
      if (aimTicks && k === Kind.Lancer && w.aim[i] < aimTicks) {
        w.aim[i]++;
        w.engaged[i] = 1;
        continue;
      }
      if (turn && k === Kind.Lancer && !turn(w, i, w.x[t] - w.x[i], w.y[t] - w.y[i])) {
        w.engaged[i] = 1;
        continue;
      }
      // Elbow room (#511): slots go in slot order, so who fires is deterministic.
      // A shooter left out doesn't fire, and isn't engaged: it presses on.
      if (elbow && k !== Kind.Lancer) {
        const cap = ELBOW.cap[w.kind[t]];
        if (cap > 0) {
          if (crowdNow[t] >= cap) continue;
          crowdNow[t]++;
        }
      }
      let mult = (w.surge[i] > w.tick ? POWER.surgeDmg : 1) * DAMAGE_VS[k][w.kind[t]];
      if (k === Kind.Dot) mult *= 1 + Math.min(TRAITS.pack.max * km.pack, w.pack[i] * TRAITS.pack.perAlly * km.pack);
      if (w.called[i] > w.tick) mult *= 1 + km.call;
      // Spear range payoff (#467): weaker up close, so holding Spears back pays.
      if (k === Kind.Lancer && spearClose && d2 < close2) mult *= POSITIONING.spearCloseDmg;
      if (k === Kind.Lancer) mult *= spearDps;
      const dmg = st.dps * km.dps * mult * dt;
      w.dmg[t] += dmg;
      // Spikes, and Thorns while fortified: some of the damage it takes comes back at whoever struck it.
      const tm = w.factions[w.owner[t]].mods;
      const back = tm.kind[w.kind[t]].spikes + (w.fortify[t] > w.tick ? tm.thorns : 0);
      if (back > 0 && !w.ghost[t]) {
        w.dmg[i] += dmg * taken(w, t) * back;
        w.lastHit[i] = w.owner[t];
      }
      w.lastHit[t] = w.owner[i];
      w.attacker[t] = i;
      w.attackerUid[t] = w.uid[i];
      if (w.tick - w.alertTick[t] >= ALERT_EVERY) alert(w, t, i);
      if (k === Kind.Lancer) {
        if (pierceLineOf(w, w.owner[i], km.pierceLine)) pierceLine(w, i, t, st.dps * km.dps * dt);
        else pierce(w, i, t, st.dps * km.dps * splashDps * dt, km.splash, fade);
        // Siege (#468): a hit on a unit standing on an enemy nest drains the nest too.
        if (siegeOn && w.owner[i] !== NEUTRAL && !w.wild[i]) {
          const id = nestUnder(w, t, w.teamOf[w.owner[i]]);
          if (id >= 0) drainSiege(w, w.nests[id], w.owner[i]);
        }
      }
      w.engaged[i] = 1;
      const b = w.beamCount++ * 2;
      w.beams[b] = i;
      w.beams[b + 1] = t;
    } else w.aim[i] = 0;
  }
  if (elbow) w.crowd.set(crowdNow.subarray(0, n));
}

/**
 * Spear siege (#468): with no unit to shoot, a Spear drains the enemy-held
 * nest in its range, contested or not. (Its hits on units standing on one
 * drain that nest too: see updateCombat.) Applied at once, in slot order, so it
 * stays deterministic; the nest falls to unowned, never to the Spear's side.
 */
function siege(w: World, i: number): void {
  const id = siegeNest(w, i);
  if (id < 0) return;
  drainSiege(w, w.nests[id], w.owner[i]);
}

/** One Spear's siege tick on `n` for faction `by`: drain it, and hold its recovery next tick. */
function drainSiege(w: World, n: Nest, by: number): void {
  n.siegedAt = w.tick;
  drainNest(w, n, siegeDrain(n), by);
}

const alertScratch: number[] = [];

/** Victim t calls for help: idle allies nearby turn on attacker a. */
function alert(w: World, t: number, a: number): void {
  w.alertTick[t] = w.tick;
  queryRadius(w, w.x[t], w.y[t], ALERT_RADIUS, alertScratch);
  const team = w.teamOf[w.owner[t]];
  for (const j of alertScratch) {
    if (w.teamOf[w.owner[j]] !== team || w.engaged[j]) continue;
    w.attacker[j] = a;
    w.attackerUid[j] = w.uid[a];
  }
}

/** Lancer shots splash onto a few enemies packed around the target. */
function pierce(w: World, i: number, t: number, base: number, splash: number, fade: number): void {
  queryRadius(w, w.x[t], w.y[t], TRAITS.pierce.radius * splash, pierceScratch);
  let hit = 0;
  const owner = w.owner[i];
  for (const j of pierceScratch) {
    if (j === t || !w.hostile(w.owner[j], owner)) continue;
    w.dmg[j] += base * (hit ? fade : 1) * TRAITS.pierce.damage * DAMAGE_VS[Kind.Lancer][w.kind[j]];
    w.lastHit[j] = owner;
    if (++hit >= TRAITS.pierce.extra) break;
  }
}

/** Piercing (#60): the shot carries on past the target and hits a few more along its line. */
function pierceLine(w: World, i: number, t: number, base: number): void {
  const L = STRAINS.line;
  const dx = w.x[t] - w.x[i], dy = w.y[t] - w.y[i];
  const d = Math.sqrt(dx * dx + dy * dy) || 1;
  const ex = w.x[t] + (dx / d) * L.reach, ey = w.y[t] + (dy / d) * L.reach;
  queryRadius(w, (w.x[t] + ex) / 2, (w.y[t] + ey) / 2, L.reach / 2 + L.width, pierceScratch);
  let hit = 0;
  const owner = w.owner[i];
  for (const j of pierceScratch) {
    if (j === t || !w.hostile(w.owner[j], owner)) continue;
    if (segDist2(w.x[j], w.y[j], w.x[t], w.y[t], ex, ey) > L.width * L.width) continue;
    w.dmg[j] += base * L.damage * DAMAGE_VS[Kind.Lancer][w.kind[j]];
    w.lastHit[j] = owner;
    if (++hit >= L.extra) break;
  }
}

const callScratch: number[] = [];
/** Swarm-call rings drawn per tick (counted on the world): a big clash shows a few, not one per death. */
const CALL_FX_PER_TICK = 3;

/** Swarm-call (#60): a dying Swarmer rouses the Swarmers around it. */
function swarmCall(w: World, i: number): void {
  const owner = w.owner[i];
  queryRadius(w, w.x[i], w.y[i], STRAINS.call.radius, callScratch);
  for (const j of callScratch) if (j !== i && w.owner[j] === owner && w.kind[j] === Kind.Dot) w.called[j] = w.tick + STRAINS.call.ticks;
  if (w.callFxTick !== w.tick) (w.callFxTick = w.tick), (w.callFx = 0);
  if (w.callFx++ < CALL_FX_PER_TICK) pushFx(w, 'swarmCall', w.x[i], w.y[i], owner, STRAINS.call.radius);
}

/** Share of a hit unit i actually takes: home armour, Surge, Fortify and Phalanx (not the heart's ward). */
function taken(w: World, i: number): number {
  // Echo's ghosts are as frail as they look, whatever they copy.
  if (w.ghost[i]) return 1;
  const fm = w.factions[w.owner[i]].mods;
  const surged = w.surge[i] > w.tick ? POWER.surgeArmor : 1;
  const fortified = w.fortify[i] > w.tick ? POWER.fortifyArmor * fm.fortifyArmor : 1;
  // Phalanx: Shields shoulder to shoulder take less.
  const ph = phalanxOf(w, w.owner[i], w.kind[i], fm.kind[w.kind[i]].phalanx);
  const phalanx = ph > 0 ? 1 - ph * Math.min(w.guard[i], STRAINS.phalanx.max) : 1;
  return w.armor[i] * surged * fortified * phalanx;
}

const coverScratch: number[] = [];

/**
 * The fortified Shield of `i`'s owner that covers it (#469): the nearest
 * within POWER.fortifyCoverRadius, ties by slot; -1 if none. The renderer
 * draws its links with this too.
 */
export function coverer(w: World, i: number): number {
  const R = POWER.fortifyCoverRadius;
  queryRadius(w, w.x[i], w.y[i], R, coverScratch);
  let best = -1, bd = R * R;
  for (const s of coverScratch) {
    if (w.kind[s] !== Kind.Tank || w.owner[s] !== w.owner[i] || w.fortify[s] <= w.tick || w.ghost[s] || !w.alive[s]) continue;
    const d = (w.x[s] - w.x[i]) ** 2 + (w.y[s] - w.y[i]) ** 2;
    if (d < bd || (d === bd && (best < 0 || s < best))) (bd = d), (best = s);
  }
  return best;
}

/**
 * Cover (#469): each of a player's damaged dots that isn't a Shield passes
 * POWER.fortifyCover of its damage to the Shield covering it, which takes it
 * with its own armour. Shields don't pass theirs on, so it never chains.
 */
function cover(w: World): void {
  const share = POWER.fortifyCover;
  if (share <= 0) return;
  let any = false;
  for (let i = 0; i < w.n && !any; i++) any = !!w.alive[i] && w.kind[i] === Kind.Tank && w.fortify[i] > w.tick;
  if (!any) return;
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i] || w.dmg[i] === 0 || w.kind[i] === Kind.Tank || w.ghost[i] || w.wild[i]) continue;
    const best = coverer(w, i);
    if (best < 0) continue;
    const moved = w.dmg[i] * share;
    w.dmg[i] -= moved;
    w.dmg[best] += moved;
    w.lastHit[best] = w.lastHit[i];
  }
}

/** Apply accumulated damage; remove the dead and credit kills. */
export function resolveDamage(w: World): void {
  cover(w);
  const n = w.n;
  for (let i = 0; i < n; i++) {
    if (!w.alive[i] || w.dmg[i] === 0) continue;
    // Drawn walls (#534): part of a standing wall, so blasts miss it too.
    if (w.wallHold[i] === 2) {
      w.dmg[i] = 0;
      continue;
    }
    let ward = 1;
    if (w.wild[i] === WILD_HEART) {
      ward = heartWard(w);
      // Any hit that can hurt it, from any range, keeps it from regrowing.
      // Stray splash on a shielded heart doesn't (#252).
      if (ward > 0) w.heart!.threat = w.tick;
    }
    w.hp[i] -= w.dmg[i] * taken(w, i) * ward;
    w.dmg[i] = 0;
    if (w.hp[i] > 0) continue;
    if (w.ghost[i]) {
      // A ghost just vanishes: nobody lost a unit, nobody earned a kill.
      w.deaths.push(w.x[i], w.y[i], w.owner[i], w.wild[i] ? 1 : 0);
      removeUnit(w, i);
      continue;
    }
    const killer = w.lastHit[i];
    if (killer >= 0 && killer !== NEUTRAL) {
      const kf = w.factions[killer];
      kf.stats.kills++;
      kf.energy = Math.min(ENERGY.max, kf.energy + ENERGY.kill);
    }
    w.factions[w.owner[i]].stats.lost++;
    w.deaths.push(w.x[i], w.y[i], w.owner[i], w.wild[i] ? 1 : 0);
    // Echoes (#443): a death near a wisp brings the next drop sooner
    if (w.echoes) gleanDeath(w, w.x[i], w.y[i]);
    if (w.wild[i] === WILD_HEART) heartSlain(w, killer);
    else if (w.kind[i] === Kind.Colossus) colossusSlain(w, w.x[i], w.y[i], killer);
    if (w.factions[w.owner[i]].mods.kind[w.kind[i]].call > 0) swarmCall(w, i);
    removeUnit(w, i);
  }
}
