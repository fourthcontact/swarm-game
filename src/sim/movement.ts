import { DT, HOLD_EXTRA, Kind, LEASH, LEVEL, MAX_LEVEL, POWER, STRAINS, TERRAIN, TRAITS, UNIT_STATS, UPGRADE_COST, VARIANTS } from './constants';
import { riftDps, T_NEBULA, T_RIFT } from './terrain';
import { marchSpeed } from './formation';
import { rangeOf, sizeOf } from './rules';
import { convertSim, fightOf, moveOf, paceOf, wallsSim } from './playtest';

/** wallBlock's output, reused (#534) */
const blockOut = [0, 0, 0];
import { maxHp, pushFx, removeUnit, UNIT_FEEDING, UNIT_RETREAT, WILD_HEART, type Nest, type World } from './world';

const MAX_SEP_SCAN = 22;
const STEER = 0.3;
/** where a lone unit stops short of its order point; a group packs out from here (#481) */
const SETTLE_IN = 10;
/** a settling unit stops once a groupmate nearer the order point is this many separation radii away (#481) */
const CONTACT = 1.5;

/** Radius of the nest whose ring contains (x, y), or 0 in the open field. */
function holdRadius(w: World, x: number, y: number): number {
  for (const n of w.nests) {
    const dx = n.x - x, dy = n.y - y;
    if (dx * dx + dy * dy <= n.r * n.r) return n.r;
  }
  return 0;
}

/** The nearest nest p owns, or null. */
function nearestOwn(w: World, p: number, x: number, y: number): Nest | null {
  let best: Nest | null = null, bestD = Infinity;
  for (const n of w.nests) {
    if (n.owner !== p) continue;
    const d = (n.x - x) ** 2 + (n.y - y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = n;
    }
  }
  return best;
}

/**
 * Skirmish (#60): a badly hurt Raider falls back to its nearest nest, heals
 * in its ring, then returns to its orders. Returns the nest to head for, or
 * null when it isn't retreating.
 */
function skirmish(w: World, i: number): Nest | null {
  const max = maxHp(w, i);
  const S = STRAINS.skirmish;
  if (w.state[i] !== UNIT_RETREAT && w.hp[i] >= max * S.flee) return null;
  const nest = nearestOwn(w, w.owner[i], w.x[i], w.y[i]);
  if (!nest) {
    w.state[i] = 0;
    return null;
  }
  w.state[i] = UNIT_RETREAT;
  const dx = nest.x - w.x[i], dy = nest.y - w.y[i];
  if (dx * dx + dy * dy <= nest.r * nest.r) {
    w.hp[i] = Math.min(max, w.hp[i] + S.heal * DT);
    if (w.hp[i] >= max * S.back) {
      w.state[i] = 0;
      return null;
    }
  }
  return nest;
}

/**
 * Is a groupmate of i (same owner and order point) within `reach` of it and
 * nearer the order point (#481)? Scans the whole cell just ahead of i, toward
 * the point: in a dense crowd the capped separation scan can miss it, and the
 * crowd then squeezes far tighter than its spacing.
 */
function packedAhead(w: World, i: number, reach: number, myD2: number): boolean {
  const g = w.grid;
  const x = w.x[i], y = w.y[i], gox = w.ox[i], goy = w.oy[i], me = w.owner[i];
  const l = Math.sqrt(myD2);
  const cx = g.cx(x + ((gox - x) / l) * reach), cy = g.cy(y + ((goy - y) / l) * reach);
  if (cx < 0 || cy < 0 || cx >= g.cols || cy >= g.rows) return false;
  const c = cy * g.cols + cx;
  const r2 = reach * reach;
  for (let k = g.start[c], e = g.start[c + 1]; k < e; k++) {
    const j = g.items[k];
    if (j === i || !w.alive[j] || w.owner[j] !== me || w.ox[j] !== gox || w.oy[j] !== goy) continue;
    if ((x - w.x[j]) ** 2 + (y - w.y[j]) ** 2 < r2 && (gox - w.x[j]) ** 2 + (goy - w.y[j]) ** 2 < myD2 && w.settled[j]) return true;
  }
  return false;
}

/**
 * Is i charging (#456)? It has an enemy in sight that it can't hit yet, and it's on its way there: its
 * order leads that way, or it stands at its order point and closes in. One walking away doesn't run.
 */
function charging(w: World, i: number): boolean {
  const t = w.tgt[i];
  if (t < 0 || w.engaged[i] || w.state[i] || w.wallHold[i] || w.wallGuard[i] || !w.alive[t] || w.uid[t] !== w.tgtUid[i]) return false;
  const ox = w.ox[i] - w.x[i], oy = w.oy[i] - w.y[i], near = w.arrive[i] * 1.6 + 8;
  return ox * ox + oy * oy <= near * near || ox * (w.x[t] - w.x[i]) + oy * (w.y[t] - w.y[i]) > 0;
}

export function updateMovement(w: World): void {
  const g = w.grid;
  const n = w.n;
  const W = w.width, H = w.height;
  const tr = w.terrain;
  // Drawn walls (#534): with any standing, routes price in the walls hostile to the unit's owner.
  const routed = w.wallSegs.length ? wallsSim() : null;
  /** the slower pace: 1 without it */
  const slow = moveOf(w);
  /** Charge (#456, off by default): how much faster than it walks a dot runs at an enemy */
  const ch = paceOf(w)?.trial().charge, run = ch && ch.speed > 0 ? Math.max(1, (ch.speed * fightOf(w)) / slow) : 1;
  const turn = paceOf(w)?.turning();
  // Tighter spacing (#456): more neighbours in the same cells, so the scan goes further to meet the near ones.
  const tight = sizeOf(w, 'spacing'), maxScan = Math.ceil(MAX_SEP_SCAN / (tight * tight)), settleIn = SETTLE_IN * tight;
  const wide = tr.wide;
  const steer = (i: number, x: number, y: number, tx: number, ty: number): boolean => {
    // A Colossus keeps to the wide ways (#456). (It goes straight at drawn walls, and breaks them.)
    if (wide && w.kind[i] === Kind.Colossus) {
      const go = wide.steer(x, y, tx, ty, w.tick);
      tr.ox = wide.ox;
      tr.oy = wide.oy;
      return go;
    }
    return routed ? routed.steer(w, w.owner[i], x, y, tx, ty) : tr.hasPaths && tr.steer(x, y, tx, ty, w.tick);
  };
  for (let i = 0; i < n; i++) {
    // The Bloom's heart is rooted (modes/heart.ts).
    if (!w.alive[i] || w.wild[i] === WILD_HEART) continue;
    const st = UNIT_STATS[w.kind[i]];
    const x = w.x[i], y = w.y[i];
    const fm = w.factions[w.owner[i]].mods;
    const fortified = w.fortify[i] > w.tick;
    const surged = w.surge[i] > w.tick;
    // Mend: a Surge heals instead of speeding them up.
    if (surged && fm.mend) {
      const max = maxHp(w, i);
      w.hp[i] = Math.min(max, w.hp[i] + (max * VARIANTS.mend.heal) / (POWER.surgeTicks * fm.surgeTicks));
    }
    let spd =
      slow * st.speed * fm.kind[w.kind[i]].speed * (surged && !fm.mend ? POWER.surgeSpeed : 1) * (fortified ? (fm.fortifyRoot ? 0 : POWER.fortifySlow) : 1);
    if (w.called[i] > w.tick) spd *= STRAINS.call.speed;
    if (run > 1 && ch!.kinds[w.kind[i]] && charging(w, i)) spd *= run;
    if (tr.hasFields) {
      const fl = tr.flagsAt(x, y);
      if (fl & T_NEBULA) spd *= TERRAIN.nebulaSlow;
      // Rift heat builds inside and drains outside; its damage lands with everything else next tick.
      if (fl & T_RIFT) {
        if (w.heat[i] < TERRAIN.rift.heatTicks) w.heat[i]++;
        w.dmg[i] += riftDps(w.heat[i]) * DT;
      } else if (w.heat[i]) w.heat[i] = Math.max(0, w.heat[i] - TERRAIN.rift.cool);
    } else if (w.heat[i]) w.heat[i] = 0;
    let desX = 0, desY = 0;
    /** inside its group's spread: stop on meeting a groupmate ahead (#481) */
    let settle = false;
    /** at the order point itself, where a group's packing starts (#481) */
    let home = false;

    // Convert (convert.ts): on its way into a nest, unless it just went in or was called back.
    const conv = w.state[i] === UNIT_FEEDING && w.feedNest[i] < -1;
    if (conv && !convertSim().walk(w, i)) continue;
    if (w.state[i] === UNIT_FEEDING) {
      const nest = w.nests[conv ? -2 - w.feedNest[i] : w.feedNest[i]];
      if (!conv && (!nest || nest.owner !== w.owner[i] || (nest.level >= MAX_LEVEL && nest.control >= 1))) {
        // Nest lost or maxed while en route: stand down where we are.
        nest && nest.feedIncoming--;
        w.state[i] = 0;
        w.ox[i] = x;
        w.oy[i] = y;
        w.arrive[i] = 20;
      } else {
        // Converting dots make for the machine beside the nest.
        const to = conv ? convertSim().at(w, nest.id)! : nest;
        const dx = to.x - x, dy = to.y - y;
        const d = Math.sqrt(dx * dx + dy * dy);
        /** feeding dots hurry; converting ones don't, so it's no way to run */
        const hurry = conv ? 1 : 1.3;
        if (!conv && d < nest.r * 0.35) {
          removeUnit(w, i);
          // Repair first, then grow.
          if (nest.control < 1) {
            nest.control = Math.min(1, nest.control + LEVEL.repair);
            continue;
          }
          nest.feedProgress++;
          if (nest.feedProgress >= UPGRADE_COST[nest.level]) {
            nest.level++;
            nest.feedProgress = 0;
            pushFx(w, 'levelup', nest.x, nest.y, nest.owner, nest.r, nest.id);
          }
          continue;
        }
        if ((conv || d > nest.r) && steer(i, x, y, to.x, to.y)) {
          desX = tr.ox * spd * hurry;
          desY = tr.oy * spd * hurry;
        } else {
          const s = (spd * hurry) / (d || 1);
          desX = dx * s;
          desY = dy * s;
        }
      }
    }

    const refuge = w.state[i] !== UNIT_FEEDING && !w.ghost[i] && fm.kind[w.kind[i]].skirmish ? skirmish(w, i) : null;
    if (refuge) {
      // Falling back: straight for the nest, through the fight.
      const dx = refuge.x - x, dy = refuge.y - y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > refuge.r * 0.5) {
        if (steer(i, x, y, refuge.x, refuge.y)) {
          desX = tr.ox * spd;
          desY = tr.oy * spd;
        } else {
          desX = (dx / d) * spd;
          desY = (dy / d) * spd;
        }
      }
    } else if (w.state[i] !== UNIT_FEEDING) {
      const dx = w.ox[i] - x, dy = w.oy[i] - y;
      const line = Math.sqrt(dx * dx + dy * dy);
      const ar = w.arrive[i];
      // Arrival goes by distance on foot (#481): across a wall from the order point is not there yet.
      const stop = Math.min(ar, settleIn);
      // Only where it can matter: past the steering, chase and slow-down radii the line already decides.
      const near = line > settleIn && line <= Math.max(ar + 8, ar * 1.6 + 8, stop + 12);
      const d = !near ? line : routed ? routed.walkDist(w, w.owner[i], x, y, w.ox[i], w.oy[i]) : tr.hasWalls ? tr.walkDist(x, y, w.ox[i], w.oy[i], w.tick) : line;
      const walled = d > line + 1;
      // A big group's arrive radius is how far it spreads, not where each unit stops (#481): inside it
      // a unit keeps closing in until it reaches the middle or meets the group packed ahead of it.
      settle = d <= ar && ar > settleIn;
      home = d <= stop;
      // A formation's march pace (#505): travel only, so the chase below and a fight keep full speed.
      const go = marchSpeed(w, i, spd, d, ar, settleIn);
      if (d > stop) {
        const f = Math.min(1, (d - stop) / 12);
        // Route around walls and bad ground; straight when nothing is in the way. A Shield rooted in a
        // drawn wall goes nowhere, whatever its order says: most stop 8 to 10 px short of their place,
        // and asked for the way there every tick (#534).
        if ((d > ar + 8 || walled) && !w.wallHold[i] && steer(i, x, y, w.ox[i], w.oy[i])) {
          desX = tr.ox * go * f;
          desY = tr.oy * go * f;
        } else {
          desX = (dx / line) * go * f;
          desY = (dy / line) * go * f;
        }
      }
      const t = w.tgt[i];
      if (w.engaged[i] && settle) {
        // Fighting inside its group's spread: hold here, and the rest pack behind it (#481), rather
        // than the whole group creeping on into the middle of the fight.
        desX = desY = 0;
        home = true;
      } else if (w.engaged[i]) {
        // Units in range mostly stand and fight, with a slight push forward.
        desX *= 0.12;
        desY *= 0.12;
      } else if (t >= 0 && !w.wallGuard[i] && w.alive[t] && w.uid[t] === w.tgtUid[i] && d <= ar * 1.6 + 8) {
        // Idle and an enemy is near: close in, within a leash of the order point.
        // Units holding a nest only chase what steps into the ring.
        const lx = w.x[t] - w.ox[i], ly = w.y[t] - w.oy[i];
        const hold = holdRadius(w, w.ox[i], w.oy[i]);
        const leash = hold > 0 ? Math.max(ar, hold) + HOLD_EXTRA : ar + LEASH;
        // With smaller zones or shorter range (#456): not one it couldn't shoot from as far out as this
        // chase goes, or it steps out, turns back and steps out again.
        const far = w.rules.small ? Math.min(leash, ar * 1.6 + 8 + st.range * w.factions[w.owner[i]].mods.kind[w.kind[i]].range * rangeOf(w, w.kind[i]) * 0.9) : leash;
        if (lx * lx + ly * ly < far * far) {
          const tx = w.x[t] - x, ty = w.y[t] - y;
          const td = Math.sqrt(tx * tx + ty * ty) || 1;
          desX = (tx / td) * spd;
          desY = (ty / td) * spd;
          settle = home = false;
        }
      }
    }

    // Separation: push away from close neighbors (any faction) so swarms
    // spread into blobs. Scan is capped so dense crowds stay cheap.
    let sepX = 0, sepY = 0;
    const sep = st.sep * tight;
    const sep2 = sep * sep;
    // Dots also count nearby friendly Dots for the pack bonus (used next tick),
    // and Shields count Shields for Phalanx.
    const kind = w.kind[i];
    const isDot = kind === Kind.Dot;
    const isTank = kind === Kind.Tank;
    const near2 = isDot ? TRAITS.pack.radius * TRAITS.pack.radius : STRAINS.phalanx.radius * STRAINS.phalanx.radius;
    const me = w.owner[i];
    let pack = 0;
    const gcx = g.cx(x), gcy = g.cy(y);
    let scanned = 0;
    const gox = w.ox[i], goy = w.oy[i];
    const myD2 = (gox - x) ** 2 + (goy - y) ** 2;
    const contact2 = (sep * CONTACT) ** 2;
    let blocked = false;
    outer: for (let oy = 0; oy < 3; oy++) {
      // own row first, then neighbors
      const cy = gcy + (oy === 0 ? 0 : oy === 1 ? -1 : 1);
      if (cy < 0 || cy >= g.rows) continue;
      for (let ox = 0; ox < 3; ox++) {
        const cx = gcx + (ox === 0 ? 0 : ox === 1 ? -1 : 1);
        if (cx < 0 || cx >= g.cols) continue;
        const c = cy * g.cols + cx;
        for (let k = g.start[c], e = g.start[c + 1]; k < e; k++) {
          const j = g.items[k];
          if (j === i || !w.alive[j]) continue;
          const ddx = x - w.x[j], ddy = y - w.y[j];
          const dd = ddx * ddx + ddy * ddy;
          if ((isDot || isTank) && dd < near2 && w.owner[j] === me && w.kind[j] === kind && !w.ghost[j]) pack++;
          // A settled groupmate (same order point) touching this unit and nearer the point: the pack has reached here.
          if (settle && dd < contact2 && w.owner[j] === me && w.ox[j] === gox && w.oy[j] === goy && (gox - w.x[j]) ** 2 + (goy - w.y[j]) ** 2 < myD2 && w.settled[j]) blocked = true;
          if (dd < sep2) {
            if (dd > 1e-6) {
              const d = Math.sqrt(dd);
              const push = ((sep - d) / sep) * spd * 1.6;
              sepX += (ddx / d) * push;
              sepY += (ddy / d) * push;
            } else {
              sepX += i < j ? spd : -spd;
            }
          }
          if (++scanned >= maxScan) break outer;
        }
      }
    }

    if (settle && !blocked && myD2 > 1e-6) blocked = packedAhead(w, i, sep * CONTACT, myD2);
    if (blocked) {
      desX = 0;
      desY = 0;
    }
    w.settled[i] = home || blocked ? 1 : 0;
    if (isTank) w.guard[i] = Math.min(255, pack);
    else w.pack[i] = pack;

    let vx = w.vx[i] + (desX + sepX - w.vx[i]) * STEER;
    let vy = w.vy[i] + (desY + sepY - w.vy[i]) * STEER;
    const max = spd * 2.5;
    const v2 = vx * vx + vy * vy;
    if (v2 > max * max) {
      const s = max / Math.sqrt(v2);
      vx *= s;
      vy *= s;
    }
    w.vx[i] = vx;
    w.vy[i] = vy;
    // It faces the way it walks (#456). Being jostled where it stands doesn't turn it.
    if (turn && kind === Kind.Lancer && !w.engaged[i] && (desX || desY) && vx * vx + vy * vy > 0.09 * spd * spd) turn(w, i, vx, vy);
    let nx = x + vx * DT, ny = y + vy * DT;
    if (nx < 2) nx = 2;
    else if (nx > W - 2) nx = W - 2;
    if (ny < 2) ny = 2;
    else if (ny > H - 2) ny = H - 2;
    if (tr.hasWalls && tr.collide(nx, ny, st.size * 0.5)) {
      nx = tr.ox;
      ny = tr.oy;
    }
    // Drawn walls (#534): holders stand fast; enemies can't cross a standing segment.
    if (w.wallHold[i]) {
      nx = x;
      ny = y;
      w.vx[i] = w.vy[i] = 0;
    } else if (w.wallSegs.length) {
      wallsSim().wallBlock(w, i, x, y, nx, ny, blockOut);
      if (blockOut[2]) {
        nx = blockOut[0];
        ny = blockOut[1];
        if (!(tr.hasWalls && tr.collide(nx, ny, st.size * 0.5))) {
          w.vx[i] *= 0.5;
          w.vy[i] *= 0.5;
        } else {
          nx = x;
          ny = y;
        }
      }
    }
    w.x[i] = nx;
    w.y[i] = ny;
  }
}
