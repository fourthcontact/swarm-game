import { DT, NEUTRAL, TICK_HZ } from './constants';
import { keyEta } from './modes/keys';
import { Rng } from './rng';
import { pushFx, type World } from './world';

/**
 * Echoes (#443): a room rule, on by default where the map has events. A player
 * knocked out in play drifts on as an Echo, a wisp in their colour that
 * everyone sees. An Echo touches nothing a living player owns. It only sways
 * the supply drops.
 *
 * The first build had a 20 s vote (the Omen) a few times a match, and in a
 * playtest nobody found it. So, from the second design review:
 * - The wisp rises where its player last held a nest, a moment after they
 *   fall, so it starts on screen.
 * - Attune: a standing vote. A wisp parked on a drop spot votes for it, all
 *   match long. When a random-branch drop lands, it goes where the Echoes
 *   voted. The near-weakest share of drops (EVENTS.dropNearWeakest) is never
 *   swayed, so the comeback rule holds.
 * - One voice per team: three Echoes on one side don't outvote one on the
 *   other. When teams disagree, a draw between their spots decides.
 * - Gleaning: a dot that dies near a wisp fills a shared pool, and the pool
 *   brings the next drop sooner, by at most `hasteMax` per drop.
 * - No drop is swayed before `ECHO.from`, or while a side is close to winning.
 * - Only Echoes their players have steered vote. Resigned players get no
 *   Echo (they keep pings and emotes, #406). Bots never get one, and nothing
 *   here is read by a bot.
 *
 * The Echoes' own stream only breaks tied votes, and the event stream draws
 * exactly as before. A match with the rule on plays as one with it off until
 * the first Echo rises.
 */
export const ECHO = {
  /** a wisp's drift speed, px/s */
  speed: 150,
  /** the wisp rises this long after its player is knocked out, after the defeat sound, ticks */
  rise: Math.round(1.5 * TICK_HZ),
  /** no drop is swayed before this tick */
  from: 4 * 60 * TICK_HZ,
  /** a wisp this close to a drop spot votes for it */
  voteRadius: 70,
  /** no drop is swayed while a side is this close to winning (keys mode), ticks */
  winFreeze: 30 * TICK_HZ,
  /** a dot dying this close to a wisp is gleaned */
  gleanRadius: 160,
  /** each gleaned dot brings the next drop this many ticks sooner */
  glean: 3,
  /** at most this much sooner per drop, ticks; the pool holds no more than this either */
  hasteMax: 30 * TICK_HZ,
} as const;

/** One Echo: a defeated player's wisp. (px, py) is last tick's place, for drawing. */
export interface Echo {
  p: number;
  x: number;
  y: number;
  px: number;
  py: number;
  tx: number;
  ty: number;
  /** its player has steered it at least once: only then does it vote, so a wisp left where it rose never does */
  steered: boolean;
}

export interface EchoState {
  rng: Rng;
  echoes: Echo[];
  /** where each player last held a nest (sampled each second), -1 before any: their wisp rises there */
  homeX: number[];
  homeY: number[];
  /** gleaned ticks not yet spent bringing the drop sooner */
  pool: number;
  /** ticks the coming drop has been brought forward so far */
  spent: number;
}

/** Turn the rule on for this world. Needs map events with drops. */
export function initEchoes(w: World): void {
  if (!w.events?.spec.params.drop) return;
  const none = () => Array.from({ length: NEUTRAL }, () => -1);
  w.echoes = { rng: new Rng(w.seed ^ 0x0ec405), echoes: [], homeX: none(), homeY: none(), pool: 0, spent: 0 };
}

/**
 * May faction p have an Echo: a human knocked out in play, and still there:
 * a seat a bot took over after its player dropped (#164) gets none.
 */
export function echoEligible(w: World, p: number): boolean {
  const f = w.factions[p];
  return !!f && p !== NEUTRAL && f.active && f.human && f.eliminated && !f.resigned && !w.bots.some((b) => b.faction === p);
}

export function echoOf(w: World, p: number): Echo | null {
  return w.echoes?.echoes.find((e) => e.p === p) ?? null;
}

/** The `echo` command: p's wisp drifts toward (x, y). Null when p has no Echo. */
export function steerEcho(w: World, p: number, x: number, y: number): boolean {
  const e = echoOf(w, p);
  if (!e) return false;
  e.tx = x;
  e.ty = y;
  e.steered = true;
  return true;
}

const STEP = ECHO.speed * DT;

/** Each tick, before the events: note where players hold nests, new Echoes rise, wisps drift, and the pool brings the drop on. */
export function updateEchoes(w: World): void {
  const st = w.echoes;
  if (!st) return;
  if (w.tick % TICK_HZ === 0) noteHomes(w, st);
  // In faction order, so every peer adds them alike.
  for (let p = 0; p < NEUTRAL; p++) {
    if (!echoEligible(w, p) || echoOf(w, p) || w.tick < w.factions[p].eliminatedTick + ECHO.rise) continue;
    // Where they fell, so it rises on their screen; with no nest seen, the middle of the map.
    const seen = st.homeX[p] >= 0;
    const x = seen ? st.homeX[p] : w.width / 2, y = seen ? st.homeY[p] : w.height / 2;
    st.echoes.push({ p, x, y, px: x, py: y, tx: x, ty: y, steered: false });
    pushFx(w, 'echoRise', x, y, p);
  }
  for (const e of st.echoes) {
    e.px = e.x;
    e.py = e.y;
    const dx = e.tx - e.x, dy = e.ty - e.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d <= STEP) {
      e.x = e.tx;
      e.y = e.ty;
    } else {
      e.x += (dx / d) * STEP;
      e.y += (dy / d) * STEP;
    }
  }
  hasten(w, st);
}

/** Each player's first nest in nest order: once they're down to one, the last nest they held. */
function noteHomes(w: World, st: EchoState): void {
  for (let p = 0; p < NEUTRAL; p++) {
    const f = w.factions[p];
    if (!f.active || f.eliminated) continue;
    const n = w.nests.find((n) => n.owner === p);
    if (!n) continue;
    st.homeX[p] = n.x;
    st.homeY[p] = n.y;
  }
}

/**
 * Gleaning: spend one pooled tick bringing the drop one tick sooner. The drop
 * fires on `tick === nextDrop` (updateEvents, which runs after this), so it
 * moves one tick at a time and never past this tick: it can't be skipped.
 */
function hasten(w: World, st: EchoState): void {
  const ev = w.events!;
  // the drop lands this tick: the next one starts with nothing spent
  if (ev.nextDrop === w.tick) st.spent = 0;
  else if (st.pool > 0 && st.spent < ECHO.hasteMax && ev.nextDrop - w.tick > 1) {
    ev.nextDrop--;
    st.pool--;
    st.spent++;
  }
}

/** A dot died at (x, y) (combat): near any wisp, it's gleaned into the pool. */
export function gleanDeath(w: World, x: number, y: number): void {
  const st = w.echoes;
  if (!st || !st.echoes.length || st.pool >= ECHO.hasteMax) return;
  const r2 = ECHO.gleanRadius * ECHO.gleanRadius;
  for (const e of st.echoes) {
    if ((e.x - x) ** 2 + (e.y - y) ** 2 > r2) continue;
    st.pool = Math.min(ECHO.hasteMax, st.pool + ECHO.glean);
    return;
  }
}

/** The drop spot the next drop may not use: the last one used, when there's a choice. -1 for none. */
export function barredSpot(w: World): number {
  const ev = w.events!;
  return ev.spec.dropSpots.length > 1 ? ev.dropCount : -1;
}

/** The drop spot wisp e votes for: the nearest in reach, ties to the first, never the barred one. -1 for none. */
export function spotOf(w: World, e: Echo): number {
  if (!e.steered) return -1;
  const spots = w.events!.spec.dropSpots;
  const bar = barredSpot(w);
  let best = -1, bd = ECHO.voteRadius * ECHO.voteRadius;
  for (let j = 0; j < spots.length; j++) {
    if (j === bar) continue;
    const d = (spots[j][0] - e.x) ** 2 + (spots[j][1] - e.y) ** 2;
    if (best < 0 ? d <= bd : d < bd) {
      bd = d;
      best = j;
    }
  }
  return best;
}

/** The index with the highest count, ties drawn from the Echoes' stream; -1 if every count is 0. */
function most(st: EchoState, counts: number[]): number {
  let top = 0;
  for (const c of counts) top = Math.max(top, c);
  if (!top) return -1;
  const tied: number[] = [];
  counts.forEach((c, j) => c === top && tied.push(j));
  return tied.length === 1 ? tied[0] : tied[st.rng.int(tied.length)];
}

/**
 * Where the Echoes send the drop: each team with a vote picks its spot (the
 * one most of its Echoes are on), then the spot most teams picked wins. -1 if
 * nobody votes.
 */
export function echoPick(w: World): number {
  const st = w.echoes;
  if (!st) return -1;
  const n = w.events!.spec.dropSpots.length;
  const teams = new Map<number, number[]>();
  for (const e of st.echoes) {
    const j = spotOf(w, e);
    if (j < 0) continue;
    const t = w.teamOf[e.p];
    let c = teams.get(t);
    if (!c) teams.set(t, (c = new Array<number>(n).fill(0)));
    c[j]++;
  }
  if (!teams.size) return -1;
  const voice = new Array<number>(n).fill(0);
  // in team order, so ties draw alike on every peer
  for (const t of [...teams.keys()].sort((a, b) => a - b)) voice[most(st, teams.get(t)!)]++;
  return most(st, voice);
}

/**
 * spawnDrop asks this for a random-branch drop: the spot the Echoes picked,
 * or null to roll as without Echoes (nobody voting, too early, or a side
 * close to winning). Each Echo on the picked spot gets an 'attuned' fx.
 */
export function echoDrop(w: World): number | null {
  const st = w.echoes;
  if (!st || !st.echoes.length || w.tick < ECHO.from || winSoon(w)) return null;
  const k = echoPick(w);
  if (k < 0) return null;
  const [x, y] = w.events!.spec.dropSpots[k];
  for (const e of st.echoes) if (spotOf(w, e) === k) pushFx(w, 'attuned', x, y, e.p);
  return k;
}

/** A side close to winning: a share hold under way, or a key-nest race near its end. */
export function winSoon(w: World): boolean {
  for (let p = 0; p < NEUTRAL; p++) {
    const f = w.factions[p];
    if (!f.active || f.eliminated) continue;
    if (w.domTicks[f.team] > 0) return true;
    if (w.keys.length && keyEta(w, f.team) <= ECHO.winFreeze) return true;
  }
  return false;
}
