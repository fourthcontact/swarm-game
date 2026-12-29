import { warmMouths } from './ai/chokes';
import { siegeVictory } from './modes/siege';
import { VICTORY_EVERY, keyVictory, teamFace } from './modes/keys';
import { BALANCE, DOMINATION, DT, ENERGY, ESCALATION, POWER, TERRAIN, VARIANTS, NEUTRAL, NEUTRAL_TEAM, NUM_FACTIONS, TICK_HZ } from './constants';
import { applyCommand, REJECTS, type Command } from './commands';
import { updateCombat, resolveDamage } from './combat';
import { updateMovement } from './movement';
import { updateOutriders } from './outriders';
import { sizeOf } from './rules';
import { updateNests } from './nests';
import { updateEchoes } from './echoes';
import { updateEvents } from './events';
import { HISTORY_MAX, historyEvery, pushFx, removeUnit, type World } from './world';
import { queryRadius } from './spatial';
import { updatePings } from './pings';
import { updateGates } from './gates';
import { escalationOf, paceOf, wallsSim } from './playtest';

export { dominationBanner, dominationStatus, keyEta, keyHeld, keyRate, keyRates, keyScores, keyScoring, keyTarget, keyTeam, soonestKeyWin, type DominationStatus, type KeySide } from './modes/keys';

/**
 * Advance the world one fixed tick. Pure function of (world, commands):
 * the same inputs always produce the same state, which is what lockstep
 * multiplayer and replays rely on.
 */
/** Start picks (#514) sent in the opening; every other order waits for GO. */
function openingPicks(w: World, commands: readonly Command[]): void {
  commands.forEach((c, i) => {
    if (c?.t !== 'start') return;
    const why = applyCommand(w, c);
    if (why) pushFx(w, 'cmdFail', 0, 0, c.p, i, REJECTS.indexOf(why));
  });
}

export function step(w: World, commands: readonly Command[]): void {
  if (w.over) return;
  w.tick++;
  w.beamCount = 0;
  w.px.set(w.x.subarray(0, w.n));
  w.py.set(w.y.subarray(0, w.n));
  // The opening (#235): the world waits for GO; orders sent early do nothing,
  // except a start pick (#514), made while players look at the map.
  if (w.tick <= w.opening) {
    if (w.startUntil) openingPicks(w, commands);
    if (w.bots.length) warmMouths(w, w.opening - w.tick + 1);
    return;
  }

  w.grid.build(w);
  // a command that does nothing says why, for its sender's pending marker (#161): fx are render output, never hashed
  commands.forEach((c, i) => {
    const why = applyCommand(w, c);
    // (a garbage command from the wire may not even have a p)
    if (why) pushFx(w, 'cmdFail', 0, 0, Number.isInteger(c?.p) ? c.p : -1, i, REJECTS.indexOf(why));
  });
  for (const b of w.bots) b.update(w);
  updateEchoes(w);
  updateEvents(w);

  updateNests(w);
  resolveBarrages(w);
  updateBurns(w);
  // Drawn walls (#534): holders, building and decay, and this step's segments, before anyone fights or moves.
  if (w.walls) wallsSim().updateWalls(w);
  updateCombat(w);
  resolveDamage(w);
  updateOutriders(w);
  updateMovement(w);
  updateGates(w);
  updateCrystals(w);
  expireGhosts(w);
  siphon(w);
  updatePings(w);

  // Energy: factions behind the biggest army charge faster.
  let leader = 1;
  for (let f = 0; f < NEUTRAL; f++) if (w.factions[f].active) leader = Math.max(leader, w.unitCount[f]);
  for (let f = 0; f < NEUTRAL; f++) {
    const fa = w.factions[f];
    if (!fa.active || fa.eliminated) continue;
    const behind = 1 - w.unitCount[f] / leader;
    const rate = (paceOf(w)?.energy(w) ?? 1) * ENERGY.passive * (1 + BALANCE.underdogEnergy * behind * (1 - escalationOf(w)));
    fa.energy = Math.min(ENERGY.max, fa.energy + rate * fa.mods.energyRate * DT);
  }

  if (w.tick % TICK_HZ === 0) sampleHistory(w);
  if (w.tick === (paceOf(w)?.escalationAt(0) ?? ESCALATION.start)) pushFx(w, 'escalation', 0, 0, -1);
  if (w.tick % VICTORY_EVERY === 0) checkVictory(w);
}

/**
 * Each army's size for the end chart, every `historyEvery` seconds. When the
 * history fills, every other sample goes, keeping those on multiples of the
 * doubled interval: the next one is then exactly one new interval later (#317).
 */
export function sampleHistory(w: World): void {
  const sec = w.tick / TICK_HZ;
  const every = historyEvery(sec);
  if (sec % every !== 0) return;
  const thin = sec === HISTORY_MAX * every;
  for (let f = 0; f < NEUTRAL; f++) {
    if (!w.factions[f].active) continue;
    const h = w.history[f];
    h.push(w.unitCount[f]);
    if (!thin) continue;
    // sample i was taken at second sec - (h.length - 1 - i) * every
    let k = 0;
    for (let i = 0; i < h.length; i++) if (((sec / every - (h.length - 1 - i)) & 1) === 0) h[k++] = h[i];
    h.length = k;
  }
}

const blast: number[] = [];
const hits: { j: number; d: number }[] = [];
const CRYSTAL_EVERY = 6;

/** Crystals charge energy for the only team standing on them. */
function updateCrystals(w: World): void {
  if (w.crystals.length === 0) return;
  if (w.tick % CRYSTAL_EVERY === 0) {
    for (const c of w.crystals) {
      queryRadius(w, c.x, c.y, c.r, blast);
      let lead = -1, team = -1, mixed = false;
      for (const s of blast) {
        const o = w.owner[s];
        if (o === NEUTRAL || w.ghost[s]) continue;
        if (team < 0) {
          team = w.teamOf[o];
          lead = o;
        } else if (w.teamOf[o] !== team) {
          mixed = true;
          break;
        }
      }
      const holder = mixed ? -1 : lead;
      if (holder >= 0 && holder !== c.last) {
        pushFx(w, 'crystal', c.x, c.y, holder, c.r);
        c.last = holder;
      }
      c.holder = holder;
    }
  }
  const rate = (paceOf(w)?.crystal() ?? 1) * TERRAIN.crystalEnergy;
  for (const c of w.crystals) {
    if (c.holder < 0) continue;
    const f = w.factions[c.holder];
    if (!f.eliminated) f.energy = Math.min(ENERGY.max, f.energy + rate * c.value * f.mods.crystalRate * DT);
  }
}

/** Barrage strikes that land this tick. */
function resolveBarrages(w: World): void {
  if (w.barrages.length === 0) return;
  const keep = [];
  for (const b of w.barrages) {
    if (b.impact > w.tick) {
      keep.push(b);
      continue;
    }
    queryRadius(w, b.x, b.y, b.r, blast);
    // Full damage (with falloff) from the center out, until the strike's
    // budget is spent: a small group still dies, a big packed blob loses its core.
    hits.length = 0;
    for (const j of blast) {
      // (a wall's Shields can't be hurt, #534: they don't soak the budget; their segments are hit below)
      if (!w.hostile(w.owner[j], b.owner) || w.wallHold[j] === 2) continue;
      hits.push({ j, d: Math.sqrt((w.x[j] - b.x) ** 2 + (w.y[j] - b.y) ** 2) });
    }
    hits.sort((p, q) => p.d - q.d || p.j - q.j);
    const fm = w.factions[b.owner].mods;
    let base = POWER.barrageBudget;
    // Density (#459): more budget for each unit under the shell, so packing
    // tighter costs something. Neutral strikes (the heart's lobs) keep theirs.
    if (POWER.barragePerHit > 0 && b.owner !== NEUTRAL) base += POWER.barragePerHit * hits.length;
    let budget = base * (b.r / POWER.barrageRadius / sizeOf(w, 'barrage')) * fm.barrageBudget * (b.budget ?? 1) * (fm.scorch ? VARIANTS.scorch.budget : 1);
    for (const { j, d } of hits) {
      if (budget <= 0) break;
      const dmg = Math.min(budget, POWER.barrageDamage * (1 - 0.4 * (d / b.r)));
      w.dmg[j] += dmg;
      w.lastHit[j] = b.owner;
      budget -= dmg;
    }
    if (w.walls?.length) wallsSim().blast(w, b.owner, b.x, b.y, b.r, POWER.barrageDamage * (b.budget ?? 1), 0.4);
    pushFx(w, 'barrageHit', b.x, b.y, b.owner, b.r);
    if (fm.scorch) w.burns.push({ x: b.x, y: b.y, r: b.r, owner: b.owner, until: w.tick + VARIANTS.scorch.ticks });
  }
  w.barrages = keep;
}

/** Scorch (#60): burning ground hurts every hostile standing in it. */
function updateBurns(w: World): void {
  if (w.burns.length === 0) return;
  w.burns = w.burns.filter((b) => b.until > w.tick);
  for (const b of w.burns) {
    if (w.walls?.length) wallsSim().blast(w, b.owner, b.x, b.y, b.r, VARIANTS.scorch.dps * DT, 0);
    queryRadius(w, b.x, b.y, b.r, blast);
    for (const j of blast) {
      if (!w.hostile(w.owner[j], b.owner)) continue;
      w.dmg[j] += VARIANTS.scorch.dps * DT;
      w.lastHit[j] = b.owner;
    }
  }
}

/** Echo (#60): ghosts fade when their time is up. */
function expireGhosts(w: World): void {
  if (w.ghosts === 0) return;
  for (let i = 0; i < w.n; i++) if (w.alive[i] && w.ghost[i] && w.ghost[i] <= w.tick) removeUnit(w, i);
}

/** Lockdown Siphon (#60): a locked nest's owner bleeds energy to whoever locked it. */
function siphon(w: World): void {
  for (const n of w.nests) {
    // Only while an enemy holds it: a nest that changed hands to the caster's side stops paying.
    if (n.lockedUntil <= w.tick || n.lockedBy === undefined || n.lockedBy < 0 || n.owner < 0 || n.owner === NEUTRAL || !w.hostile(n.owner, n.lockedBy)) continue;
    const to = w.factions[n.lockedBy], from = w.factions[n.owner];
    if (!to.mods.siphon) continue;
    const take = Math.min(from.energy, to.mods.siphon * DT);
    from.energy -= take;
    to.energy = Math.min(ENERGY.max, to.energy + take);
  }
}

const nestsByTeam = new Int32Array(NEUTRAL_TEAM + 1);

function checkVictory(w: World): void {
  const ownsNest = new Uint8Array(NUM_FACTIONS);
  nestsByTeam.fill(0);
  for (const n of w.nests) {
    if (n.owner < 0) continue;
    ownsNest[n.owner] = 1;
    nestsByTeam[w.teamOf[n.owner]]++;
  }

  const aliveTeams = new Set<number>();
  for (let f = 0; f < NEUTRAL; f++) {
    const fa = w.factions[f];
    if (!fa.active || fa.eliminated) continue;
    if (w.unitCount[f] === 0 && !ownsNest[f]) {
      fa.eliminated = true;
      fa.eliminatedTick = w.tick;
      fa.energy = 0;
      pushFx(w, 'eliminated', 0, 0, f);
      continue;
    }
    aliveTeams.add(fa.team);
  }

  if (w.endless) return;
  if (resignVictory(w, aliveTeams)) return;
  // Hold the line (#67): only the siege decides it.
  if (w.siege && siegeVictory(w)) return;
  // A stronghold (#100): a human's side taking the citadel wins, whoever else is left
  // (a bot ally's capture counts for its team, #222; the campaign has no allies).
  if (w.citadel >= 0) {
    const c = w.nests[w.citadel];
    if (c.owner >= 0 && c.owner !== NEUTRAL && c.control >= 1 && humanTeam(w, w.teamOf[c.owner])) {
      w.over = true;
      w.winnerTeam = w.teamOf[c.owner];
      w.winReason = 'citadel';
      return;
    }
  }
  // While the Bloom's heart lives it is the goal: only losing every human
  // (or, with no human in the match, every player) ends the match.
  if (w.heart && !w.heart.slain) {
    let humans = 0, alive = 0;
    for (let f = 0; f < NEUTRAL; f++) {
      const fa = w.factions[f];
      if (!fa.human || !fa.active) continue;
      humans++;
      if (!fa.eliminated) alive++;
    }
    if (humans > 0 ? alive === 0 : aliveTeams.size === 0) {
      w.over = true;
      w.winnerTeam = -1;
      w.winReason = 'elimination';
    }
    return;
  }
  if (aliveTeams.size <= 1) {
    w.over = true;
    w.winnerTeam = aliveTeams.size === 1 ? [...aliveTeams][0] : -1;
    w.winReason = 'elimination';
    return;
  }

  if (w.keys.length) {
    keyVictory(w, aliveTeams);
    return;
  }

  for (const t of aliveTeams) {
    if (nestsByTeam[t] >= w.domNeed(t)) {
      if (w.domTicks[t] === 0) pushFx(w, 'domStart', 0, 0, teamFace(w, t));
      w.domTicks[t] += VICTORY_EVERY;
      if (w.domTicks[t] >= DOMINATION.ticks) {
        w.over = true;
        w.winnerTeam = t;
        w.winReason = 'domination';
        return;
      }
    } else {
      if (w.domTicks[t] > 0) pushFx(w, 'domBreak', 0, 0, teamFace(w, t));
      w.domTicks[t] = 0;
    }
  }
}

/**
 * Resignation (#291): once a human has resigned and no human is left standing,
 * the match ends. The winner is the live team with no resigned member that holds
 * the most nests, then the most dots, then the lowest id; nobody if none qualifies.
 * With one live team left, elimination decides as usual: that team wins even with a
 * resigned member, since the last human may have been beaten rather than resigned.
 * A bot that resigned (the slower pace) counts as knocked out: the rest play on.
 */
function resignVictory(w: World, aliveTeams: Set<number>): boolean {
  let resigned = false, standing = false;
  for (let f = 0; f < NEUTRAL; f++) {
    const fa = w.factions[f];
    if (!fa.active) continue;
    if (fa.resigned && fa.human) resigned = true;
    if (fa.human && !fa.eliminated) standing = true;
  }
  if (!resigned || standing || aliveTeams.size <= 1) return false;
  let best = -1, bestNests = -1, bestDots = -1;
  for (const t of aliveTeams) {
    let dots = 0, out = false;
    for (let f = 0; f < NEUTRAL; f++) {
      const fa = w.factions[f];
      if (!fa.active || fa.team !== t) continue;
      if (fa.resigned && fa.human) out = true;
      dots += w.unitCount[f];
    }
    if (out) continue;
    const nests = nestsByTeam[t];
    if (nests > bestNests || (nests === bestNests && (dots > bestDots || (dots === bestDots && t < best)))) {
      best = t;
      bestNests = nests;
      bestDots = dots;
    }
  }
  w.over = true;
  w.winnerTeam = best;
  w.winReason = 'resign';
  return true;
}

/** Whether a team has a human seat in the match. */
function humanTeam(w: World, team: number): boolean {
  for (let f = 0; f < NEUTRAL; f++) if (w.factions[f].active && w.factions[f].human && w.teamOf[f] === team) return true;
  return false;
}
