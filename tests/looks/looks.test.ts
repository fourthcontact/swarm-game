import { describe, expect, it } from 'vitest';
import type { AppContext } from '../../src/app/context';
import { LocalSession } from '../../src/game/session';
import { DYE_GROUND } from '../../src/looks/dye';
import { FIGHTS, fightSetup, seatBot } from '../../src/looks/fights';
import { groundShader } from '../../src/looks/ground';
import { Memory } from '../../src/looks/memory';
import { MORNING_GROUND } from '../../src/looks/morning';
import { Replay } from '../../src/looks/replay';
import { UNDERTAKERS_GROUND } from '../../src/looks/undertakers';
import { RIFT_STYLES, ROCK_STYLES, setRiftStyle, setRockStyle } from '../../src/render/rockStyle';
import '../../src/sim/playtestLoad';
import { DT } from '../../src/sim/constants';
import { worldHash } from '../../src/sim/hash';
import { createWorld } from '../../src/sim/setup';
import { botMatch, runTicks } from '../helpers';

describe('prototype looks (#456)', () => {
  it('watch a match without changing it', () => {
    const plain = createWorld(botMatch(3)), seen = createWorld(botMatch(3)), mem = new Memory();
    mem.start(seen);
    runTicks(plain, 2400);
    runTicks(seen, 2400, { each: (w) => void (mem.note(w), mem.step(w)) });
    expect(worldHash(seen)).toBe(worldHash(plain));
    expect(mem.dye.some((v) => v > 0)).toBe(true);
  });

  it('loop the last stretch exactly, orders and all, and give the live match back untouched', () => {
    const s = new LocalSession(fightSetup(FIGHTS[1]));
    seatBot(s.world, s.setup);
    const live = s.world, mem = new Memory(), at = new Map<number, number>();
    const replay = new Replay({ state: { game: { session: s, get world() { return s.world; } } } } as unknown as AppContext, mem, () => {});
    replay.frame();
    const mine = () => { for (let i = 0; i < live.n; i++) if (live.alive[i] && live.owner[i] === s.localSeat) return i; return -1; };
    for (let t = 1; t <= 900; t++) {
      if (t % 100 === 0 && mine() >= 0) s.issue({ type: 'move', faction: s.localSeat, units: [mine()], x: 300 + t, y: 400 } as never);
      s.update(DT * 1.0001);
      at.set(live.tick, worldHash(live));
      replay.frame();
    }
    expect(s.log.length).toBeGreaterThan(3);
    const end = live.tick, hash = worldHash(live);
    expect(replay.start()).toBe(true);
    let steps = 0;
    for (let t = 0; t < 1400; t++) {
      s.update(DT * 1.0001);
      const h = at.get(s.world.tick);
      if (h === undefined) continue;
      expect(worldHash(s.world)).toBe(h);
      steps++;
    }
    expect(steps).toBeGreaterThan(600);
    replay.stop();
    expect(s.world).toBe(live);
    expect([live.tick, worldHash(live)]).toEqual([end, hash]);
  });

  it('find every line of the ground shader they change, on every rock and rift style', () => {
    try {
      for (const rock of ROCK_STYLES) for (const rift of RIFT_STYLES) {
        setRockStyle(rock);
        setRiftStyle(rift);
        for (const p of [UNDERTAKERS_GROUND, MORNING_GROUND, DYE_GROUND]) expect(groundShader(p)).toContain(p.end);
      }
    } finally {
      setRockStyle('ledges');
      setRiftStyle('lava');
    }
  });
});
