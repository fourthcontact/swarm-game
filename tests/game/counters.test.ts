import { describe, expect, it } from 'vitest';
import { advantage, edgeSide, enemyGroupAt, findArmies, hitClass, RING_PIPS, ringPips } from '../../src/game/view/counters';
import { Kind } from '../../src/sim/constants';
import { spawnUnit, type World } from '../../src/sim/world';
import { arena } from '../helpers';

// Counters you can see (#470): spark class, the advantage edge, composition rings.

function blob(w: World, owner: number, kind: number, x: number, y: number, n: number): void {
  for (let i = 0; i < n; i++) spawnUnit(w, owner, kind, x + (i % 4) * 6, y + Math.floor(i / 4) * 6, x, y, 0);
}

describe('hit class (#470)', () => {
  it('reads counters and weak hits off the damage table', () => {
    expect(hitClass(Kind.Lancer, Kind.Tank)).toBe(1); // Spears pierce Shields
    expect(hitClass(Kind.Tank, Kind.Dot)).toBe(1); // Shields stop Swarmers
    expect(hitClass(Kind.Dot, Kind.Lancer)).toBe(1); // Swarmers overrun Spears
    expect(hitClass(Kind.Dot, Kind.Tank)).toBe(-1);
    expect(hitClass(Kind.Dot, Kind.Dot)).toBe(0);
    expect(hitClass(Kind.Colossus, Kind.Dot)).toBe(0);
  });
});

describe('advantage edge (#470)', () => {
  it('is green when your mix counters theirs, red when it is countered, none when even', () => {
    const spears = [0, 0, 10, 0], shields = [0, 10, 0, 0], swarm = [10, 0, 0, 0];
    expect(edgeSide(advantage(spears, shields))).toBe(1);
    expect(edgeSide(advantage(shields, spears))).toBe(-1);
    expect(edgeSide(advantage(swarm, spears))).toBe(1);
    expect(edgeSide(advantage(swarm, swarm))).toBe(0);
    expect(advantage([0, 0, 0, 0], swarm)).toBe(1);
  });

  it('weighs the whole mix: a few counters in a big blob do not flip it', () => {
    // 20 Swarmers and 2 Spears into Shields: still a bad trade
    expect(edgeSide(advantage([20, 0, 2, 0], [0, 10, 0, 0]))).toBe(-1);
  });

  it('finds the enemy group under the cursor, and ignores your own dots', () => {
    const w = arena(3, 800, 400);
    blob(w, 1, Kind.Tank, 400, 200, 6);
    blob(w, 0, Kind.Dot, 410, 200, 6);
    const g = enemyGroupAt(w, 0, 405, 205, 40)!;
    expect(g.counts).toEqual([0, 6, 0, 0]);
    expect(g.r).toBeGreaterThan(0);
    expect(enemyGroupAt(w, 0, 100, 100, 40)).toBeNull();
  });
});

describe('composition ring (#470)', () => {
  it('splits the pips by share, kinds together, in kind order', () => {
    expect(ringPips([6, 0, 6, 0])).toEqual([0, 0, 0, 0, 0, 0, 2, 2, 2, 2, 2, 2]);
    expect(ringPips([0, 0, 0, 0])).toEqual([]);
  });

  it('always fills every pip and keeps a small minority visible', () => {
    const pips = ringPips([97, 1, 1, 1]);
    expect(pips).toHaveLength(RING_PIPS);
    expect(new Set(pips)).toEqual(new Set([0, 1, 2, 3]));
    expect(pips.filter((k) => k === 0)).toHaveLength(RING_PIPS - 3);
  });

  it('groups each owner\'s touching dots into an army, and skips stragglers', () => {
    const w = arena(4, 1200, 600);
    blob(w, 0, Kind.Dot, 200, 200, 10);
    blob(w, 0, Kind.Lancer, 230, 200, 4); // touches the first: same army
    blob(w, 1, Kind.Tank, 220, 210, 9); // same place, other owner: its own army
    blob(w, 0, Kind.Dot, 900, 400, 3); // too few to ring
    const armies = findArmies(w);
    expect(armies.map((a) => [a.owner, a.counts])).toEqual([
      [0, [10, 0, 4, 0]],
      [1, [0, 9, 0, 0]],
    ]);
    expect(armies[0].r).toBeGreaterThan(0);
  });
});
