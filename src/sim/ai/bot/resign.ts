// Bots resign when they see no way back (the `pace` rule, numbers in
// sim/pace.ts): playing out a match that is already decided made Tactical long.
// A side of bots judges itself as one, and leaves as one. A side with a player's
// seat on it, dropped or not, never does: the match isn't the bots' to give up.
import { BALANCE, LEVEL_SPAWN_MULT, NEST_KIND, NEST_SPAWN_MULT, NEUTRAL, NEUTRAL_TEAM, TICK_HZ, UNIT_STATS } from '../../constants';
import { dpow } from '../../mathx';
import { PACE, paceSim } from '../../pace';
import { escalationOf } from '../../playtest';
import { inArmy, type Concede, type World } from '../../world';
import type { Bot } from './index';

/** Each team's strength, in Swarmers' worth: its army, and what its nests would add in the next `ahead` seconds. */
export function strengths(w: World): Float64Array {
  const out = new Float64Array(NEUTRAL_TEAM + 1);
  for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] !== NEUTRAL && inArmy(w, i)) out[w.teamOf[w.owner[i]]] += UNIT_STATS[w.kind[i]].weight;
  const exp = BALANCE.nestExponent + (1 - BALANCE.nestExponent) * escalationOf(w);
  const secs = PACE.bot.resign.ahead * paceSim.spawn(w);
  for (let f = 0; f < NEUTRAL; f++) {
    let nests = 0, rate = 0;
    for (const n of w.nests) {
      if (n.owner !== f) continue;
      nests++;
      const kind = NEST_KIND[n.type];
      if (kind >= 0) rate += (LEVEL_SPAWN_MULT[n.level] * NEST_SPAWN_MULT[n.type] * UNIT_STATS[kind].weight) / UNIT_STATS[kind].interval;
    }
    // as nests.ts: many nests make a little less each, and a Brutal bot's make more
    if (nests) out[w.teamOf[f]] += rate * w.factions[f].prodMult * w.factions[f].mods.spawnRate * dpow(nests, exp - 1) * secs;
  }
  return out;
}

/** `team`'s strength over the strongest rival's. */
export function outlook(w: World, team: number): number {
  const s = strengths(w);
  let best = 0;
  for (let f = 0; f < NEUTRAL; f++) if (w.factions[f].active && w.teamOf[f] !== team) best = Math.max(best, s[w.teamOf[f]]);
  return best > 0 ? s[team] / best : Infinity;
}

/** The players a side of bots has to ask: still in it, against it, and at their seat (no bot is playing it for them). */
export const judgesOf = (w: World, team: number): number[] =>
  w.factions.filter((f) => f.active && f.human && !f.eliminated && f.team !== team && !w.bots.some((b) => b.faction === f.id)).map((f) => f.id);

/** This side may give up at all: bots only, in a match won by holding ground, and not scoring right now. */
function mayResign(b: Bot, w: World, team: number): boolean {
  if (PACE.bot.resign.share <= 0 || b.cfg.passive || b.cfg.citadel || w.siege || w.heart || w.citadel >= 0) return false;
  if (w.factions.some((f) => f.active && f.human && f.team === team)) return false;
  return w.domTicks[team] === 0 && !w.keys.some((k) => w.nests[k].owner >= 0 && w.teamOf[w.nests[k].owner] === team);
}

/** Back in it: a yes was for the position then, so it's asked again next time. A no stays. */
function recover(c: Concede): void {
  c.since = c.until = 0;
  c.yes = [];
}

/** One look at whether to give up, at the start of a think. True once the bot has resigned. */
export function concede(b: Bot, w: World): boolean {
  const R = PACE.bot.resign, team = w.teamOf[b.faction];
  let c = w.concedes?.find((o) => o.team === team);
  if (c?.granted) {
    b.issue(w, { t: 'resign', p: b.faction });
    return true;
  }
  if (w.tick < w.opening + R.from * TICK_HZ || !mayResign(b, w, team)) {
    if (c) recover(c);
    return false;
  }
  // The side's first bot still in it speaks for all of them. An all-in is played out first.
  if (w.bots.some((o) => w.teamOf[o.faction] === team && !w.factions[o.faction].eliminated && (o.faction < b.faction || o.allIn))) return false;
  const now = outlook(w, team);
  // An open question isn't taken back over a small swing.
  if (now >= (c?.until ? R.share * 1.3 : R.share)) {
    if (c) recover(c);
    return false;
  }
  if (!c) (w.concedes ??= []).push((c = { team, since: 0, until: 0, again: 0, yes: [], no: [], granted: false }));
  if (!c.since) c.since = w.tick;
  if (w.tick - c.since < R.hold * TICK_HZ) return false;
  const judges = judgesOf(w, team);
  if (judges.some((p) => c.no.includes(p))) c.until = 0;
  else if (judges.every((p) => c.yes.includes(p))) (c.granted = true), (c.until = 0);
  else if (!c.until) {
    if (w.tick >= c.again) c.until = w.tick + R.ask * TICK_HZ;
  } else if (w.tick >= c.until) {
    c.until = 0;
    c.again = w.tick + R.again * TICK_HZ;
  }
  return false;
}

/** The side `p` is being asked about, and hasn't answered yet: the first, by team; null when none. */
export function askedOf(w: World, p: number): Concede | null {
  let first: Concede | null = null;
  for (const c of w.concedes ?? []) if (c.until > w.tick && !c.yes.includes(p) && !c.no.includes(p) && judgesOf(w, c.team).includes(p) && (!first || c.team < first.team)) first = c;
  return first;
}

/** A player's answer. A no stands for the rest of the match; the bots act on a yes at their next think. */
export function answerConcede(w: World, p: number, team: number, ok: boolean): boolean {
  const c = w.concedes?.find((o) => o.team === team);
  if (!c || c.until <= w.tick || c.yes.includes(p) || c.no.includes(p) || !judgesOf(w, team).includes(p)) return false;
  (ok ? c.yes : c.no).push(p);
  return true;
}
