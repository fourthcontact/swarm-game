import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AudioEngine } from '../../src/audio/engine';
import { pickMood, stepOf, type MusicState } from '../../src/audio/music/sequencer';
import { CLASSIC } from '../../src/audio/music/themes';
import { bloomSfx } from '../../src/audio/sfx/bloom';
import { RateLimit, SfxCore, heightOf, placeFor, type Listener } from '../../src/audio/sfx/core';
import { dominationSfx } from '../../src/audio/sfx/domination';
import { livingSfx } from '../../src/audio/sfx/living';
import { runmapSfx } from '../../src/audio/sfx/runmap';
import { uiSfx } from '../../src/audio/sfx/ui';
import { worldSfx } from '../../src/audio/sfx/world';
import { hz } from '../../src/audio/synth';

/** A 1000x500 view that shows world units as pixels. */
function listener(zoom = 1, fitZoom = 1): Listener {
  return {
    toScreenInto(wx, wy, out) {
      out[0] = wx;
      out[1] = wy;
      return out;
    },
    viewW: 1000,
    viewH: 500,
    zoom,
    fitZoom,
  };
}

describe('audio helpers the split exposes (#351)', () => {
  it('hz counts semitones from A3, or from a given base', () => {
    expect(hz(0)).toBe(220);
    expect(hz(12)).toBeCloseTo(440, 9);
    expect(hz(-12)).toBeCloseTo(110, 9);
    expect(hz(12, 55)).toBeCloseTo(110, 9);
  });

  it('RateLimit spends its burst, then refills at its rate', () => {
    const r = new RateLimit(2, 3);
    expect([r.take(), r.take(), r.take(), r.take()]).toEqual([true, true, true, false]);
    r.refill(0.5);
    expect([r.take(), r.take()]).toEqual([true, false]);
    r.refill(100);
    r.set(2, 1);
    expect([r.take(), r.take()]).toEqual([true, false]);
  });

  it('heightOf is 0 up close, 1 at the full map, and 0.5 with no camera', () => {
    expect(heightOf(null)).toBe(0.5);
    expect(heightOf(listener(1, 1))).toBeCloseTo(1, 9);
    expect(heightOf(listener(4, 1))).toBe(0);
    expect(heightOf(listener(0.1, 1))).toBe(1.3);
  });

  it('placeFor centres a sound in view and dulls one off-screen', () => {
    const pt = new Float64Array(2);
    expect(placeFor(null, 5, 5, pt)).toEqual({ pan: 0, gain: 1, cutoff: 18000, wet: 0.15, outside: 0 });
    const l = listener(4, 1);
    const mid = placeFor(l, 500, 250, pt);
    expect(mid).toEqual({ pan: 0, gain: 0.5, cutoff: 18000, wet: 0.12, outside: 0 });
    expect(placeFor(l, 1000, 250, pt).pan).toBeCloseTo(0.8, 9);
    const far = placeFor(l, 1500, 250, pt);
    expect(far.outside).toBeCloseTo(1, 9);
    expect(far.pan).toBeCloseTo(0.8, 9);
    expect(far.gain).toBeLessThan(mid.gain / 5);
    expect(far.cutoff).toBeLessThan(mid.cutoff / 5);
    expect(far.wet).toBeGreaterThan(mid.wet);
    // The same point from a higher camera is quieter and duller.
    const high = placeFor(listener(1, 1), 500, 250, pt);
    expect(high.gain).toBeLessThan(mid.gain);
    expect(high.cutoff).toBeLessThan(mid.cutoff);
  });

  it('pickMood: drive on escalation or domination, tense under attack or near the Bloom', () => {
    const s = (over: Partial<MusicState>): MusicState => ({ mode: 'play', tension: 0, danger: 0, escalation: 0, domination: 0, ...over });
    expect(pickMood(s({}))).toBe('calm');
    expect(pickMood(s({ danger: 0.6 }))).toBe('tense');
    expect(pickMood(s({ danger: 0.6, escalation: 0.4 }))).toBe('drive');
    expect(pickMood(s({ domination: 1 }))).toBe('drive');
    expect(pickMood(s({ mode: 'menu', escalation: 1, danger: 1, domination: 1 }))).toBe('calm');
    expect(pickMood(s({ mode: 'menu', bloom: 0.7 }))).toBe('tense');
    expect(pickMood(s({ mode: 'paused', danger: 1, bloom: 1 }))).toBe('calm');
  });

  it('stepOf is one 16th note at the tempo', () => {
    expect(stepOf(CLASSIC) * 4 * CLASSIC.bpm).toBeCloseTo(60, 9);
  });
});

/** Every effect AudioEngine had before the split, in its old order. */
const EFFECTS = [
  'click', 'order', 'fail', 'joined', 'left', 'ping', 'pingAck', 'countTick',
  'death', 'spawn', 'capture', 'crystal', 'lost', 'levelUp', 'surge', 'nova', 'fortify', 'barrageCast', 'barrageHit', 'blink', 'lockdown', 'warpHum', 'warpTick', 'warpClose',
  'swarmHorn', 'warlordSting', 'siegeWave', 'boonOffer', 'capitalAlarm', 'lineHeld', 'citadelBreach', 'citadelFall', 'domainBroken',
  'dropIncoming', 'echoAttune', 'echoRise', 'dropTaken', 'colossus', 'stomp', 'colossusDown',
  'bloomSwarm', 'heartWindup', 'heartPulse', 'heartPhase', 'heartDown',
  'domStart', 'domBreak', 'domTick', 'eliminated', 'escalation', 'victory', 'defeat',
  'mapHover', 'mapSelect', 'march', 'bloomAdvance', 'swallow', 'broodWounded', 'broodLost', 'broodRescued', 'biomassSpent', 'biomassGained',
  'broodHealed', 'broodGrown', 'checkpointReached', 'checkpointRestart', 'cardsRevealed', 'rewardPick', 'rerollOffer', 'recruitArrives',
  'pactTaken', 'runStart', 'battleEnter', 'runWon', 'broodVeteran', 'runDelete',
];

describe('AudioEngine after the split (#351)', () => {
  // The quality profile asks the window whether this is a phone.
  beforeAll(() => void vi.stubGlobal('window', {}));
  afterAll(() => void vi.unstubAllGlobals());

  it('the sfx modules hold every effect once, under its old name', () => {
    const c = new SfxCore(() => CLASSIC);
    const names = [uiSfx, worldSfx, livingSfx, bloomSfx, dominationSfx, runmapSfx].flatMap((m) => Object.keys(m(c)));
    expect(names).toEqual(EFFECTS);
  });

  /** The engine once the campaign has loaded: the run map's effects come with it (#456). */
  const loaded = () => {
    const a = new AudioEngine();
    a.add(runmapSfx);
    return a;
  };

  it('carries each effect, and the rest of its methods', () => {
    const a = loaded() as unknown as Record<string, unknown>;
    const rest = ['unlock', 'resume', 'setHidden', 'setQuality', 'setMuted', 'setVolume', 'useTheme', 'setTheme', 'setListener', 'height', 'heightGain', 'place', 'update', 'stats', 'setBloom'];
    for (const name of [...EFFECTS, ...rest]) expect(typeof a[name], name).toBe('function');
  });

  it('every effect is silent, not an error, before the context is unlocked', () => {
    const a = loaded();
    expect(a.ready).toBe(false);
    const fx = a as unknown as Record<string, (...args: unknown[]) => void>;
    for (const name of EFFECTS) expect(() => fx[name](1, 2, 3, 4, true), name).not.toThrow();
    expect(a.stats().voices).toBe(0);
    expect(a.height()).toBe(0.5);
    expect(a.place(1, 2)).toEqual({ pan: 0, gain: 1, cutoff: 18000, wet: 0.15, outside: 0 });
    expect(a.theme).toBe(CLASSIC);
  });
});
