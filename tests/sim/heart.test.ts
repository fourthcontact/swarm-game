import { describe, expect, it } from 'vitest';
import { Kind, NEUTRAL, TICK_HZ, UNIT_STATS } from '../../src/sim/constants';
import { resolveDamage, updateCombat } from '../../src/sim/combat';
import { HEART, heartSlot, heartWard, shieldedHeart, standingNests } from '../../src/sim/modes/heart';
import { step } from '../../src/sim/step';
import type { World } from '../../src/sim/world';
import { runTicks } from '../helpers';
import { arena, units } from './heartArena';

describe("the Bloom's heart", () => {
  it('roots near the centre, scales with strength and wakes the nearest neutral nests', () => {
    const w = arena('heart', 10);
    const h = w.heart!;
    expect(Math.abs(h.x - 600)).toBeLessThan(150);
    expect(h.maxHp).toBeCloseTo(HEART.hp * (1 + HEART.hpPerStrength * 10));
    expect(h.nests).toEqual([0, 1]);
    // A crowd shoving at it doesn't move it.
    units(w, 0, Kind.Tank, 24, h.x - 30, h.y - 30);
    for (let t = 0; t < 3 * TICK_HZ; t++) step(w, []);
    const s = heartSlot(w);
    expect([w.x[s], w.y[s]]).toEqual([h.x, h.y]);
  });

  it('takes no damage while any Bloom nest the Bloom holds still stands (#252)', () => {
    const w = arena();
    const s = heartSlot(w);
    expect(standingNests(w)).toBe(2);
    expect(heartWard(w)).toBe(0);
    const hp = w.hp[s];
    w.dmg[s] = 100;
    resolveDamage(w);
    expect(w.hp[s]).toBe(hp);
    // One down, one standing: still shielded.
    w.nests[0].owner = 0;
    expect(heartWard(w)).toBe(0);
    w.dmg[s] = 100;
    resolveDamage(w);
    expect(w.hp[s]).toBe(hp);
    // Every ward down: full damage.
    w.nests[1].owner = 0;
    expect(heartWard(w)).toBe(1);
    w.dmg[s] = 100;
    resolveDamage(w);
    expect(hp - w.hp[s]).toBeCloseTo(100);
    w.nests[1].owner = NEUTRAL;
    // A nest the players took stays lost to the Bloom, even if it goes wild again.
    step(w, []);
    w.nests[0].owner = NEUTRAL;
    expect(standingNests(w)).toBe(1);
  });

  it('only wakes nests you can walk to from it (#252)', () => {
    // A closed ring of wall round the west nest: with the ward gate, a ward
    // nobody can reach would leave the heart unhurtable for good.
    const ring = [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]].map(([a, b, c, d]) => ({ x1: 400 + a * 70, y1: 450 + b * 70, x2: 400 + c * 70, y2: 450 + d * 70, r: 12 }));
    const w = arena('heart', 0, { walls: ring, fields: [], crystals: [] });
    expect(w.heart!.nests).toEqual([1]);
  });

  it("units don't fire at it while it's shielded, and do once every ward falls (#252)", () => {
    const w = arena();
    const h = w.heart!, s = heartSlot(w);
    expect(shieldedHeart(w)).toBe(s);
    const mine = units(w, 0, Kind.Dot, 8, h.x - 40, h.y);
    step(w, []);
    for (const u of mine) if (w.alive[u]) expect(w.tgt[u]).not.toBe(s);
    for (const id of h.nests) w.nests[id].owner = 0;
    expect(shieldedHeart(w)).toBe(-1);
    updateCombat(w);
    expect(mine.some((u) => w.alive[u] && w.tgt[u] === s)).toBe(true);
  });

  it('telegraphs its pulse, which hits what is inside its ring and nothing else', () => {
    const w = arena();
    const h = w.heart!;
    const inside = units(w, 0, Kind.Tank, 4, h.x + 90, h.y);
    const outside = units(w, 1, Kind.Tank, 4, h.x - 560, h.y + 300);
    const fx: string[] = [];
    runTicks(w, (HEART.pulseEvery[0] + 2) * TICK_HZ, {
      each: (w) => {
        for (const e of w.fx) fx.push(e.type);
        return fx.includes('heartPulse');
      },
    });
    expect(fx.indexOf('heartWindup')).toBeGreaterThanOrEqual(0);
    expect(fx.indexOf('heartWindup')).toBeLessThan(fx.indexOf('heartPulse'));
    const full = UNIT_STATS[Kind.Tank].hp;
    for (const i of inside) expect(w.hp[i]).toBeLessThan(full);
    for (const i of outside) expect(w.hp[i]).toBe(full);
  });

  it('rages at two thirds and one third of its health, and its swarms rally to it', () => {
    const w = arena();
    const s = heartSlot(w);
    const h = w.heart!;
    w.hp[s] = h.maxHp * 0.6;
    step(w, []);
    expect(h.phase).toBe(1);
    expect(w.fx.some((e) => e.type === 'heartPhase')).toBe(true);
    expect(h.recall).toBeGreaterThan(w.tick);
    expect(w.events!.swarms.length).toBeGreaterThan(0);
    w.hp[s] = h.maxHp * 0.3;
    step(w, []);
    expect(h.phase).toBe(2);
  });

  it('regrows when left alone, but never past a phase it lost', () => {
    const w = arena();
    const s = heartSlot(w);
    const h = w.heart!;
    w.hp[s] = h.maxHp * 0.5;
    for (let t = 0; t < 90 * TICK_HZ; t++) step(w, []);
    expect(w.hp[s]).toBeGreaterThan(h.maxHp * 0.5);
    expect(w.hp[s]).toBeLessThanOrEqual(h.maxHp * (2 / 3) + 1e-6);
  });

  it("stray hits on a shielded heart don't stop it regrowing; real hits do (#252)", () => {
    const w = arena();
    const s = heartSlot(w), h = w.heart!;
    w.hp[s] = h.maxHp * 0.5;
    const before = h.threat;
    step(w, []);
    w.dmg[s] = 5;
    resolveDamage(w);
    expect(h.threat).toBe(before);
    for (const id of h.nests) w.nests[id].owner = 0;
    w.dmg[s] = 5;
    resolveDamage(w);
    expect(h.threat).toBe(w.tick);
  });

  // The wards fall first: while one stands, the heart can't be hurt (#252).
  const kill = (w: World, by: number) => {
    for (const id of w.heart!.nests) w.nests[id].owner = by;
    const s = heartSlot(w);
    w.hp[s] = 1;
    w.dmg[s] = 1e6;
    w.lastHit[s] = by;
    resolveDamage(w);
  };

  it("under the 'heart' rule, a human's killing blow wins the match", () => {
    const w = arena('heart');
    kill(w, 0);
    expect(w.over).toBe(true);
    expect(w.winnerTeam).toBe(w.teamOf[0]);
    expect(w.winReason).toBe('heart');
  });

  it("if a rival kills it, or under 'heart+rivals', the players fight it out", () => {
    for (const [rule, by] of [['heart', 1], ['heart+rivals', 0]] as const) {
      const w = arena(rule);
      units(w, 0, Kind.Dot, 5, 100, 100);
      units(w, 1, Kind.Dot, 5, 1100, 800);
      kill(w, by);
      expect(w.heart!.slain).toBe(true);
      expect(w.over).toBe(false);
      for (let t = 0; t < 30; t++) step(w, []);
      expect(w.over).toBe(false);
    }
  });

  it('while it lives, wiping out the rivals is not a win', () => {
    const w = arena();
    units(w, 0, Kind.Dot, 5, 100, 100);
    w.nests[3].owner = -1;
    for (let t = 0; t < 30; t++) step(w, []);
    expect(w.factions[1].eliminated).toBe(true);
    expect(w.over).toBe(false);
  });
});

// The proxy marching on the wards is in proxy.test.ts; the finale matches are in
// heart-finale.test.ts and heart-finale-strong.test.ts.
