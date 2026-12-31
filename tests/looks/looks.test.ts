import { describe, expect, it, vi } from 'vitest';
import type { AppContext } from '../../src/app/context';
import { LocalSession } from '../../src/game/session';
import { DYE_GROUND } from '../../src/looks/dye';
import { effectsLevel, effectsTrial, setEffects } from '../../src/game/battleEffects';
import { cloudLevel, setCloudLevel } from '../../src/game/clouds';
import { cloudRise } from '../../src/looks/clouds';
import * as mobile from '../../src/ui/common/mobile';
import { hearing, heard } from '../../src/looks/ear';
import { FIGHTS, fightSetup, seatBot } from '../../src/looks/fights';
import { groundShader } from '../../src/looks/ground';
import { CELL, Memory } from '../../src/looks/memory';
import { Lives } from '../../src/looks/lives';
import { Stain } from '../../src/looks/stain';
import { mixGround } from '../../src/looks/mix';
import { MORNING_GROUND } from '../../src/looks/morning';
import { Replay } from '../../src/looks/replay';
import { at, typical } from '../../src/looks/timing';
import { UNDERTAKERS_GROUND } from '../../src/looks/undertakers';
import { groundColors, offered } from '../../src/render/groundColors';
import { RIFT_STYLES, ROCK_STYLES, setRiftStyle, setRockStyle } from '../../src/render/rockStyle';
import '../../src/sim/playtestLoad';
import { PAGE_HTML } from '../../src/ui/menu/settings';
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

  it('leave a crater half as wide as a nova, and nothing where one dot falls', () => {
    const w = createWorld(botMatch(3)), mem = new Memory();
    mem.start(w);
    const top = () => mem.scorch.reduce((a, b) => Math.max(a, b), 0) / 255;
    w.deaths.push(400, 400, 0, 0);
    mem.note(w);
    // (the shader starts to show it at 0.17)
    expect(top()).toBeLessThan(0.12);
    w.deaths.length = 0;
    w.fx.push({ type: 'nova', x: 600, y: 600, r: 60, owner: 0 } as never);
    mem.note(w);
    let wide = 0;
    for (let x = 500; x <= 700; x += CELL) if (mem.crater[150 * mem.cols + x / CELL]) wide += CELL;
    expect(mem.crater[150 * mem.cols + 150]).toBeGreaterThan(230);
    expect(wide).toBeGreaterThan(48);
    expect(wide).toBeLessThan(72);
    expect(top()).toBeLessThan(0.12);
  });

  it('hear one place, and less from higher up', () => {
    const play = hearing(1.35), map = hearing(0.4);
    expect(heard(0, play.reach)).toBe(1);
    // the edge of a desktop view at play zoom
    expect(heard(530, play.reach)).toBeLessThan(0.02);
    // at least 15 dB down from play to the whole map
    expect(20 * Math.log10(play.left / map.left)).toBeGreaterThan(15);
  });

  it('keep clouds off the ground, and a little of the view clear of them at play zoom', () => {
    // nothing picked yet: full in either layout
    const phone = vi.spyOn(mobile, 'isMobile').mockReturnValue(true);
    expect(cloudLevel()).toBe('full');
    phone.mockReturnValue(false);
    expect(cloudLevel()).toBe('full');
    expect(cloudRise(3, 0.55)).toBe(0);
    expect(cloudRise(1.35, 0.55)).toBeGreaterThan(0);
    expect(cloudRise(1.35, 0.55)).toBeLessThan(0.5);
    expect(cloudRise(0.55, 0.55)).toBe(1);
    setCloudLevel('off');
    expect(cloudRise(0.55, 0.55)).toBe(0);
    // a pick holds in either layout
    setCloudLevel('thin');
    phone.mockReturnValue(true);
    expect(cloudLevel()).toBe('thin');
    phone.mockRestore();
  });

  it('color the ground unless it is switched off, and offer that only with a look to draw it', () => {
    expect(groundColors()).toBe(true);
    const phone = vi.spyOn(mobile, 'isMobile').mockReturnValue(false);
    expect(PAGE_HTML.Game()).not.toContain('data-a="ground"');
    expect(PAGE_HTML.Display()).not.toContain('data-a="fx"');
    offered.groundColors = true;
    expect(PAGE_HTML.Game()).toContain('data-a="ground"');
    expect(PAGE_HTML.Display()).toContain('data-a="fx"');
    expect(PAGE_HTML.Display()).toContain('data-a="clouds"');
    offered.groundColors = false;
    phone.mockRestore();
  });

  it('take the cheap effects on a phone until one is picked, and time a look at any level', () => {
    const phone = vi.spyOn(mobile, 'isMobile').mockReturnValue(true);
    expect(effectsLevel()).toBe('low');
    phone.mockReturnValue(false);
    expect(effectsLevel()).toBe('full');
    effectsTrial.level = 'low';
    expect(effectsLevel()).toBe('low');
    // a pick ends the trial, and holds in either layout
    setEffects('full');
    phone.mockReturnValue(true);
    expect(effectsLevel()).toBe('full');
    setEffects('auto');
    expect(effectsLevel()).toBe('low');
    phone.mockRestore();
  });

  it('refresh the ground in bands that add up to the whole map', () => {
    const w = createWorld(botMatch(3)), mem = new Memory(), lives = new Lives();
    const gl = new Proxy({}, { get: (_, k) => (k === 'createTexture' ? () => ({}) : typeof k === 'string' && /^[A-Z_0-9]+$/.test(k) ? 1 : () => {}) }) as WebGL2RenderingContext;
    mem.start(w);
    const banded = new Stain(gl, mem, lives);
    banded.update(w, 0, 0.1);
    runTicks(w, 600, { each: (x) => void (mem.note(x), mem.step(x)) });
    banded.update(w, 1, 0.1, true); // another job had this frame
    const pixels = (s: Stain) => s['pixels'] as Uint8Array;
    expect(pixels(banded).some((v) => v > 0)).toBe(false);
    for (let k = 0; k < 5; k++) banded.update(w, 1 + k / 60, 0.1);
    const whole = new Stain(gl, mem, lives);
    whole.update(w, 0, 0.1);
    expect(pixels(whole).some((v) => v > 0)).toBe(true);
    expect(pixels(banded)).toEqual(pixels(whole));
    expect(banded['whose']).toEqual(whole['whose']);
  });

  it('time a frame by its middle and its slow ones', () => {
    const ms = Array.from({ length: 100 }, (_, k) => 100 - k);
    expect([at(ms, 0.5), at(ms, 0.95)]).toEqual([51, 96]);
    // a clock in whole milliseconds, and one hiccup
    expect(typical([2, 3, 2, 3, 2, 3, 2, 3, 2, 90])).toBeCloseTo(2.5, 1);
  });

  it('find every line of the ground shader they change, on every rock and rift style', () => {
    try {
      for (const rock of ROCK_STYLES) for (const rift of RIFT_STYLES) {
        setRockStyle(rock);
        setRiftStyle(rift);
        for (const p of [UNDERTAKERS_GROUND, MORNING_GROUND, DYE_GROUND, mixGround(false), mixGround(true)]) expect(groundShader(p)).toContain(p.end);
      }
    } finally {
      setRockStyle('ledges');
      setRiftStyle('lava');
    }
  });
});
