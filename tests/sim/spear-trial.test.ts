import { afterEach, describe, expect, it } from 'vitest';
import { applySpears } from '../../src/app/dev/spears';
import { Kind, TICK_HZ } from '../../src/sim/constants';
import { PACE } from '../../src/sim/pace';
import '../../src/sim/playtestLoad';
import { ruleset, type Rules } from '../../src/sim/rules';
import { snapshotWorld } from '../../src/sim/snapshot';
import { spawnUnit, type World } from '../../src/sim/world';
import { arena, runTicks } from '../helpers';

// The Spear proposals (PACE.trial, #456): off by default, and only at the slower pace.
const DEFAULTS = structuredClone(PACE.trial);
const TURN = { ...PACE.spear };
afterEach(() => (void Object.assign(PACE.trial, structuredClone(DEFAULTS)), void Object.assign(PACE.spear, TURN)));

const SLOW: Rules = { ...ruleset('tactical'), pace: true, small: true };

function field(rules = SLOW): World {
  const w = arena(5, 900, 600);
  w.rules = { ...rules };
  return w;
}

/** A Spear against a Shield 35 px off, both holding: the Shield's health after `ticks`. */
function shot(ticks: number, rules = SLOW): { hp: number; w: World } {
  const w = field(rules);
  spawnUnit(w, 0, Kind.Lancer, 300, 300, 300, 300, 20);
  const t = spawnUnit(w, 1, Kind.Tank, 335, 300, 335, 300, 4);
  runTicks(w, ticks);
  return { hp: w.hp[t], w };
}

/** How far a dot of `kind` gets in half a second toward (or, `away`, from) a Shield it sees but can't hit. */
function run(kind: number, away = false): number {
  const w = field();
  const s = spawnUnit(w, 0, kind, 300, 300, away ? 100 : 500, 300, 4);
  const range = kind === Kind.Lancer ? 60 : 33;
  spawnUnit(w, 1, Kind.Tank, 300 + range, 300, 300 + range, 300, 4);
  runTicks(w, TICK_HZ / 2);
  return Math.abs(w.x[s] - 300);
}

describe('Spear proposals (#456)', () => {
  it('are off by default, and save nothing', () => {
    expect(PACE.trial).toEqual({ charge: { speed: 0, kinds: [1, 0, 0, 1] }, dps: 1, splash: 1, fade: 1, aim: 0, aimLate: -1 });
    expect(snapshotWorld(shot(10).w).arrays.some(([k]) => k === 'aim')).toBe(false);
  });

  it('fire: Spears deal that share of their damage, at the slower pace only', () => {
    const rush = ruleset('rush');
    const before = 34 - shot(30).hp, asRush = shot(30, rush).hp;
    applySpears('fire:0.85');
    expect(34 - shot(30).hp).toBeCloseTo(before * 0.85, 6);
    expect(shot(30, rush).hp).toBe(asRush);
  });

  it('aim: the first shot waits, later ones do not, and a snapshot carries it', () => {
    applySpears('aim:0.5');
    const early = shot(10);
    expect(early.hp).toBe(34);
    expect(snapshotWorld(early.w).arrays.some(([k]) => k === 'aim')).toBe(true);
    const a = shot(20).hp, b = shot(21).hp, c = shot(22).hp;
    expect(a).toBeLessThan(34);
    expect(b - c).toBeCloseTo(a - b, 6);
  });

  it('turn: on at the slower pace, and nothing is kept without it', () => {
    expect(PACE.spear).toEqual({ turn: 90, front: 8 });
    const kept = (w: World) => snapshotWorld(w).arrays.some(([k]) => k === 'dirX');
    expect(kept(shot(10).w)).toBe(true);
    expect(kept(shot(10, ruleset('rush')).w)).toBe(false);
    expect(kept(shot(10, ruleset('tactical')).w)).toBe(false);
  });

  it('turn: a Spear facing away turns before it shoots, one facing the enemy shoots at once', () => {
    applySpears('turn:180,front:20');
    const facing = (x: number, y: number, ticks: number) => {
      const w = field();
      const s = spawnUnit(w, 0, Kind.Lancer, 300, 300, 300, 300, 20), t = spawnUnit(w, 1, Kind.Tank, 335, 300, 335, 300, 4);
      w.dirX[s] = x;
      w.dirY[s] = y;
      runTicks(w, ticks);
      return { hp: w.hp[t], dir: [w.dirX[s], w.dirY[s]], w };
    };
    expect(facing(1, 0, 2).hp).toBeLessThan(34);
    // Straight behind, with a 20 degree front: 160 degrees at 180 a second is 0.89 s.
    const half = facing(-1, 0, TICK_HZ / 2);
    expect(half.hp).toBe(34);
    expect(Math.abs(half.dir[1])).toBeGreaterThan(0.98);
    expect(facing(-1, 0, Math.floor(TICK_HZ * 0.85)).hp).toBe(34);
    expect(facing(-1, 0, TICK_HZ).hp).toBeLessThan(34);
    expect(snapshotWorld(half.w).arrays.some(([k]) => k === 'dirX')).toBe(true);
  });

  it('turn: a Spear faces the way it walks', () => {
    applySpears('turn:180');
    const w = field();
    const s = spawnUnit(w, 0, Kind.Lancer, 300, 300, 300, 500, 4);
    runTicks(w, TICK_HZ);
    expect(w.dirY[s]).toBeGreaterThan(0.95);
  });

  it('charge: dots run at an enemy they see, not away from one, and Spears never do', () => {
    const swarm = run(Kind.Dot), flee = run(Kind.Dot, true), spear = run(Kind.Lancer);
    applySpears('charge:0.75');
    expect(run(Kind.Dot)).toBeGreaterThan(swarm * 1.2);
    expect(run(Kind.Dot, true)).toBe(flee);
    expect(run(Kind.Lancer)).toBe(spear);
  });

  it('the flag skips what it cannot read', () => {
    applySpears('fire:x,bogus:1,toString:2,splash:0.667');
    expect(PACE.trial).toEqual({ ...DEFAULTS, splash: 0.667 });
    applySpears(null);
    expect(PACE.trial.splash).toBe(0.667);
  });
});
