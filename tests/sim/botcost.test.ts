import { describe, expect, it } from 'vitest';
import { BEGINNER, CROWD, DIFFICULTY, crowdPressure, turnOwner } from '../../src/sim/ai/bot';
import { NEUTRAL, TICK_HZ } from '../../src/sim/constants';
import { createWorld, type MatchSetup } from '../../src/sim/setup';
import { step } from '../../src/sim/step';
import { orderX, orderY, type World } from '../../src/sim/world';
import { botMatch } from '../helpers';

// #315: cheaper bot thinking, same answers. Each fast path is checked against
// the plain version it replaced.

/** The old pressure count: every unit against every nest. */
function slowPressure(w: World, myTeam: number): Float64Array {
  const pressure = new Float64Array(NEUTRAL + 1);
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i]) continue;
    const o = w.owner[i];
    if (o === NEUTRAL || w.teamOf[o] === myTeam) continue;
    for (const n of w.nests) {
      if (n.owner < 0 || n.owner === NEUTRAL || n.owner === o || w.teamOf[n.owner] === w.teamOf[o]) continue;
      // the point the order is for, not the formation lane the dot walks to (#505)
      if ((orderX(w, i) - n.x) ** 2 + (orderY(w, i) - n.y) ** 2 <= (n.r + CROWD.near) ** 2) {
        pressure[n.owner]++;
        break;
      }
    }
  }
  return pressure;
}

/** The old turn replay: from cycle 0 on every call. */
function slowOwner(w: World, k: number): number {
  const g = DIFFICULTY[BEGINNER].gentle!;
  const all = w.bots.filter((b) => b.gentleFacing(w)).map((b) => b.faction);
  if (!all.length) return -1;
  let at = -1;
  for (let c = 0; c <= k; c++) {
    const start = g.grace + c * (g.turn + g.rest);
    let next = -1;
    for (let j = 1; j <= all.length; j++) {
      const fa = w.factions[all[(at + j + all.length) % all.length]];
      if (!fa.eliminated || fa.eliminatedTick > start) {
        next = (at + j + all.length) % all.length;
        break;
      }
    }
    if (next < 0) return -1;
    at = next;
  }
  return all[at];
}

const beginners = (): MatchSetup => ({
  seed: 11,
  size: 'medium',
  players: Array.from({ length: 4 }, (_, f) => (f === 0 ? { faction: 0, team: 0, human: true } : { faction: f, team: f, human: false, bot: { difficulty: BEGINNER, personality: 'rusher' as const } })),
});

describe('bot think cost (#315)', () => {
  it('counts crowd pressure like the all-pairs scan, through an FFA', () => {
    const w = createWorld(botMatch(3, 5));
    let checked = 0;
    for (let s = 0; s < 6 && !w.over; s++) {
      for (let t = 0; t < 30 * TICK_HZ && !w.over; t++) step(w, []);
      for (let team = 0; team < 5; team++) expect(Array.from(crowdPressure(w, team))).toEqual(Array.from(slowPressure(w, team)));
      checked += slowPressure(w, 0).reduce((a, b) => a + b, 0);
    }
    // the bots did attack each other, so the counts weren't all zero
    expect(checked).toBeGreaterThan(0);
  });

  it('counts order points just inside and outside a nest edge, and off the map', () => {
    const w = createWorld(botMatch(3, 5));
    for (let t = 0; t < 20 * TICK_HZ; t++) step(w, []);
    const n = w.nests.find((m) => m.owner === 1)!;
    const reach = n.r + CROWD.near;
    const units = [...Array(w.n).keys()].filter((i) => w.alive[i] && w.owner[i] !== 1 && w.owner[i] !== NEUTRAL);
    const spots: [number, number][] = [[n.x + reach, n.y], [n.x + reach + 1e-9, n.y], [n.x, n.y - reach], [-50, -50], [w.width + 500, n.y]];
    units.forEach((i, k) => ([w.ox[i], w.oy[i]] = spots[k % spots.length]));
    for (let team = 0; team < 5; team++) expect(Array.from(crowdPressure(w, team))).toEqual(Array.from(slowPressure(w, team)));
  });

  it('gives the same turn owner as a full replay, in any call order and across eliminations', () => {
    const w = createWorld(beginners());
    const g = DIFFICULTY[BEGINNER].gentle!;
    const ks = [0, 1, 2, 7, 7, 30, 4, 31, 60, 3];
    const same = () => {
      for (const k of ks) expect(turnOwner(w, g, k, 1)).toBe(slowOwner(w, k));
    };
    same();
    w.factions[2].eliminated = true;
    w.factions[2].eliminatedTick = g.grace + 5 * (g.turn + g.rest) + 3;
    same();
    w.factions[3].eliminated = true;
    w.factions[3].eliminatedTick = g.grace + 2 * (g.turn + g.rest);
    same();
    w.factions[1].eliminated = true;
    w.factions[1].eliminatedTick = 0;
    same();
    expect(turnOwner(w, g, 60, 1)).toBe(-1);
  });
});
