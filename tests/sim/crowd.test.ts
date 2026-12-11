import { describe, expect, it } from 'vitest';
import { groupArrive } from '../../src/sim/commands';
import { Kind, NEUTRAL } from '../../src/sim/constants';
import { spawnUnit, type World } from '../../src/sim/world';
import { arena, nest, runTicks } from '../helpers';

// Big armies (#481): a group's arrive radius grows with its size, and units
// used to stop as soon as they were inside it, in a straight line. A big army
// ringed a nest without entering it, and stopped across a wall from a target
// just past a gap.

/** n Swarmers of faction 0 in a block whose left edge is at (x, y); their uids */
function army(w: World, n: number, x: number, y: number): number[] {
  const uids: number[] = [];
  const side = Math.ceil(Math.sqrt(n));
  for (let k = 0; k < n; k++) {
    const px = x + (k % side) * 7, py = y + Math.floor(k / side) * 7;
    uids.push(w.uid[spawnUnit(w, 0, Kind.Dot, px, py, px, py, 10)]);
  }
  return uids;
}

/** a field with a home nest for each side far off, so the match doesn't end */
function field(w: World): World {
  nest(w, 0, 100, 100, { spawnAcc: -1e9 });
  nest(w, 1, w.width - 100, w.height - 100, { spawnAcc: -1e9 });
  return w;
}

describe('big groups reach their order (#481)', () => {
  it('500 dots sent onto a neutral nest go into its ring and take it', () => {
    const w = field(arena(1, 2400, 2400));
    w.factions[NEUTRAL].active = true;
    const n = nest(w, NEUTRAL, 1200, 1200, { spawnAcc: -1e9 });
    const uids = army(w, 500, 500, 1100);
    runTicks(w, 40 * 30, { think: (w) => (w.tick === 1 ? [{ t: 'move', p: 0, units: uids, x: 0, y: 0, nest: n.id }] : []) });
    expect(n.owner).toBe(0);
    // ...and they stay in it: before the fix none were left inside
    const mine = new Set(uids);
    let inRing = 0;
    for (let i = 0; i < w.n; i++) if (w.alive[i] && mine.has(w.uid[i]) && Math.hypot(w.x[i] - n.x, w.y[i] - n.y) <= n.r) inRing++;
    expect(inRing).toBeGreaterThan(15);
  });

  it('600 dots cross a narrow gap to a target just past the wall', () => {
    // A wall at x = 800 with a 20px gap at y = 800.
    const walls = [
      { x1: 800, y1: 0, x2: 800, y2: 782, r: 8 },
      { x1: 800, y1: 818, x2: 800, y2: 1600, r: 8 },
    ];
    const w = field(arena(1, 1600, 1600, { walls, fields: [], crystals: [] }));
    const uids = army(w, 600, 500, 700);
    runTicks(w, 90 * 30, { think: (w) => (w.tick === 1 ? [{ t: 'move', p: 0, units: uids, x: 880, y: 800, nest: -1 }] : []) });
    let across = 0, walk = 0;
    for (let i = 0; i < w.n; i++) {
      if (!w.alive[i] || w.owner[i] !== 0) continue;
      if (w.x[i] > 810) across++;
      walk = Math.max(walk, w.terrain.walkDist(w.x[i], w.y[i], 880, 800, w.tick));
    }
    // Before the fix 48 crossed: the rest stopped within the group's radius in a straight line, across the
    // wall. Now the group packs out from the target, back through the gap if it must, and
    // every unit ends within its spread on foot.
    expect(across).toBeGreaterThan(150);
    expect(walk).toBeLessThan(groupArrive(600) + 8);
  });

  it('a lone dot still stops at its order point', () => {
    const w = field(arena(1, 1200, 1200));
    const [u] = army(w, 1, 300, 600);
    runTicks(w, 20 * 30, { think: (w) => (w.tick === 1 ? [{ t: 'move', p: 0, units: [u], x: 700, y: 600, nest: -1 }] : []) });
    const i = w.uidToSlot.get(u)!;
    expect(Math.hypot(w.x[i] - 700, w.y[i] - 600)).toBeLessThan(12);
    expect(w.settled[i]).toBe(1);
  });
});
