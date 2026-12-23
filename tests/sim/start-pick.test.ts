import { describe, expect, it } from 'vitest';
import { createWorld, mapParamsOf, type MatchSetup } from '../../src/sim/setup';
import { generateMap } from '../../src/sim/mapgen';
import { step } from '../../src/sim/step';
import { applyCommand } from '../../src/sim/commands';
import { fullHash, restoreWorld, snapshotWorld } from '../../src/sim/snapshot';
import { Kind, NEST_RADIUS, NestType, OPENING_TICKS, START_PICK, TICK_HZ, UNIT_STATS } from '../../src/sim/constants';
import { startNest } from '../../src/sim/starts';
import { ruleset } from '../../src/sim/rules';
import { botMatch } from '../helpers';

/** One human (faction 0) and three bots, with an opening. */
const match = (seed: number, startPick?: boolean): MatchSetup => {
  const s = botMatch(seed);
  s.players[0] = { faction: 0, team: 0, human: true };
  return { ...s, opening: OPENING_TICKS, ...(startPick ? { rules: ruleset('tactical') } : {}) };
};

const run = (w: ReturnType<typeof createWorld>, ticks: number, cmds: (t: number) => Parameters<typeof step>[1] = () => []) => {
  for (let t = 0; t < ticks; t++) step(w, cmds(w.tick + 1));
};

/** Choose your start (#514). */
describe('start pick', () => {
  it('off, a match plays exactly as before and a pick does nothing', () => {
    const a = createWorld(match(3)), b = createWorld(match(3));
    expect(a.startUntil).toBe(0);
    run(a, OPENING_TICKS + 5 * TICK_HZ);
    run(b, OPENING_TICKS + 5 * TICK_HZ, (t) => (t === 2 || t === OPENING_TICKS + 2 ? [{ t: 'start', p: 0, type: NestType.Forge }] : []));
    expect(fullHash(b)).toBe(fullHash(a));
    expect(startNest(b, 0)!.type).toBe(NestType.Hive);
    expect(applyCommand(b, { t: 'start', p: 0, type: NestType.Forge })).toBe('locked');
  });

  it('a pick in the opening retypes your start, and it spawns its own kind after GO', () => {
    const w = createWorld(match(4, true));
    expect(w.startUntil).toBe(OPENING_TICKS + START_PICK.secs * TICK_HZ);
    run(w, 3, (t) => (t === 2 ? [{ t: 'start', p: 0, type: NestType.Forge }] : []));
    const n = startNest(w, 0)!;
    expect(n.type).toBe(NestType.Forge);
    expect(n.r).toBe(NEST_RADIUS[NestType.Forge]);
    expect(n.capital).toBe(true);
    // the starting army stays Swarmers; new dots are Shields
    const kinds = () => {
      const c = [0, 0, 0, 0, 0];
      for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === 0) c[w.kind[i]]++;
      return c;
    };
    expect(kinds()[Kind.Tank]).toBe(0);
    run(w, OPENING_TICKS + 20 * TICK_HZ);
    expect(kinds()[Kind.Tank]).toBeGreaterThan(0);
  });

  it('with the retype rule (#534), a pick also turns the starting dots into the picked kind', () => {
    const w = createWorld({ ...match(4, true), rules: { ...ruleset('tactical'), retype: true } });
    const kinds = () => {
      const c = [0, 0, 0, 0, 0];
      for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === 0) c[w.kind[i]]++;
      return c;
    };
    const army = kinds()[Kind.Dot];
    expect(army).toBeGreaterThan(0);
    expect(applyCommand(w, { t: 'start', p: 0, type: NestType.Forge })).toBeNull();
    expect(kinds()[Kind.Tank]).toBe(army);
    expect(kinds()[Kind.Dot]).toBe(0);
    for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === 0) expect(w.hp[i]).toBe(UNIT_STATS[Kind.Tank].hp);
    // a change of mind converts them again
    expect(applyCommand(w, { t: 'start', p: 0, type: NestType.Swift })).toBeNull();
    expect(kinds()[Kind.Swift]).toBe(army);
  });

  it('you can change your mind in the window, not after it; Spire and locked types are refused', () => {
    const w = createWorld(match(5, true));
    run(w, OPENING_TICKS + TICK_HZ);
    expect(applyCommand(w, { t: 'start', p: 0, type: NestType.Swift })).toBeNull();
    expect(applyCommand(w, { t: 'start', p: 0, type: NestType.Swift })).toBe('needless');
    expect(applyCommand(w, { t: 'start', p: 0, type: NestType.Spire })).toBe('target');
    expect(applyCommand(w, { t: 'start', p: 0, type: NestType.Bastion })).toBe('target');
    expect(applyCommand(w, { t: 'start', p: 0, type: NestType.Hive })).toBeNull();
    w.factions[0].nestTypes &= ~(1 << NestType.Forge);
    expect(applyCommand(w, { t: 'start', p: 0, type: NestType.Forge })).toBe('target');
    run(w, w.startUntil - w.tick + 1);
    expect(applyCommand(w, { t: 'start', p: 0, type: NestType.Swift })).toBe('locked');
    expect(startNest(w, 0)!.type).toBe(NestType.Hive);
  });

  it('bots pick at GO, among the types on offer, the same way every time', () => {
    const types = (seed: number) => {
      const w = createWorld(match(seed, true));
      run(w, OPENING_TICKS + 2);
      return [1, 2, 3].map((f) => startNest(w, f)!.type);
    };
    const all = [10, 11, 12, 13, 14, 15].flatMap(types);
    for (const t of all) expect(START_PICK.types).toContain(t);
    expect(new Set(all).size).toBe(START_PICK.types.length);
    expect(types(12)).toEqual(types(12));
  });

  it('a snapshot in the window restores with picks still open', () => {
    const setup = match(6, true);
    const w = createWorld(setup);
    run(w, OPENING_TICKS + 2, (t) => (t === 1 ? [{ t: 'start', p: 0, type: NestType.Forge }] : []));
    const r = restoreWorld(setup, snapshotWorld(w));
    expect(fullHash(r)).toBe(fullHash(w));
    expect(r.startUntil).toBe(w.startUntil);
    expect(startNest(r, 0)!.type).toBe(NestType.Forge);
    for (const x of [w, r]) run(x, 3 * TICK_HZ, (t) => (t === OPENING_TICKS + 30 ? [{ t: 'start', p: 0, type: NestType.Swift }] : []));
    expect(fullHash(r)).toBe(fullHash(w));
  });

  it('hand-made maps (the tutorial) never have picks', () => {
    const s = match(7, true);
    const w = createWorld({ ...s, map: generateMap(mapParamsOf(s)) });
    expect(w.startUntil).toBe(0);
  });
});
