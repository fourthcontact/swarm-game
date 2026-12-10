import { DT, EVENTS, NEUTRAL, TICK_HZ } from './constants';
import { keyEta } from './modes/keys';
import { Rng } from './rng';
import { pushFx, type World } from './world';

/**
 * Echoes (#443): an opt-in room rule. A player knocked out in play drifts on
 * as an Echo, a wisp in their colour that everyone sees. An Echo touches
 * nothing a living player owns. It can only sway the wild layer, and in this
 * first stage only one thing: where a supply drop lands.
 *
 * The Omen: some time before a drop, the sim offers a few drop spots, and
 * Echoes vote by parking their wisp on one. The rules from the design review:
 * - One shared vote. Every Echo counts once, however many are out.
 * - Only the drop's random branch. The near-weakest share of drops
 *   (EVENTS.dropNearWeakest) is never offered, so the comeback rule holds.
 * - Nothing opens before `ECHO.from`, or while a side is close to winning, and
 *   an open Omen closes when a side starts holding for a win.
 * - Only Echoes their players have steered vote.
 * - Resigned players get no Echo (they keep pings and emotes, #406).
 * - Bots never get one, and nothing here is read by a bot.
 *
 * Everything random here uses its own stream, and the event stream draws
 * exactly as before, so a match with the rule on plays as one with it off
 * until the first Echo appears.
 */
export const ECHO = {
  /** a wisp's drift speed, px/s */
  speed: 110,
  /** no Omen opens before this tick: after escalation starts (minute 5) */
  from: 6 * 60 * TICK_HZ,
  /** the Omen's spots show this long before the drop lands, ticks */
  lead: 20 * TICK_HZ,
  /** spots offered */
  spots: 3,
  /** a wisp this close to a spot votes for it */
  voteRadius: 70,
  /** no Omen while a side is this close to winning (keys mode), ticks */
  winFreeze: 30 * TICK_HZ,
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
  /** its player has steered it at least once: only then does it vote, so an idle wisp at the middle never does */
  steered: boolean;
}

/**
 * The Omen for the next drop: it lands at tick `at`. `spots` are indices into
 * the map's drop spots, or empty when this drop is a near-weakest one, which
 * Echoes don't get a say in.
 */
export interface Omen {
  at: number;
  spots: number[];
}

export interface EchoState {
  rng: Rng;
  echoes: Echo[];
  omen: Omen | null;
}

/** Turn the rule on for this world. Needs map events with drops. */
export function initEchoes(w: World): void {
  if (!w.events?.spec.params.drop) return;
  w.echoes = { rng: new Rng(w.seed ^ 0x0ec405), echoes: [], omen: null };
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

/** Each tick, before the events: new Echoes rise, wisps drift, and an Omen may open. */
export function updateEchoes(w: World): void {
  const st = w.echoes;
  if (!st) return;
  // In faction order, so every peer adds them alike.
  for (let p = 0; p < NEUTRAL; p++) {
    if (!echoEligible(w, p) || echoOf(w, p)) continue;
    // From the middle of the map: the void they fell into.
    const x = w.width / 2, y = w.height / 2;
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
  const ev = w.events!;
  if (st.omen && st.omen.at < w.tick) st.omen = null;
  // A side starts holding for a win: the Omen closes, so nobody is shown a vote that won't count.
  // The drop then rolls its own branch, as without Echoes.
  if (st.omen && winSoon(w)) {
    if (st.omen.spots.length) pushFx(w, 'omenClose', 0, 0, NEUTRAL);
    st.omen = null;
  }
  if (!st.omen && st.echoes.length && w.tick >= ECHO.from && ev.nextDrop - w.tick === ECHO.lead && !winSoon(w)) openOmen(w);
}

/** Decide the next drop's branch with our own stream, and offer spots when it's the random one. */
function openOmen(w: World): void {
  const st = w.echoes!, ev = w.events!;
  const at = ev.nextDrop;
  // The same odds as spawnDrop's own roll, so the share of near-weakest drops doesn't move.
  if (st.rng.next() < EVENTS.dropNearWeakest) {
    st.omen = { at, spots: [] };
    return;
  }
  const n = ev.spec.dropSpots.length;
  const pool: number[] = [];
  // never the spot the last drop used, as spawnDrop does
  for (let j = 0; j < n; j++) if (n === 1 || j !== ev.dropCount) pool.push(j);
  // a vote needs a choice
  if (pool.length < 2) {
    st.omen = null;
    return;
  }
  const spots: number[] = [];
  while (spots.length < ECHO.spots && pool.length) spots.push(pool.splice(st.rng.int(pool.length), 1)[0]);
  st.omen = { at, spots };
  // `nest` carries the spot's place in the offer (0 first), so the client sounds the Omen once
  spots.forEach((j, i) => pushFx(w, 'omen', ev.spec.dropSpots[j][0], ev.spec.dropSpots[j][1], NEUTRAL, ECHO.voteRadius, i));
}

/** A side close to winning: a share hold under way, or a key-nest race near its end. */
function winSoon(w: World): boolean {
  for (let p = 0; p < NEUTRAL; p++) {
    const f = w.factions[p];
    if (!f.active || f.eliminated) continue;
    if (w.domTicks[f.team] > 0) return true;
    if (w.keys.length && keyEta(w, f.team) <= ECHO.winFreeze) return true;
  }
  return false;
}

/** Votes per offered spot: each steered wisp within reach of a spot counts once, for the nearest one. */
export function omenVotes(w: World): number[] {
  const st = w.echoes;
  const om = st?.omen;
  if (!om || !om.spots.length) return [];
  const spots = w.events!.spec.dropSpots;
  const votes = om.spots.map(() => 0);
  const r2 = ECHO.voteRadius * ECHO.voteRadius;
  for (const e of st!.echoes) {
    if (!e.steered) continue;
    let best = -1, bd = Infinity;
    om.spots.forEach((j, i) => {
      const d = (spots[j][0] - e.x) ** 2 + (spots[j][1] - e.y) ** 2;
      // ties go to the first offered
      if (d <= r2 && d < bd) {
        bd = d;
        best = i;
      }
    });
    if (best >= 0) votes[best]++;
  }
  return votes;
}

/**
 * What the Omen says for the drop landing now (spawnDrop calls this): null if
 * there's no Omen for it, 'near' for a near-weakest drop, or the spot to use.
 * The most votes wins, ties to the first offered; with no votes, the first
 * offered (a random one). The Omen closes either way. (One a win hold closed
 * is gone already: updateEchoes runs first.)
 */
export function takeOmen(w: World): 'near' | number | null {
  const st = w.echoes;
  const om = st?.omen;
  if (!om || om.at !== w.tick) return null;
  const votes = omenVotes(w);
  st!.omen = null;
  if (!om.spots.length) return 'near';
  let pick = 0;
  for (let i = 1; i < votes.length; i++) if (votes[i] > votes[pick]) pick = i;
  return om.spots[pick];
}
