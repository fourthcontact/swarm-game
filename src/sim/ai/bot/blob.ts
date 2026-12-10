// The blob plan (#487): the mass style playtesters win with, played by a bot.
// Ideas from the human proxy (src/proxy/proxy.ts) and #37, not its code:
// - Hold: spare dots gather at the front nest, inside its turret cover.
// - Punish: a wave on our ground draws every dot near enough, idle or
//   marching, not only idle ones within reach (powers follow the fight).
// - Push: a rival's nest is attacked with the mass, and only while our army
//   clearly outweighs its owner's, or the nest sits on our border.
// - Regroup: a push that bleeds out, or meets the enemy army arriving (not the
//   garrison it was sized against), pulls back to the front.
// Nothing here runs during the opening (switches in BLOB_BOT) nor for neutral
// nests (#37: the opening is an expansion race, and the first dots to arrive
// at a nest always look outnumbered). It reads only shared sim
// state and draws nothing from the rng. Its memo is the bot's state, and is in
// snapshots only for bots that play the plan.
import { surgeCost } from '../../commands';
import { NEUTRAL, UNIT_STATS } from '../../constants';
import { supplyCap } from '../../nests';
import { queryRadius } from '../../spatial';
import { inArmy, type Nest, type World } from '../../world';
import { BLOB_BOT, OPENING } from './config';
import { scratch, type ThinkCtx } from './context';
import type { Bot } from './index';

/** A push the plan is watching (#487). */
export interface BlobMemo {
  /** the rival nest being pushed (-1: none) */
  goal: number;
  /** our army's weight when the push started */
  from: number;
  /** hostile weight near the target when the push started */
  def: number;
  /** no new push on a rival before this tick (regrouping) */
  until: number;
  /** this push has had its Surge */
  surged: boolean;
}
export const newBlobMemo = (): BlobMemo => ({ goal: -1, from: 0, def: 0, until: 0, surged: false });

/** What a think's steps read from the plan, set by `blobScene`. */
export interface BlobScene {
  /** army weight by faction (inArmy units) */
  weight: Float64Array;
  /** where the mass holds: our nest nearest a rival's nest */
  front: Nest | null;
  /** past the opening: everything but Punish is on */
  live: boolean;
}

/** Each faction's army weight. */
export function armyWeights(w: World): Float64Array {
  const weight = new Float64Array(NEUTRAL + 1);
  for (let i = 0; i < w.n; i++) if (inArmy(w, i)) weight[w.owner[i]] += UNIT_STATS[w.kind[i]].weight;
  return weight;
}

const rival = (w: World, myTeam: number, o: number) => o >= 0 && o !== NEUTRAL && w.teamOf[o] !== myTeam;

/** Our nest nearest a rival's nest (ties: the earlier nest), or the capital when no rival holds one. */
export function frontNest(w: World, mine: Nest[], myTeam: number): Nest | null {
  if (!mine.length) return null;
  let best: Nest | null = null, bestD = Infinity;
  for (const e of w.nests) {
    if (!rival(w, myTeam, e.owner)) continue;
    for (const n of mine) {
      const d = (n.x - e.x) ** 2 + (n.y - e.y) ** 2;
      if (d < bestD) (bestD = d), (best = n);
    }
  }
  return best ?? mine.find((n) => n.capital) ?? mine[0];
}

/** Set up the plan for this think. Only for a bot that plays it. */
export function blobScene(b: Bot, w: World, t: ThinkCtx): void {
  t.blob = { weight: armyWeights(w), front: frontNest(w, t.mine, t.myTeam), live: BLOB_BOT.opening || w.tick >= OPENING.ticks };
}

/** Hostile weight within `r` of a point: rivals' units and wild ones, not neutral garrisons (they never move). */
function hostileNear(w: World, x: number, y: number, r: number, myTeam: number): number {
  queryRadius(w, x, y, r, scratch);
  let h = 0;
  for (const s of scratch) {
    const o = w.owner[s];
    if (w.teamOf[o] === myTeam || (o === NEUTRAL && !w.wild[s])) continue;
    h += UNIT_STATS[w.kind[s]].weight;
  }
  return h;
}

/**
 * Punish: each wave on our ground, biggest first, draws dots worth
 * `defend` times its weight plus 4. Dots already there or ordered there
 * count; the rest come nearest first, idle or marching, from up to
 * `defendReach` away. Fighting dots stay in their fight, and dots of a staged
 * attack or of the push stay with it. One group near two nests is one wave.
 * Wild swarms are left to `defend`: they wander, and don't stay to fight.
 */
export function punish(b: Bot, w: World, t: ThinkCtx): void {
  if (!BLOB_BOT.punish || (!t.blob!.live && !BLOB_BOT.openPunish)) return;
  const { me, myTeam, mine, used } = t;
  const idle = BLOB_BOT.pull ? null : new Set(t.idle);
  const waves: { n: Nest; h: number; x: number; y: number }[] = [];
  for (const n of mine) {
    const r = n.r + BLOB_BOT.waveNear;
    // Rivals' nests close enough that their garrisons fall in the circle: those dots aren't a wave.
    const theirs = w.nests.filter((m) => rival(w, myTeam, m.owner) && (m.x - n.x) ** 2 + (m.y - n.y) ** 2 < (r + m.r + 40) ** 2);
    queryRadius(w, n.x, n.y, r, scratch);
    let h = 0, x = 0, y = 0;
    for (const s of scratch) {
      const o = w.owner[s];
      if (!rival(w, myTeam, o)) continue;
      if (theirs.some((m) => m.owner === o && (m.x - w.x[s]) ** 2 + (m.y - w.y[s]) ** 2 < (m.r + 40) ** 2)) continue;
      const wt = UNIT_STATS[w.kind[s]].weight;
      h += wt;
      x += w.x[s] * wt;
      y += w.y[s] * wt;
    }
    if (h >= BLOB_BOT.wave) waves.push({ n, h, x: x / h, y: y / h });
  }
  if (!waves.length) return;
  waves.sort((a, c) => c.h - a.h || a.n.id - c.n.id);
  // Dots committed elsewhere: staged attacks, and the push (its order point is on the goal).
  const held = new Set<number>();
  for (const st of b.staged) for (const u of st.uids) held.add(u);
  const goal = b.blob!.goal >= 0 ? w.nests[b.blob!.goal] : null;
  const goal2 = goal ? (goal.r + 40) ** 2 : 0;
  // Domination: our key nests' garrisons (holdKeys picks them after this step) stay.
  const keys = w.keys.map((id) => w.nests[id]).filter((k) => k.owner === me);
  const onKey = (i: number) => keys.some((k) => (w.x[i] - k.x) ** 2 + (w.y[i] - k.y) ** 2 <= (k.r + 20) ** 2 || (w.ox[i] - k.x) ** 2 + (w.oy[i] - k.y) ** 2 <= k.r * k.r);
  const answered: { x: number; y: number }[] = [];
  for (const wave of waves) {
    const { n } = wave;
    // The same group seen from a second nest nearby.
    if (answered.some((a) => (a.x - wave.x) ** 2 + (a.y - wave.y) ** 2 < BLOB_BOT.waveNear ** 2)) continue;
    answered.push(wave);
    const r2 = (n.r + BLOB_BOT.waveNear) ** 2;
    const want = wave.h * BLOB_BOT.defend + 4;
    let have = 0;
    const free: number[] = [];
    for (let i = 0; i < w.n; i++) {
      if (w.owner[i] !== me || !inArmy(w, i)) continue;
      const there = (w.x[i] - n.x) ** 2 + (w.y[i] - n.y) ** 2 <= r2 || (w.ox[i] - n.x) ** 2 + (w.oy[i] - n.y) ** 2 <= r2;
      if (there) have += UNIT_STATS[w.kind[i]].weight;
      else if (
        !used.has(i) && (!idle || idle.has(i)) && !w.engaged[i] && !w.via[i] && !held.has(w.uid[i]) &&
        !(goal && (w.ox[i] - goal.x) ** 2 + (w.oy[i] - goal.y) ** 2 <= goal2) &&
        !(keys.length && onKey(i)) &&
        (w.x[i] - wave.x) ** 2 + (w.y[i] - wave.y) ** 2 <= BLOB_BOT.defendReach ** 2
      )
        free.push(i);
    }
    if (want - have < BLOB_BOT.batch || !free.length) continue;
    const d2 = (s: number) => (w.x[s] - wave.x) ** 2 + (w.y[s] - wave.y) ** 2;
    free.sort((a, c) => d2(a) - d2(c) || a - c);
    // Nearest first, until their weight covers the gap.
    const team: number[] = [];
    for (let k = 0, got = have; k < free.length && got < want; k++) (team.push(free[k]), (got += UNIT_STATS[w.kind[free[k]]].weight));
    for (const s of team) used.add(s);
    // To the nest, not the wave's centre: a flow field per destination tile is
    // built on first use, and a new point every think cost 8x the think time
    // on a 12-bot Giant map (#487).
    b.issue(w, { t: 'move', p: me, units: team.map((s) => w.uid[s]), x: n.x, y: n.y, nest: n.id });
  }
}

/**
 * May the mass push rival nest `n` now? While our army outweighs its owner's
 * by `counter`, has grown to `gather` dots (or `gatherCap` of the supply cap)
 * and we're not regrouping; or when it sits on our border. Breaking a
 * domination hold or finishing a straggler is decided by the caller.
 */
export function mayPush(b: Bot, w: World, t: ThinkCtx, n: Nest): boolean {
  const s = t.blob!;
  if (w.tick < b.blob!.until) return false;
  if (t.mine.some((m) => (m.x - n.x) ** 2 + (m.y - n.y) ** 2 < BLOB_BOT.border ** 2)) return true;
  return s.weight[t.me] >= s.weight[n.owner] * BLOB_BOT.counter && w.unitCount[t.me] >= Math.min(BLOB_BOT.gather, supplyCap(w, t.me) * BLOB_BOT.gatherCap);
}

/** A rival nest's extra defense: `scout` of the enemy army near it, beyond the ring `assess` already counted. */
export function scoutDefense(w: World, t: ThinkCtx, n: Nest): number {
  const near = (n.r + 70) ** 2;
  queryRadius(w, n.x, n.y, BLOB_BOT.scoutNear, scratch);
  let h = 0;
  for (const s of scratch) {
    if (!rival(w, t.myTeam, w.owner[s]) || (w.x[s] - n.x) ** 2 + (w.y[s] - n.y) ** 2 <= near) continue;
    h += UNIT_STATS[w.kind[s]].weight;
  }
  return h * BLOB_BOT.scout;
}

/** A push on rival nest `n` just went out: watch it (a new target starts a new push). */
export function startPush(b: Bot, w: World, t: ThinkCtx, n: Nest): void {
  const m = b.blob!;
  if (m.goal === n.id) return;
  m.goal = n.id;
  m.surged = false;
  m.from = t.blob!.weight[t.me];
  m.def = hostileNear(w, n.x, n.y, BLOB_BOT.scoutNear, t.myTeam);
}

/**
 * Regroup: end a push once its nest is ours or nobody is on it (a push still
 * staged at a mouth, or on its way through a Warp gate, counts); pull it back
 * to the front when our army has bled to `bleed` of its weight at the start,
 * or the enemy army arrives (more hostile weight near the target than at the
 * start, outweighing our dots there).
 */
export function checkPush(b: Bot, w: World, t: ThinkCtx): void {
  const m = b.blob!;
  if (m.goal < 0) return;
  const n = w.nests[m.goal];
  const { me, myTeam, used } = t;
  if (n.owner >= 0 && w.teamOf[n.owner] === myTeam) {
    m.goal = -1;
    return;
  }
  // Still gathering at a mouth: advanceStaged sends it on.
  if (b.staged.some((st) => st.target === m.goal)) return;
  const r2 = (n.r + 40) ** 2, near2 = BLOB_BOT.scoutNear ** 2;
  const ours: number[] = [];
  const there: number[] = [];
  let f = 0, fighting = 0;
  for (let i = 0; i < w.n; i++) {
    if (w.owner[i] !== me || !inArmy(w, i)) continue;
    // Bound for a gate: its order at the far end is the target.
    const tx = w.via[i] ? w.viaX[i] : w.ox[i], ty = w.via[i] ? w.viaY[i] : w.oy[i];
    if ((tx - n.x) ** 2 + (ty - n.y) ** 2 > r2) continue;
    ours.push(i);
    if ((w.x[i] - n.x) ** 2 + (w.y[i] - n.y) ** 2 > near2) continue;
    there.push(i);
    f += UNIT_STATS[w.kind[i]].weight;
    if (w.engaged[i]) fighting++;
  }
  if (!ours.length) {
    m.goal = -1;
    return;
  }
  const bled = t.blob!.weight[me] < m.from * BLOB_BOT.bleed;
  const h = bled ? 0 : hostileNear(w, n.x, n.y, BLOB_BOT.scoutNear, myTeam);
  if (!BLOB_BOT.regroupOn || (!bled && !(h > m.def && h > f * BLOB_BOT.outweighed))) {
    // Contact with the defender's line: Surge the whole push as it hits.
    if (!m.surged && b.d.powers && fighting >= Math.max(6, there.length * BLOB_BOT.surgeAt) && w.factions[me].energy >= surgeCost(w, me)) {
      b.issue(w, { t: 'surge', p: me, units: there.map((s) => w.uid[s]) });
      m.surged = true;
    }
    return;
  }
  const back = t.blob!.front;
  for (const s of ours) used.add(s);
  if (back) b.issue(w, { t: 'move', p: me, units: ours.map((s) => w.uid[s]), x: back.x, y: back.y, nest: back.id });
  else b.issue(w, { t: 'move', p: me, units: ours.map((s) => w.uid[s]), x: t.hx, y: t.hy, nest: -1 });
  m.goal = -1;
  m.until = w.tick + BLOB_BOT.regroup;
}

/**
 * Hold: `mass` of the spare idle dots (those no step used, past the home
 * reserve) stand at the front nest. Those already near it count; the rest
 * come nearest first, so the farthest stay home as the reserve. Our nests
 * rally there too (a citadel keeps its own), so new dots walk to the mass
 * without an order each.
 */
export function holdFront(b: Bot, w: World, t: ThinkCtx): void {
  const front = t.blob!.front;
  if (!front || !BLOB_BOT.hold || (w.tick < OPENING.ticks && !BLOB_BOT.openHold)) return;
  const { idle, used, reserve } = t;
  const near2 = BLOB_BOT.holdNear ** 2;
  if (BLOB_BOT.rally) {
    const off = t.mine.filter((n) => n !== t.cit && (n.rallyX - front.x) ** 2 + (n.rallyY - front.y) ** 2 > near2 / 4);
    if (off.length) b.issue(w, { t: 'rally', p: t.me, nests: off.map((n) => n.id), x: front.x, y: front.y });
  }
  const d2 = (s: number) => (w.x[s] - front.x) ** 2 + (w.y[s] - front.y) ** 2;
  let spare = 0, there = 0;
  const far: number[] = [];
  for (const s of idle) {
    if (used.has(s)) continue;
    spare++;
    if (d2(s) <= near2) there++;
    else far.push(s);
  }
  const count = Math.floor((spare - reserve) * b.mass) - there;
  if (count <= 0 || !far.length) return;
  far.sort((a, c) => d2(a) - d2(c) || a - c);
  const go = far.slice(0, count);
  for (const s of go) used.add(s);
  t.send(go, front);
}
