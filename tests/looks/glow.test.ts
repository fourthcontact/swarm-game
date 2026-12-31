import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppContext } from '../../src/app/context';
import { setEffects } from '../../src/game/battleEffects';
import { Feedback } from '../../src/game/view/feedback';
import { Glow } from '../../src/looks';
import { setRockStyle } from '../../src/render/rockStyle';
import { createWorld } from '../../src/sim/setup';
import { botMatch } from '../helpers';

// Glow for everyone (#456): what it does as matches come and go, with its drawing left out.
const said: string[] = [];
let broken = false;
vi.mock('../../src/looks/mix', () => ({
  default: (_a: unknown, _m: unknown, level: string) => {
    if (broken) throw new Error('no such shader');
    said.push(`make ${level}`);
    const say = (s: string) => () => void said.push(s);
    return { tap: say('tap'), draw: (base: () => void) => (said.push('glow'), base()), reset: say('reset'), rest: say('rest'), stop: say('stop'), setLevel: (l: string) => said.push(`level ${l}`), setSound: () => {} };
  },
}));

const drain = Feedback.prototype.drain;
afterEach(() => {
  Feedback.prototype.drain = drain;
  broken = false;
  setEffects('auto');
  setRockStyle('ledges');
  vi.restoreAllMocks();
});

function setup() {
  const app = { state: { game: null as unknown }, renderer: { draw: () => void said.push('plain') } };
  const glow = new Glow(app as unknown as AppContext);
  let t = 0;
  const frame = () => {
    said.length = 0;
    app.renderer.draw(...([null, (t += 0.016)] as unknown as []));
    return said.slice();
  };
  const game = () => (app.state.game = { world: createWorld(botMatch(3)) });
  return { app, glow, frame, game };
}

describe('Glow, as matches come and go (#456)', () => {
  it('leaves the menu alone, dresses a match, and lets go after it', () => {
    setEffects('full');
    const { app, glow, frame, game } = setup();
    expect(frame()).toEqual(['plain']);
    game();
    expect(frame()).toEqual(['make full', 'glow', 'plain']);
    expect(frame()).toEqual(['glow', 'plain']);
    // the match ends: its sounds go at once, even under a screen that stops the drawing
    said.length = 0;
    app.state.game = null;
    glow.rest();
    expect(said).toContain('rest');
    expect(frame()).toEqual(['plain']);
    // the next one starts on clean ground, without building it all again
    game();
    expect(frame()).toEqual(['reset', 'glow', 'plain']);
  });

  it('follows the settings in the middle of a match', () => {
    setEffects('full');
    const { frame, game } = setup();
    game();
    frame();
    setEffects('low');
    expect(frame()).toEqual(['level low', 'glow', 'plain']);
    // its ground shader is built on the rock's
    setRockStyle('plain');
    expect(frame()).toEqual(['level low', 'glow', 'plain']);
    setEffects('off');
    expect(frame()).toEqual(['stop', 'plain']);
    expect(frame()).toEqual(['plain']);
    setEffects('full');
    expect(frame()).toEqual(['make full', 'glow', 'plain']);
  });

  it('plays the plain match when the graphics chip refuses the shaders', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    broken = true;
    setEffects('full');
    const { frame, game } = setup();
    game();
    expect(frame()).toEqual(['plain']);
    expect(frame()).toEqual(['plain']);
    expect(log).toHaveBeenCalledTimes(1);
  });
});
