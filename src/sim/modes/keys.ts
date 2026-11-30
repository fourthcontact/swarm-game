import { DOMINATION, KEYS, NEUTRAL } from '../constants';
import { pushFx, type World } from '../world';

/**
 * Key nests (#87) and domination: the key-nest win check, and the readouts
 * the HUD, scene and music use. The nest-share domination countdown stays in
 * step.ts checkVictory. Moved out of step.ts (#326).
 */

/** How often (ticks) the match checks for a winner, and key nests score. */
export const VICTORY_EVERY = 15;

/** The faction that stands for a team: the live member holding the most nests. */
export function teamFace(w: World, team: number): number {
  let best = -1, bestN = -1;
  for (let f = 0; f < NEUTRAL; f++) {
    const fa = w.factions[f];
    if (!fa.active || fa.eliminated || fa.team !== team) continue;
    let n = 0;
    for (const nest of w.nests) if (nest.owner === f) n++;
    if (n > bestN) {
      bestN = n;
      best = f;
    }
  }
  return best;
}

/** The key-nest score that wins (#87), counting at most KEYS.maxScored key nests (#232). */
export function keyTarget(w: World): number {
  return KEYS.points * Math.min(w.keys.length, KEYS.maxScored);
}

/** The team holding nest `id` (a key nest), or -1 while nobody does. */
export function keyTeam(w: World, id: number): number {
  const n = w.nests[id];
  return n.owner >= 0 && n.owner !== NEUTRAL ? w.teamOf[n.owner] : -1;
}

/** Whether key nest `id` scores for its holder now: fully held and uncontested. */
export function keyScoring(w: World, id: number): boolean {
  const n = w.nests[id];
  return keyTeam(w, id) >= 0 && n.control >= 1 && !n.contested;
}

/** Key nests team `t` holds fully and uncontested, whether or not it scores on them (#255). */
export function keyHeld(w: World, t: number): number {
  let held = 0;
  for (const k of w.keys) if (keyScoring(w, k) && keyTeam(w, k) === t) held++;
  return held;
}

/** What team `t` scores per tick: its held key nests if it holds the most, else 0 (#255). */
export function keyRate(w: World, t: number): number {
  return keyRates(w)[t];
}

/**
 * Whether key nest `id` scores for its holder now (#260): fully held and
 * uncontested (keyScoring), and its team holds the most (keyRate). `rates`
 * lets a caller checking many nests in one frame pass keyRates once.
 */
export function keyScores(w: World, id: number, rates: ArrayLike<number> = keyRates(w)): boolean {
  return keyScoring(w, id) && rates[keyTeam(w, id)] > 0;
}

/**
 * Key nests each team scores on now (#250), in one pass over the key nests.
 * Only the team holding strictly the most scores (#255): a lone edge holder
 * scores only while nobody else holds one, and a tie at the top scores nothing.
 * Returns a shared scratch array: read it before the next call, or copy it.
 */
export function keyRates(w: World): Int32Array {
  if (rateScratch.length < w.keyScore.length) rateScratch = new Int32Array(w.keyScore.length);
  rateScratch.fill(0);
  for (const k of w.keys) if (keyScoring(w, k)) rateScratch[keyTeam(w, k)]++;
  let top = -1, tied = false;
  for (let t = 0; t < w.keyScore.length; t++) {
    if (!rateScratch[t]) continue;
    if (top < 0 || rateScratch[t] > rateScratch[top]) (top = t), (tied = false);
    else if (rateScratch[t] === rateScratch[top]) tied = true;
  }
  for (let t = 0; t < w.keyScore.length; t++) if (t !== top || tied) rateScratch[t] = 0;
  return rateScratch;
}
let rateScratch = new Int32Array(0);

/**
 * Ticks until a side `togo` short of the target gets there at `rate` (#250):
 * scores land only on the victory checks (every VICTORY_EVERY ticks), so this
 * is the tick of the check that takes it over, not togo / rate. Infinity at
 * rate 0.
 */
function ticksToTarget(w: World, togo: number, rate: number): number {
  if (rate <= 0) return Infinity;
  if (togo <= 0) return 0;
  const checks = Math.ceil(togo / (VICTORY_EVERY * rate));
  return VICTORY_EVERY - (w.tick % VICTORY_EVERY) + VICTORY_EVERY * (checks - 1);
}

/** Ticks until team `t` wins on key nests at its current rate: Infinity while it scores on none. */
export function keyEta(w: World, t: number): number {
  return ticksToTarget(w, keyTarget(w) - w.keyScore[t], keyRate(w, t));
}

/** A side in a key-nest race: its score, the key nests it scores on now, and its keyEta. */
export interface KeySide {
  score: number;
  rate: number;
  eta: number;
}

/**
 * Whether side `a` is ahead of `b` in a key-nest race (#250): it wins sooner at
 * its rate. If both would cross the target on the same check, the sim gives the
 * win to the higher score at that check, so that decides it; while neither is
 * scoring, the higher score now. A top scorer that has stopped scoring is not
 * ahead of a side that will overtake it.
 */
function keyAhead(a: KeySide, b: KeySide): boolean {
  if (a.eta !== b.eta) return a.eta < b.eta;
  if (a.eta === Infinity) return a.score > b.score;
  const at = Math.ceil(a.eta / VICTORY_EVERY) * VICTORY_EVERY;
  return a.score + a.rate * at > b.score + b.rate * at;
}

/**
 * The side to headline in a key-nest race (#250): the one soonest to win at its
 * rate (see keyAhead); null if nobody has scored or is scoring.
 */
export function soonestKeyWin<S extends KeySide>(sides: Iterable<S>): S | null {
  let best: S | null = null;
  for (const s of sides) {
    if (s.eta === Infinity && s.score <= 0) continue;
    if (!best || keyAhead(s, best)) best = s;
  }
  return best;
}

/** The team to headline among those `alive` (soonestKeyWin), with its race. */
function keyHeadline(w: World, alive: (t: number) => boolean): (KeySide & { t: number }) | null {
  const rates = keyRates(w);
  const target = keyTarget(w);
  let best: (KeySide & { t: number }) | null = null;
  for (let t = 0; t < w.keyScore.length; t++) {
    const score = w.keyScore[t], rate = rates[t];
    if ((score <= 0 && rate === 0) || !alive(t)) continue;
    const s = { t, score, rate, eta: ticksToTarget(w, target - score, rate) };
    if (!best || keyAhead(s, best)) best = s;
  }
  return best;
}

/** The team with the highest key-nest score among the living, or -1 if nobody has scored. */
function keyLeader(w: World, alive: (t: number) => boolean): number {
  let best = -1;
  for (let t = 0; t < w.keyScore.length; t++) if (w.keyScore[t] > 0 && alive(t) && (best < 0 || w.keyScore[t] > w.keyScore[best])) best = t;
  return best;
}

/**
 * Key nests (#87), king of the hill: the team holding the most key nests
 * uncontested scores for each of them (#255; a tie at the top scores nothing),
 * and the first to keyTarget wins (the higher score, if two
 * get there in the same check). The side soonest to win (#250), once past
 * KEYS.threat of the target, is marked in domTicks, so bots, the HUD and the
 * music treat it as dominating: not a top scorer that has stopped scoring.
 */
export function keyVictory(w: World, aliveTeams: Set<number>): void {
  const target = keyTarget(w);
  const rates = keyRates(w);
  for (const t of aliveTeams) w.keyScore[t] += VICTORY_EVERY * rates[t];
  const lead = keyLeader(w, (t) => aliveTeams.has(t));
  if (lead >= 0 && w.keyScore[lead] >= target) {
    w.over = true;
    w.winnerTeam = lead;
    w.winReason = 'domination';
    return;
  }
  const head = keyHeadline(w, (t) => aliveTeams.has(t));
  const threat = head && head.score >= KEYS.threat * target ? head.t : -1;
  for (let t = 0; t < w.domTicks.length; t++) {
    if (t === threat) {
      if (w.domTicks[t] === 0) pushFx(w, 'domStart', 0, 0, teamFace(w, t));
      w.domTicks[t] = w.keyScore[t];
    } else w.domTicks[t] = 0;
  }
}

export interface DominationStatus {
  team: number;
  /** faction to show for the team */
  face: number;
  /** ticks until the team wins */
  left: number;
  /** nests the team holds, and how many it needs */
  held: number;
  need: number;
  /** nests rivals must take back to break it */
  toBreak: number;
  /** how much of the countdown is left, 0–1 */
  frac: number;
  /**
   * key nests (#87): `held` is the key nests the team scores on now, `need` all
   * of them, and `left` the time to win at that rate (at one key nest when it
   * scores on none, which is `paused`)
   */
  keys?: boolean;
  paused?: boolean;
}

/**
 * Key nests (#254): show the big countdown banner? Only while the side soonest
 * to win is within `KEYS.banner` of it and still scoring; it goes the moment
 * that side stops. Domination by nest share always shows it.
 */
export function dominationBanner(ds: DominationStatus | null): boolean {
  if (!ds) return false;
  return !ds.keys || (!ds.paused && ds.left <= KEYS.banner);
}

/** The team currently dominating, or null. */
export function dominationStatus(w: World): DominationStatus | null {
  if (w.keys.length) {
    // Key nests: the side soonest to win at its rate, else the top scorer (#250).
    const head = keyHeadline(w, (t) => teamFace(w, t) >= 0);
    if (!head) return null;
    const target = keyTarget(w);
    const togo = Math.max(0, target - head.score);
    const left = head.rate > 0 ? head.eta : ticksToTarget(w, togo, 1);
    return { team: head.t, face: teamFace(w, head.t), left, frac: togo / target, held: head.rate, need: w.keys.length, toBreak: head.rate, keys: true, paused: head.rate === 0 };
  }
  for (let t = 0; t < w.domTicks.length; t++) {
    if (w.domTicks[t] <= 0) continue;
    let held = 0;
    for (const n of w.nests) if (n.owner >= 0 && n.owner !== NEUTRAL && w.teamOf[n.owner] === t) held++;
    const need = w.domNeed(t);
    const left = Math.max(0, DOMINATION.ticks - w.domTicks[t]);
    return { team: t, face: teamFace(w, t), left, frac: left / DOMINATION.ticks, held, need, toBreak: Math.max(1, held - need + 1) };
  }
  return null;
}
