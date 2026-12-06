import { describe, expect, it } from 'vitest';
import { parseRoom, roomCode } from '../../src/app/room/storage';
import { netLog, StepTimer } from '../../src/app/dev/netdebug';
import { MISSIONS } from '../../src/game/tutorial/missions';
import { nextMission } from '../../src/game/tutorial/progress';

// Helpers that left main.ts for src/app/ (#328).
describe('room links', () => {
  it('roomCode draws from the room alphabet, at the asked length', () => {
    const c = roomCode(16);
    expect(c).toMatch(/^[a-km-np-z2-9]{16}$/);
  });
  it('parseRoom finds #room=<id>.<secret> anywhere in a link', () => {
    expect(parseRoom('  https://x.test/?debug#room=abcdef.12345678 ')).toEqual({ id: 'abcdef', secret: '12345678' });
    expect(parseRoom('#room=abc.12345678')).toBeNull(); // id too short
    expect(parseRoom('no room here')).toBeNull();
  });
  it('a generated link parses back', () => {
    const id = roomCode(10), secret = roomCode(16);
    expect(parseRoom(`#room=${id}.${secret}`)).toEqual({ id, secret });
  });
});

describe('StepTimer', () => {
  it('counts a gap per new tick, and only while on', () => {
    const t = new StepTimer();
    t.on = false;
    t.record(0);
    t.record(1);
    expect(t.take().steps).toBe(0);
    t.on = true;
    t.record(2);
    t.record(2); // same tick: no step
    t.record(3);
    t.record(4);
    const g = t.take();
    expect(g.steps).toBe(2);
    expect(g.max).toBeGreaterThanOrEqual(g.p95);
    expect(t.take().steps).toBe(0); // taking clears
  });
});

describe('netLog', () => {
  it('says where finding the host stands', () => {
    expect(netLog(null, null)).toBe('(multiplayer never loaded)\nnow: not in a room');
    expect(netLog({ lobby: null }, { netLog: () => 'log' })).toBe('log\nnow: hosting');
    expect(netLog({ lobby: { debug: () => 'seeking' } }, { netLog: () => 'log' })).toBe('log\nnow: seeking');
  });
});

// Tutorial progress, split from the mission scripts (#329).
describe('tutorial progress', () => {
  const p = (done: string[], graduated = false) => ({ done, graduated, offered: true });
  it('nextMission is the first mission not done, or 0 once all are', () => {
    expect(nextMission(p([]))).toBe(0);
    expect(nextMission(p([MISSIONS[0].id, MISSIONS[1].id]))).toBe(2);
    expect(nextMission(p([MISSIONS[0].id, MISSIONS[2].id]))).toBe(1);
    expect(nextMission(p(MISSIONS.map((m) => m.id)))).toBe(0);
  });
});
