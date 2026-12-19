// Domination's key nests as the objective (#401): hold the key nests a bot
// owns with a garrison sized by the threat near each, and when an enemy holds
// or scores on key nests, make the key nest to break it the attack's target,
// pushed harder the closer the enemy is to winning; near the end, send a share
// of the army straight at it. Allied bots pick the same key nest (KEY_PLAN.split
// spreads them). Everything here reads only shared sim state, so every peer and
// every ally reads the same plan from the same state; it draws nothing from the rng.
import { NEUTRAL, UNIT_STATS } from '../../constants';
import { keyTarget, keyTeam } from '../../modes/keys';
import { queryRadius } from '../../spatial';
import { orderX, orderY, type Nest, type World } from '../../world';
import { KEY_PLAN, KEY_PLAN_PERSONALITY, KEY_PLANS, type KeyPlanKnobs } from './config';
import { scratch, type ThinkCtx } from './context';
import type { Bot } from './index';

/** This bot's key-nest knobs, or null when it plays without the plan (or the match has no open key nests). */
function planOf(b: Bot, w: World): KeyPlanKnobs | null {
  if (!w.keys.length || w.keySealUntil > w.tick || b.cfg.passive || b.cfg.keyPlan === false) return null;
  return KEY_PLANS[b.cfg.difficulty] ?? null;
}

/** The live bots on `b`'s team playing the plan, `b` among them, by faction. */
function teamBots(b: Bot, w: World): Bot[] {
  const team = w.teamOf[b.faction];
  return w.bots.filter((o) => w.teamOf[o.faction] === team && !w.factions[o.faction].eliminated && planOf(o, w)).sort((x, y) => x.faction - y.faction);
}

/** Hostile weight (not `team`, not wild) within `r` of a point. */
function hostileNear(w: World, x: number, y: number, r: number, team: number): number {
  queryRadius(w, x, y, r, scratch);
  let h = 0;
  for (const s of scratch) {
    const o = w.owner[s];
    if (o !== NEUTRAL && w.teamOf[o] !== team) h += UNIT_STATS[w.kind[s]].weight;
  }
  return h;
}

/** Faction `me`'s live dots ordered onto nest `n`, on it or on their way. */
function orderedOnto(w: World, me: number, n: Nest): number {
  let k = 0;
  for (let i = 0; i < w.n; i++) {
    if (w.alive[i] && w.owner[i] === me && (orderX(w, i) - n.x) ** 2 + (orderY(w, i) - n.y) ** 2 <= n.r * n.r) k++;
  }
  return k;
}

/**
 * Keep a garrison on each key nest this bot owns (allies hold their own): a
 * few dots while it's quiet, more as enemies gather near it, and never more
 * than `holdMax` of the army in all. Dots already there stay; the rest come
 * from the nearest idle ones.
 */
export function holdKeys(b: Bot, w: World, t: ThinkCtx): void {
  const k = planOf(b, w);
  if (!k) return;
  const { me, myTeam, idle, used, take, send } = t;
  // With allies on the plan, nobody garrisons: in 2v2 probes every garrison cost the team more than it held (#401).
  if (!KEY_PLAN.teamHold && teamBots(b, w).length > 1) return;
  const scale = KEY_PLAN_PERSONALITY[b.cfg.personality].hold;
  let budget = Math.floor(t.total * k.holdMax * Math.min(1, scale));
  for (const id of w.keys) {
    const n = w.nests[id];
    if (n.owner !== me || budget <= 0) continue;
    const want = Math.min(budget, Math.ceil((k.hold + k.threat * hostileNear(w, n.x, n.y, KEY_PLAN.near, myTeam)) * scale));
    // Idle dots there are the garrison: keep them out of other plans.
    let kept = 0;
    for (const s of idle) {
      if (kept >= want) break;
      // On it, or ordered onto it (fresh spawns wait around it): the same dots orderedOnto counts.
      const on = (w.x[s] - n.x) ** 2 + (w.y[s] - n.y) ** 2 <= (n.r + 20) ** 2 || (orderX(w, s) - n.x) ** 2 + (orderY(w, s) - n.y) ** 2 <= n.r * n.r;
      if (on && !used.has(s)) {
        used.add(s);
        kept++;
      }
    }
    const short = want - Math.max(kept, orderedOnto(w, me, n));
    if (short > 0) {
      const more = take(n.x, n.y, short, KEY_PLAN.pull);
      send(more, n);
    }
    budget -= want;
  }
}

/**
 * Key nests each team owns, contested or not, and the team owning strictly
 * the most (-1 on a tie or none): the side that scores once the fighting on
 * its key nests stops. Shared scratch, like keyRates: read it before the next call.
 */
export function keyOwners(w: World): { owned: Int32Array; top: number } {
  if (ownedScratch.length < w.keyScore.length) ownedScratch = new Int32Array(w.keyScore.length);
  ownedScratch.fill(0);
  for (const id of w.keys) {
    const t = keyTeam(w, id);
    if (t >= 0) ownedScratch[t]++;
  }
  let top = -1, tied = false;
  for (let t = 0; t < w.keyScore.length; t++) {
    if (!ownedScratch[t]) continue;
    if (top < 0 || ownedScratch[t] > ownedScratch[top]) (top = t), (tied = false);
    else if (ownedScratch[t] === ownedScratch[top]) tied = true;
  }
  return { owned: ownedScratch, top: tied ? -1 : top };
}
let ownedScratch = new Int32Array(0);

/**
 * How urgently team `myTeam` must break an enemy's key-nest hold, 0–1. Owned
 * key nests count even while contested, so the urgency holds while our dots
 * fight on them. An enemy owning the most: `floor`, plus the rest by its share
 * of the target. A tie at the top with an enemy in it: `take`, or half the
 * best such enemy's share if more. 0 while we own the most, or no enemy owns one.
 */
export function keyUrgency(w: World, myTeam: number, k: Pick<KeyPlanKnobs, 'floor' | 'take'>): number {
  const { owned, top } = keyOwners(w);
  if (top === myTeam) return 0;
  const target = keyTarget(w);
  const share = (e: number) => Math.min(1, w.keyScore[e] / target);
  if (top >= 0) return k.floor + (1 - k.floor) * share(top);
  let u = 0;
  for (let e = 0; e < w.keyScore.length; e++) if (e !== myTeam && owned[e]) u = Math.max(u, k.take, 0.5 * share(e));
  return u;
}

/**
 * Pick the key nest to break an enemy's key-nest hold at, for the attack to
 * favour (`keyPush`): one we don't hold, the leader's first, near the team and
 * lightly held. Allies reading the same state make the same pick, though they
 * think on different ticks, so it can differ for a moment. From `sendAt`, also
 * send a share of the army, growing with urgency, straight at it, even too few
 * to retake it: contesting it stops the score.
 */
export function contestKeys(b: Bot, w: World, t: ThinkCtx): void {
  const k = planOf(b, w);
  if (!k) return;
  const { me, myTeam, idle, used, hostile, take, send } = t;
  const urgency = keyUrgency(w, myTeam, k);
  if (urgency <= 0) return;

  // The team's middle, from the nests it holds: the same for every ally.
  let tx = 0, ty = 0, tn = 0;
  for (const n of w.nests) {
    if (n.owner < 0 || n.owner === NEUTRAL || w.teamOf[n.owner] !== myTeam) continue;
    tx += n.x;
    ty += n.y;
    tn++;
  }
  if (!tn) return;
  tx /= tn;
  ty /= tn;

  // The leader's key nests (KEY_PLAN.leader times as good) take its score away; another's or an open one only evens the count.
  const { top } = keyOwners(w);
  const cands: { n: Nest; score: number }[] = [];
  for (const id of w.keys) {
    const n = w.nests[id];
    const owner = keyTeam(w, id);
    if (owner === myTeam) continue;
    const dist = w.terrain.pathDist(tx, ty, n.x, n.y, w.tick);
    cands.push({ n, score: (owner >= 0 && owner === top ? KEY_PLAN.leader : 1) / (hostile[id] + 4) / (1 + dist / 420) });
  }
  if (!cands.length) return;
  cands.sort((a, c) => c.score - a.score || a.n.id - c.n.id);
  // With KEY_PLAN.split, allies spread over the key nests at least half as good as the best.
  let good = 1;
  while (KEY_PLAN.split && good < cands.length && cands[good].score >= cands[0].score * 0.5) good++;
  const n = cands[Math.max(0, teamBots(b, w).indexOf(b)) % good].n;
  t.keyFocus = n.id;
  t.keyUrgency = urgency;
  if (urgency < k.sendAt) return;
  const want = Math.ceil(t.total * k.contest * KEY_PLAN_PERSONALITY[b.cfg.personality].contest * urgency);
  const there = orderedOnto(w, me, n);
  // Free idle dots, less the personality's home reserve: the capital isn't left empty to chase a key nest.
  let free = -Math.floor(t.total * b.p.reserve);
  for (const s of idle) if (!used.has(s)) free++;
  const go = Math.min(free, want - there);
  if (go > 0) send(take(n.x, n.y, go, 1e9), n);
}

/**
 * The attack's value and margin for the key nest `contestKeys` picked (#401):
 * worth more, and attacked on a thinner margin, the more urgent it is.
 */
export function keyPush(b: Bot, t: ThinkCtx, value: number, margin: number): [number, number] {
  const k = KEY_PLANS[b.cfg.difficulty];
  if (!k || t.keyUrgency <= 0) return [value, margin];
  const u = t.keyUrgency * KEY_PLAN_PERSONALITY[b.cfg.personality].contest;
  return [value * (1 + k.push * u), Math.min(margin, margin + (k.margin - margin) * Math.min(1, u))];
}
