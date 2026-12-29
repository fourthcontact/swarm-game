// Map objectives (#344): units holding a crystal or a drop, squads sent for
// crystals, supply drops and a weakened Colossus, and a warlord's citadel guard.
import { ENERGY, MAP_GATE, NEUTRAL, UNIT_STATS } from '../../constants';
import { dropR } from '../../events';
import { sizeOf } from '../../rules';
import { wallsBot } from '../../playtest';
import { queryRadius } from '../../spatial';
import { WILD_COLOSSUS, type World } from '../../world';
import { CITADEL_BOT, CRYSTAL, EVENT_BOT, OPENING, WARP_BOT } from './config';
import { scratch, type ThinkCtx } from './context';
import type { Bot } from './index';

/** Units holding a crystal or taking a drop for us stay put (unless needed for defense above). */
export function keepHolders(w: World, t: ThinkCtx): void {
  const { me, idle, used } = t;
  const holds = w.crystals.filter((c) => c.holder === me).map((c) => ({ x: c.x, y: c.y, r: c.r }));
  if (w.events) for (const d of w.events.drops) if (d.lands <= w.tick) holds.push({ x: d.x, y: d.y, r: dropR(w) });
  for (const c of holds) {
    let kept = 0;
    for (const s of idle) {
      if (kept >= CRYSTAL.guard || used.has(s)) continue;
      if ((w.x[s] - c.x) ** 2 + (w.y[s] - c.y) ** 2 <= c.r * c.r) {
        used.add(s);
        kept++;
      }
    }
  }
}

/**
 * 2b) Map objectives: crystals nobody on our team holds, supply drops
 * (worth more, and every personality wants them), and a weakened Colossus.
 */
export function takeObjective(b: Bot, w: World, t: ThinkCtx): void {
  const { me, myTeam, idle, mine, used, take, hx, hy, opening, reserve } = t;
  const objectives: { x: number; y: number; r: number; value: number; trip: number; min: number }[] = [];
  // Not in the opening: dots spent holding a crystal delay the first
  // expansions (Easy bots don't plan their opening).
  // Not for energy it has no room for: small armies bled out over crystals with a full bank (#456).
  const full = w.factions[me].energy >= Math.min(b.d.dumpAt, ENERGY.max);
  if (!full && (!opening || mine.length >= OPENING.crystalNests || b.d.openReserve >= 1) && b.rng.next() < 0.6 * b.p.crystal) {
    for (const c of w.crystals) {
      if (c.holder < 0 || w.teamOf[c.holder] !== myTeam) objectives.push({ x: c.x, y: c.y, r: c.r, value: 1, trip: CRYSTAL.maxTrip, min: CRYSTAL.guard });
    }
  }
  // Map gates (#408): an end the team doesn't hold is worth taking. Not in the opening.
  if (!opening) {
    for (const g of w.gates) {
      if (!g.fixed) continue;
      for (let e = 0; e < 2; e++) {
        const h = g.hold![e];
        if (h >= 0 && w.teamOf[h] === myTeam) continue;
        // Aim beside the end, on the side toward home: in its zone, so the squad takes it, but off its ring,
        // as an order onto the ring goes through once the end is ours.
        const x = e ? g.bx : g.ax, y = e ? g.by : g.ay, d = Math.sqrt((hx - x) ** 2 + (hy - y) ** 2) || 1, size = sizeOf(w, 'warp'), off = ((MAP_GATE.ring + MAP_GATE.zone) / 2) * size;
        objectives.push({ x: x + ((hx - x) / d) * off, y: y + ((hy - y) / d) * off, r: MAP_GATE.zone * size, value: WARP_BOT.gateValue, trip: WARP_BOT.gateTrip, min: WARP_BOT.gateSquad });
      }
    }
  }
  const ev = w.events;
  if (ev) {
    // Drops are a comeback tool: the biggest army only gets energy from
    // them, so it cares less; players who are behind want them badly.
    let top = 0;
    for (let f = 0; f < NEUTRAL; f++) if (w.factions[f].active && !w.factions[f].eliminated) top = Math.max(top, w.unitCount[f]);
    const behind = 1 - w.unitCount[me] / Math.max(1, top);
    const isLeader = w.unitCount[me] >= top;
    const dropValue = isLeader ? EVENT_BOT.leaderDropValue : EVENT_BOT.dropValue * (1 + 2 * behind);
    const dropTrip = isLeader ? EVENT_BOT.leaderDropTrip : EVENT_BOT.dropTrip;
    for (const d of ev.drops) {
      // Head out during the telegraph so we arrive as it lands.
      if (d.lands - w.tick < EVENT_BOT.dropLead) objectives.push({ x: d.x, y: d.y, r: dropR(w), value: dropValue, trip: dropTrip, min: EVENT_BOT.dropSquad });
    }
    for (const c of ev.colossi) {
      const s = w.uidToSlot.get(c.uid);
      if (s === undefined) continue;
      // Finish a giant others have worn down; leave a fresh one alone.
      const frac = w.hp[s] / c.maxHp;
      if (frac < EVENT_BOT.colossusFinish * b.p.colossus) {
        objectives.push({ x: w.x[s], y: w.y[s], r: 40, value: EVENT_BOT.colossusValue, trip: EVENT_BOT.colossusTrip, min: Math.ceil(w.hp[s] / 25) + 8 });
      }
    }
  }
  if (objectives.length > 0 && mine.length > 0) {
    let pick = -1, pickScore = 0, pickNeed = 0;
    for (let k = 0; k < objectives.length; k++) {
      const o = objectives[k];
      const d = w.terrain.pathDist(hx, hy, o.x, o.y, w.tick);
      if (d > o.trip) continue;
      // Not through an enemy wall (#534): a squad sized for a crystal only feeds the wall.
      if (w.walls?.length && wallsBot().walled(w, me, o.x, o.y, hx, hy)) continue;
      queryRadius(w, o.x, o.y, o.r + 60, scratch);
      let h = 0, f = 0;
      for (const s of scratch) {
        if (w.wild[s] === WILD_COLOSSUS) continue; // its own toughness is in o.min
        const wt = UNIT_STATS[w.kind[s]].weight;
        if (w.teamOf[w.owner[s]] === myTeam) f += wt;
        else h += wt;
      }
      if (f >= o.min) continue; // already on it
      const score = o.value / (1 + d / 300) / (1 + h * 0.3);
      if (score > pickScore) {
        pickScore = score;
        pick = k;
        pickNeed = h * b.d.margin * 1.2 + o.min;
      }
    }
    const spare = idle.length - used.size - reserve;
    if (pick >= 0 && spare >= pickNeed + 4) {
      const o = objectives[pick];
      const squad = take(o.x, o.y, pickNeed, 1e9);
      if (squad.length) b.issue(w, { t: 'move', p: me, units: squad.map((s) => w.uid[s]), x: o.x, y: o.y, nest: -1 });
    }
  }
}

/** A warlord keeps its citadel's guard home. */
export function guardCitadel(w: World, t: ThinkCtx): void {
  const { idle, used, send, cit, guard } = t;
  if (cit && guard > 0) {
    const d2 = (s: number) => (w.x[s] - cit.x) ** 2 + (w.y[s] - cit.y) ** 2;
    const home = idle.filter((s) => d2(s) <= CITADEL_BOT.near ** 2).length;
    const away = idle.filter((s) => !used.has(s) && d2(s) > CITADEL_BOT.near ** 2).sort((a, b) => d2(a) - d2(b) || a - b);
    const back = away.slice(0, Math.max(0, guard - home));
    for (const s of back) used.add(s);
    send(back, cit);
  }
}
