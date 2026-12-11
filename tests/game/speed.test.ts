import { describe, expect, it } from 'vitest';
import { Recorder } from '../../src/game/replay/recording';
import { LocalSession, type Session } from '../../src/game/session';
import { applySpeed, gameSpeed, setGameSpeed, speedMark } from '../../src/game/speed';
import { worldHash } from '../../src/sim/hash';
import { TICK_HZ } from '../../src/sim/constants';
import type { MatchSetup } from '../../src/sim/setup';
import { stubStorage } from '../storage';

const SETUP: MatchSetup = {
  seed: 458,
  size: 'small',
  terrain: 'standard',
  events: 'normal',
  players: [
    { faction: 0, team: 0, human: true },
    { faction: 1, team: 1, human: false, bot: { difficulty: 1, personality: 'expander' } },
  ],
};

/** Drive a session with 60 fps frames for `secs` real seconds. */
function frames(s: Session, secs: number): void {
  for (let i = 0; i < secs * 60; i++) s.update(1 / 60);
}

describe('game speed (#458)', () => {
  it('is 1x when nothing was saved: saves from older builds, and no storage at all', () => {
    expect(gameSpeed()).toBe(1);
    const mem = stubStorage();
    // an older build's saves: other settings, no speed
    mem.set('swarm.setup', JSON.stringify({ size: 'large' }));
    mem.set('swarm.sideColors', '1');
    expect(gameSpeed()).toBe(1);
    mem.set('swarm.speed', '7');
    expect(gameSpeed()).toBe(1);
    mem.set('swarm.speed', 'fast');
    expect(gameSpeed()).toBe(1);
  });

  it('remembers a pick', () => {
    stubStorage();
    setGameSpeed(0.5);
    expect(gameSpeed()).toBe(0.5);
    setGameSpeed(0.75);
    expect(gameSpeed()).toBe(0.75);
    setGameSpeed(3);
    expect(gameSpeed()).toBe(0.75);
    setGameSpeed(1);
    expect(gameSpeed()).toBe(1);
  });

  it('keeps a pick for this page when storage is unavailable', () => {
    const g = globalThis as { localStorage?: unknown };
    const before = g.localStorage;
    g.localStorage = { getItem: () => null, setItem: () => { throw new Error('full'); }, removeItem: () => {} };
    try {
      setGameSpeed(0.75);
      expect(gameSpeed()).toBe(0.75);
    } finally {
      g.localStorage = before;
      setGameSpeed(1);
    }
  });

  it('slows a single-player session in real time', () => {
    stubStorage();
    setGameSpeed(0.5);
    const s = new LocalSession(SETUP);
    applySpeed(s);
    expect(s.speed).toBe(0.5);
    frames(s, 2);
    expect(s.world.tick).toBe(TICK_HZ);
    applySpeed(s, 1);
    frames(s, 2);
    expect(s.world.tick).toBe(3 * TICK_HZ);
  });

  it('leaves a networked session at its own pace', () => {
    stubStorage();
    setGameSpeed(0.5);
    const net = { net: true, speed: 1 } as Session;
    applySpeed(net);
    expect(net.speed).toBe(1);
    applySpeed(net, 0.75);
    expect(net.speed).toBe(1);
  });

  it('marks the clock only while a single-player match is slowed', () => {
    const s = new LocalSession(SETUP);
    expect(speedMark(s)).toBe('');
    applySpeed(s, 0.5);
    expect(speedMark(s)).toBe('0.5×');
    applySpeed(s, 0.75);
    expect(speedMark(s)).toBe('0.75×');
    applySpeed(s, 1);
    expect(speedMark(s)).toBe('');
    expect(speedMark({ net: true, speed: 0.5 } as Session)).toBe('');
  });

  it('is presentation only: the same ticks give the same world at any speed', () => {
    const run = (speed: number) => {
      const s = new LocalSession(SETUP);
      applySpeed(s, speed);
      while (s.world.tick < 20 * TICK_HZ) s.update(1 / 60);
      // the frame clock can overshoot by a step or two; compare at one tick
      return s.world.tick === 20 * TICK_HZ ? worldHash(s.world) : NaN;
    };
    const h = run(1);
    expect(h).not.toBeNaN();
    expect(run(0.5)).toBe(h);
    expect(run(0.75)).toBe(h);
  });

  it('notes speed changes in a recording, and nothing at 1x', () => {
    const s = new LocalSession(SETUP);
    const rec = new Recorder(SETUP, 0, { mobile: false, touch: false, w: 1280, h: 800 });
    rec.frame(s.world, null, s.speed);
    frames(s, 1);
    rec.frame(s.world, null, s.speed);
    expect(rec.trace.speed).toBeUndefined();
    applySpeed(s, 0.5);
    rec.frame(s.world, null, s.speed);
    frames(s, 2);
    rec.frame(s.world, null, s.speed);
    applySpeed(s, 1);
    rec.frame(s.world, null, s.speed);
    expect(rec.trace.speed).toEqual([[TICK_HZ, 0.5], [2 * TICK_HZ, 1]]);
  });
});
