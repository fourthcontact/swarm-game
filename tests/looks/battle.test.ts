import { describe, expect, it } from 'vitest';
import { admit, profileFor } from '../../src/audio/quality';
import { crowded, depth, battleMix, fired, panFor, shotClock, shotRate, voicesFor, volleyRate } from '../../src/looks/battle';
import { blast, charge, feet, hit, hum, LOOP, NEST, pew, roll, shot, voice, volley } from '../../src/looks/shots';
import { drop, gate, othersLoud, plate, rally, rundown, sip, thump, wallOf, whistle, windup } from '../../src/looks/powers';
import { Rng } from '../../src/sim/rng';
import { Kind } from '../../src/sim/constants';

const SR = 24000;
const rng = (seed: number) => { const r = new Rng(seed); return () => r.next(); };
/** how bright: the mean frequency, by zero crossings */
const bright = (d: Float32Array) => {
  let n = 0;
  for (let i = 1; i < d.length; i++) if (d[i] >= 0 !== d[i - 1] >= 0) n++;
  return (n * SR) / 2 / d.length;
};
const peak = (d: Float32Array) => d.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
const mean = (n: number, f: () => number) => Array.from({ length: n }, f).reduce((a, b) => a + b, 0) / n;

describe('the sound of a tiny war (#456)', () => {
  it('never starts or stops at once: a hard edge is a click', () => {
    const r = rng(1), all: [string, Float32Array][] = [['rally', rally(SR, 2, r)], ['windup', windup(SR, r)], ['plate', plate(SR, r)], ['wallOf', wallOf(SR)], ['whistle', whistle(SR, 1.2, r)], ['thump', thump(SR, r)], ['sip', sip(SR, r)], ['drop', drop(SR, r)], ['rundown', rundown(SR)], ['gate', gate(SR, 1.5)], ['thud', hit(SR, false, r)], ['ring', hit(SR, true, r)], ['charge', charge(SR, 0, r)], ['blast', blast(SR, r)]];
    for (let f = 0; f < 13; f++) {
      for (const kind of [Kind.Dot, Kind.Swift, Kind.Tank, Kind.Lancer, Kind.Colossus, NEST]) for (const far of [false, true]) for (const tracer of [false, true]) all.push([`shot ${f} ${kind}`, shot(SR, { faction: f, kind, tracer, far }, r)]);
      all.push([`voice ${f}`, voice(SR, f, 'fall', r)], [`bark ${f}`, voice(SR, f, 'bark', r)], [`volley ${f}`, volley(SR, f, Kind.Dot, r)]);
    }
    for (const kind of [Kind.Dot, Kind.Tank, Kind.Swift]) all.push([`feet ${kind}`, feet(SR, kind, r)]);
    for (const [name, d] of all) {
      const top = peak(d);
      expect(top, name).toBeGreaterThan(0.01);
      expect(top, name).toBeLessThan(1.5);
      expect(Math.abs(d[0]) / top, name).toBeLessThan(0.02);
      expect(Math.abs(d[d.length - 1]) / top, name).toBeLessThan(0.05);
    }
  });

  it('joins its loops end to start', () => {
    for (const d of [hum(SR, Kind.Tank), hum(SR, Kind.Lancer), hum(SR, NEST), roll(SR, rng(2))]) {
      expect(d.length).toBe(LOOP * SR);
      let step = 0;
      for (let i = 1; i < d.length; i++) step = Math.max(step, Math.abs(d[i] - d[i - 1]));
      expect(Math.abs(d[0] - d[d.length - 1])).toBeLessThanOrEqual(step * 1.01);
    }
  });

  it('gives each kind and color its own shot, and no two alike', () => {
    const r = rng(3), of = (faction: number, kind: number, tracer = false, far = false) => mean(12, () => bright(shot(SR, { faction, kind, tracer, far }, r)));
    expect(of(0, Kind.Swift)).toBeGreaterThan(of(0, Kind.Dot) * 1.15);
    expect(of(0, Kind.Tank)).toBeLessThan(of(0, Kind.Dot) * 0.6);
    expect(of(2, Kind.Dot)).toBeGreaterThan(of(3, Kind.Dot) * 1.2);
    expect(pew(SR, { faction: 0, kind: Kind.Dot, tracer: true, far: false }, r).length).toBeGreaterThan(1.3 * pew(SR, { faction: 0, kind: Kind.Dot, tracer: false, far: false }, r).length);
    const [a, b] = [0, 1].map(() => pew(SR, { faction: 0, kind: Kind.Dot, tracer: false, far: false }, r));
    expect(a.length === b.length && a.every((v, i) => v === b[i])).toBe(false);
  });

  it('grows with the fight, and stays under the voice caps', () => {
    for (const low of [false, true]) {
      expect(shotRate(3, low)).toBeLessThan(2);
      expect(shotRate(40, low)).toBeGreaterThan(5 * shotRate(3, low));
      expect(shotRate(500, low)).toBeLessThanOrEqual(18);
      expect(volleyRate(8, low)).toBe(0);
      expect(volleyRate(50, low)).toBeGreaterThan(1);
      // a full fight leaves room for the game's own small sounds
      expect(admit(voicesFor(low) + 8, 'minor', profileFor('auto', low))).toBe(true);
    }
    // forty shooters are louder than four, by less than 10 dB
    const loud = (n: number) => 10 * Math.log10(shotRate(n, false) * crowded(n) ** 2);
    expect(loud(40) - loud(4)).toBeGreaterThan(3);
    expect(loud(40) - loud(4)).toBeLessThan(10);
  });

  it('rises for go and falls for stop', () => {
    const r = rng(5), turn = (d: Float32Array) => bright(d.slice((d.length * 0.6) | 0)) / bright(d.slice(0, (d.length * 0.4) | 0));
    for (const up of [rally(SR, 0, r), windup(SR, r), sip(SR, r), gate(SR, 1.5)]) expect(turn(up)).toBeGreaterThan(1.1);
    for (const down of [whistle(SR, 1.2, r), rundown(SR), thump(SR, r)]) expect(turn(down)).toBeLessThan(0.8);
  });

  it('keeps other players\' powers under yours, more so when they repeat', () => {
    expect(othersLoud(99)).toBeCloseTo(0.6);
    expect(othersLoud(1)).toBeLessThan(0.35);
  });

  it('puts things to their side, and further off duller, quieter and later', () => {
    expect(panFor(60, 0, 40)).toBeGreaterThan(0.8);
    expect(panFor(-60, 0, 40)).toBe(-panFor(60, 0, 40));
    // straight ahead it is in the middle; the same step aside counts for less from higher up
    expect(panFor(0, 200, 40)).toBe(0);
    expect(panFor(60, 0, 150)).toBeLessThan(0.5);
    const a = depth(0, 40), b = depth(150, 40);
    expect(a).toEqual({ near: 1, top: 15100, late: 0 });
    expect(b.near).toBeLessThan(0.2);
    expect(b.top).toBeLessThan(3500);
    expect(b.late).toBeGreaterThan(0.03);
  });

  it('sounds the shots that are drawn: as many, and the same tracers', () => {
    const g = { rate: () => 3, tracer: 3 };
    let shots = 0, tracers = 0;
    for (let k = 0; k < 6000; k++) {
      const f = fired(g, Kind.Dot, 7, k / 60, (k + 1) / 60);
      if (f) shots++;
      if (f === 2) tracers++;
    }
    expect(shots).toBe(300);
    expect(tracers).toBe(100);
    expect(battleMix().id).toBe('war');
  });

  it('holds every shot where it is while the match is paused, and goes on from there', () => {
    const g = { rate: () => 3, tracer: 3 };
    /** a second of play with `pause` frames of pause in the middle */
    const play = (pause: number) => {
      const heard: number[] = [];
      let now = 0;
      for (let k = 0; k < 60 + pause; k++) {
        const paused = k >= 25 && k < 25 + pause, was = now;
        now = shotClock(now, 1 / 60, paused);
        if (paused) expect(now).toBe(was);
        for (let s = 0; s < 20; s++) if (fired(g, Kind.Dot, s, was, now)) heard.push(s);
      }
      return heard;
    };
    expect(play(0).length).toBeGreaterThan(50);
    expect(play(500)).toEqual(play(0));
  });
});
