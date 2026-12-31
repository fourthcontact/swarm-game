/**
 * The sound of the prototype looks (#456), after the sound review's "Ear to the
 * Ground". The ear hangs over the middle of the view, as high as the camera. What
 * it hears falls off with distance on the ground, whether or not it is on screen,
 * and with height: up close one fight, from the whole map next to nothing.
 * Synthesised here; the game's own effects still play, heard the same way.
 */
import type { AppContext } from '../app/context';
import type { SfxCore } from '../audio/sfx/core';
import { Kind, NEUTRAL } from '../sim/constants';
import type { World } from '../sim/world';
import { Battle, battleMix, panFor, type Guns, type Place, type Spot } from './battle';
import { bodySize } from './hooks';
import { soundPowers } from './powers';
import type { Level } from './look';

export interface EarParts {
  /** each color rasps like its own insect as it fights */
  species?: number;
  /** a soft pop for a death, in the dead one's color */
  shells?: number;
  /** feet on the ground */
  feet?: number;
  /** grains pouring: marching and fighting as one fine crackle */
  rustle?: number;
  /** laser bolts near the ear: a few a second, more in a bigger fight. (A crackle ran under them at first: 34 clicks a second, and they were all you heard.) */
  bolts?: number;
  /** the full laser fight instead (battle.ts), in every mix of the panel's but Before */
  guns?: Guns;
  /** how much of the music is left from the whole map, 0..1 */
  score?: number;
  /** wind and a far bird, from high up */
  garden?: number;
  /** how far the music steps back from a fight, dB */
  step: number;
}

const ss = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const dB = (v: number) => 10 ** (v / 20);

/** pitch, teeth a second, syllable s, syllables, gap between their starts, repeat s: Cyan, Magenta, Lime, Amber, Violet, Coral */
const SPECIES: [number, number, number, number, number, number][] = [
  [2660, 180, 0.025, 3, 0.05, 0.36],
  [1080, 110, 0.12, 1, 0, 0.3],
  [3590, 220, 0.015, 1, 0, 0.055],
  [800, 90, 0.045, 2, 0.08, 0.28],
  [1460, 70, 0.07, 1, 0, 0.5],
  [1970, 140, 0.04, 2, 0.07, 0.25],
];
const LOOP = 4;

/** How far the ear reaches, in map units, and how much is left of a sound right under it. `css`: CSS px a map unit. */
export function hearing(css: number): { reach: number; left: number } {
  const up = 1 / css;
  return { reach: 100 + 110 * up, left: 1 / (1 + up * up) ** 2 };
}
/** What a sound `d` map units from the ear keeps of itself. */
export const heard = (d: number, reach: number): number => Math.exp(-((d / reach) ** 2));

const voiceOf = (f: number) => {
  const s = SPECIES[f % 6], late = f >= 6;
  return { f: s[0] * (late ? 1.16 : 1), teeth: s[1], syl: s[2], n: s[3], gap: s[4], rep: s[5] * (late ? 1.35 : 1) };
};

function scaleTo(d: Float32Array, rms: number): void {
  let e = 0;
  for (let i = 0; i < d.length; i++) e += d[i] * d[i];
  const k = rms / Math.sqrt(e / d.length || 1);
  for (let i = 0; i < d.length; i++) d[i] *= k;
}

/** Add a damped sine into a loop, wrapping round its end. */
function ping(d: Float32Array, at: number, rate: number, f: number, decay: number, vol: number): void {
  const n = Math.floor(decay * 5 * rate), s = Math.floor(at * rate);
  const w = (2 * Math.PI * f) / rate, k = Math.exp(-1 / (decay * rate));
  let e = vol;
  for (let i = 0; i < n; i++, e *= k) d[(s + i) % d.length] += Math.sin(w * i) * e;
}

/** `bodies` insects of one color, rasping for four seconds. */
function rasp(ctx: BaseAudioContext, faction: number, bodies: number): AudioBuffer {
  const v = voiceOf(faction), buf = ctx.createBuffer(1, LOOP * ctx.sampleRate, ctx.sampleRate), d = buf.getChannelData(0);
  for (let b = 0; b < bodies; b++) {
    const lone = bodies === 1;
    const f = v.f * (lone ? 1 : 1 + (Math.random() - 0.5) * 0.12), rep = v.rep * (lone ? 1 : 1 + (Math.random() - 0.5) * 0.3);
    for (let t = lone ? 0 : Math.random() * rep; t < LOOP; t += rep) {
      for (let s = 0; s < v.n; s++) {
        const teeth = Math.max(2, Math.round(v.syl * v.teeth));
        for (let k = 0; k < teeth; k++) ping(d, t + s * v.gap + k / v.teeth, ctx.sampleRate, f, 0.0012, Math.sin((Math.PI * (k + 0.5)) / teeth) * (0.7 + Math.random() * 0.3));
      }
    }
  }
  scaleTo(d, 0.1);
  return buf;
}

/** Dry ticks at random: `rate` a second. `body` adds a low knock, for feet. */
function grains(ctx: BaseAudioContext, rate: number, f: number, body: number): AudioBuffer {
  const sr = ctx.sampleRate, buf = ctx.createBuffer(1, LOOP * sr, sr), d = buf.getChannelData(0);
  for (let k = 0; k < rate * LOOP; k++) {
    const at = Math.random() * LOOP, vol = 0.4 + Math.random() ** 2 * 0.6;
    const n = Math.floor(0.003 * sr), s = Math.floor(at * sr);
    for (let i = 0; i < n; i++) d[(s + i) % d.length] += (Math.random() * 2 - 1) * (1 - i / n) * vol * (body ? 0.3 : 0.5);
    ping(d, at, sr, f * (0.7 + Math.random() * 0.6), 0.0015, vol * 0.6);
    if (body) ping(d, at, sr, 240 * (0.85 + Math.random() * 0.3), 0.01, vol * body);
  }
  scaleTo(d, 0.1);
  return buf;
}

/** One dot going: a soft, low pop. (A dry crack at first; it cut through everything.) */
function crack(ctx: BaseAudioContext, faction: number): AudioBuffer {
  const sr = ctx.sampleRate, buf = ctx.createBuffer(1, Math.floor(0.07 * sr), sr), d = buf.getChannelData(0);
  const f = (260 + 0.12 * voiceOf(faction).f) * (0.94 + Math.random() * 0.12);
  ping(d, 0, sr, f, 0.014, 1);
  ping(d, 0, sr, f * 1.5, 0.008, 0.35);
  for (let i = 0; i < 0.003 * sr; i++) d[i] *= i / (0.003 * sr);
  let top = 0;
  for (const v of d) top = Math.max(top, Math.abs(v));
  for (let i = 0; i < d.length; i++) d[i] *= 0.5 / top;
  return buf;
}

/** One laser bolt: a short falling chirp, soft at both ends. */
function zap(ctx: BaseAudioContext): AudioBuffer {
  const sr = ctx.sampleRate, n = Math.floor(0.085 * sr), buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const k = i / n;
    ph += (2 * Math.PI * (420 + 1500 * Math.exp(-k * 5))) / sr;
    d[i] = (Math.sin(ph) + 0.25 * Math.sin(2 * ph)) * Math.min(1, i / (0.002 * sr)) * (1 - k) ** 2 * 0.5;
  }
  return buf;
}

interface Loop { src: AudioBufferSourceNode; gain: GainNode; pan: StereoPannerNode }

export class Ear {
  on = true;
  private level: Level = 'full';
  private core: SfxCore;
  private world: GainNode | null = null;
  private hp!: BiquadFilterNode;
  private lp!: BiquadFilterNode;
  private readonly species = new Map<number, { solo: Loop; crowd: Loop; shells: AudioBuffer[] }>();
  private feet: Loop | null = null;
  private rustle: Loop[] = [];
  private wind: { gain: GainNode; leaves: GainNode; srcs: AudioScheduledSourceNode[] } | null = null;
  private bolt: AudioBuffer | null = null;
  private battle: Battle | null = null;
  /** seconds to the next bolt */
  private next = 0;
  private popAt = 0;
  private reach = 200;
  private left = 1;
  private readonly mid: [number, number] = [0, 0];
  /** the middle on the screen, device px */
  private readonly midAt: [number, number] = [0, 0];
  private readonly pt = new Float64Array(2);
  private readonly here: Spot = { near: 0, dx: 0, dy: 0, d: 0 };
  /** how high the ear hangs, map units: lower, and left and right pull further apart */
  private up = 60;
  private beds: { near: SfxCore['nearBed']; far: SfxCore['farBed'] } | null = null;
  private restore: (() => void)[] = [];
  private readonly engaged = new Float32Array(NEUTRAL + 1);
  private readonly panX = new Float32Array(NEUTRAL + 1);
  private readonly hurt = new Float32Array(NEUTRAL + 1);
  private readonly seen = new Float32Array(NEUTRAL + 1);
  private since = 1;
  private fight = 0;
  private hushUntil = -1;
  private lastHush = -99;
  private quietSince = -1;
  private loud = false;
  private bird = 4;
  private width = 0.95;
  private time = 0;
  private game: AppContext['state']['game'] = null;
  /** how close and how far above we are, 0..1 each */
  g = 0;
  a = 0;

  constructor(private readonly app: AppContext, private readonly parts: EarParts) {
    this.core = app.sfx['sfx'];
  }

  private get ctx(): AudioContext {
    return this.core.ctx!;
  }

  setLevel(l: Level): void {
    this.level = l;
  }

  setOn(on: boolean): void {
    this.on = on;
    if (!on) this.stop();
  }

  /** The ear as the fight sees it. */
  private readonly spot: Place = ((ear: Ear) => ({
    at(x: number, y: number, out: Spot): Spot {
      // (the camera can be turned: left and right are the screen's)
      const p = ear.app.camera.toScreenInto(x, y, ear.pt), z = ear.app.camera.zoom;
      out.dx = (p[0] - ear.midAt[0]) / z;
      out.dy = (p[1] - ear.midAt[1]) / z;
      out.d = Math.hypot(out.dx, out.dy);
      out.near = heard(out.d, ear.reach);
      return out;
    },
    get left() { return ear.left; },
    get up() { return ear.up; },
    get reach() { return ear.reach; },
    get width() { return ear.width; },
  }))(this);

  /** 0..1: how near a point is to the ear */
  private near(x: number, y: number): number {
    return heard(Math.hypot(x - this.mid[0], y - this.mid[1]), this.reach);
  }

  /** The lens, the first time there is a context to build it on. */
  private build(): void {
    const c = this.core, ctx = this.ctx, sfx = this.app.sfx;
    this.world = ctx.createGain();
    this.hp = ctx.createBiquadFilter();
    this.hp.type = 'highpass';
    this.lp = ctx.createBiquadFilter();
    this.lp.type = 'lowpass';
    this.world.connect(this.hp).connect(this.lp).connect(c.buses.sfx);
    // the noise beds step aside: an unheard pair takes the engine's levels
    this.beds = { near: c.nearBed, far: c.farBed };
    for (const b of [c.nearBed, c.farBed]) {
      b.gain.gain.cancelScheduledValues(ctx.currentTime);
      b.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
    }
    const mute = () => ({ gain: ctx.createGain(), filter: ctx.createBiquadFilter() });
    c.nearBed = mute();
    c.farBed = mute();
    // the game's placed sounds go through the lens
    const own = c as unknown as { spatial?: SfxCore['spatial']; place?: SfxCore['place'] };
    const place = c.place.bind(c);
    own.place = (x, y) => {
      const p = place(x, y);
      p.gain = 0.5 * this.near(x, y);
      if (this.parts.guns) {
        const s = this.spot.at(x, y, this.here);
        p.pan = 0.8 * panFor(s.dx, s.dy, this.up);
      }
      return p;
    };
    const spatial = c['spatial'].bind(c);
    own.spatial = (p, vol, t, dur) => {
      const wide = this.width / 0.8;
      const out = spatial({ ...p, pan: Math.max(-1, Math.min(1, p.pan * wide)), wet: (0.04 + Math.min(0.3, p.outside * 0.2)) * this.left }, vol, t, dur);
      const chain = c['chains'].get(out);
      if (chain && this.world) {
        chain.g.disconnect(c.buses.sfx);
        chain.g.connect(this.world);
      }
      return out;
    };
    const death = sfx.death;
    if (this.parts.shells) sfx.death = () => {};
    const powers = this.parts.guns ? soundPowers(sfx, c, () => this.battle, () => this.app.state.game?.world ?? null) : () => {};
    this.restore = [
      powers,
      () => (delete own.spatial, delete own.place),
      () => (sfx.death = death),
      () => ((c.nearBed = this.beds!.near), (c.farBed = this.beds!.far)),
      () => c.reverbIn.gain.setTargetAtTime(1, ctx.currentTime, 0.2),
      () => sfx['applyVolumes'](),
    ];
  }

  private loop(buf: AudioBuffer, to: AudioNode = this.world!): Loop {
    const ctx = this.ctx, src = ctx.createBufferSource(), gain = ctx.createGain(), pan = ctx.createStereoPanner();
    src.buffer = buf;
    src.loop = true;
    gain.gain.value = 0;
    src.connect(gain).connect(pan).connect(to);
    src.start(0, Math.random() * LOOP);
    return { src, gain, pan };
  }

  /** One slow thing a call, so a match's sounds are made over a few frames. */
  private make(w: World): void {
    const p = this.parts, ctx = this.ctx;
    if (p.species || p.shells) for (const f of [...w.factions.filter((x) => x.active).map((x) => x.id), NEUTRAL]) {
      if (this.species.has(f)) continue;
      const v = f === NEUTRAL ? 3 : f;
      this.species.set(f, { solo: this.loop(rasp(ctx, v, 1)), crowd: this.loop(rasp(ctx, v, !p.species ? 1 : this.level === 'low' ? 12 : 24)), shells: [0, 1, 2, 3].map(() => crack(ctx, v)) });
      return;
    }
    if (p.feet && !this.feet) return void (this.feet = this.loop(grains(ctx, 40, 3000, 1)));
    if (p.rustle && this.rustle.length < 2) return void this.rustle.push(this.loop(grains(ctx, this.rustle.length ? 260 : 60, this.rustle.length ? 4000 : 2500, 0)));
    if (p.garden && !this.wind) return this.makeWind();
    if (p.bolts && !this.bolt) return void (this.bolt = zap(ctx));
    if (p.guns && !this.battle) this.battle = new Battle(this.core, this.world!, p.guns, this.spot, () => this.level === 'low' || this.core.profile.level === 'low');
  }

  private makeWind(): void {
    const ctx = this.ctx, srcs: AudioScheduledSourceNode[] = [];
    const band = (f: number, q: number) => {
      const s = ctx.createBufferSource(), b = ctx.createBiquadFilter(), g = ctx.createGain();
      s.buffer = this.core['noiseBuf'];
      s.loop = true;
      b.type = 'bandpass';
      b.frequency.value = f;
      b.Q.value = q;
      g.gain.value = 0;
      s.connect(b).connect(g).connect(this.core.buses.ambience);
      s.start(0, Math.random());
      srcs.push(s);
      return { g, b };
    };
    const air = band(330, 0.6), leaves = band(3600, 0.5);
    // the breeze comes and goes
    const lfo = ctx.createOscillator(), depth = ctx.createGain();
    lfo.frequency.value = 0.09;
    depth.gain.value = 140;
    lfo.connect(depth).connect(air.b.frequency);
    lfo.start();
    srcs.push(lfo);
    this.wind = { gain: air.g, leaves: leaves.g, srcs };
  }

  /** The dead of this frame, as shells; a color's end, as a held breath. */
  tap(w: World): void {
    if (!this.on || !this.world) return;
    if (this.parts.shells && w.deaths.length) {
      // near ones merge into one bigger crack
      const heaps: { x: number; y: number; n: number; f: number }[] = [];
      const near = 60 / this.app.camera.zoom * this.app.renderer.dpr;
      for (let k = 0; k < w.deaths.length; k += 4) {
        const x = w.deaths[k], y = w.deaths[k + 1], f = w.deaths[k + 2];
        const h = heaps.find((q) => Math.abs(q.x - x) < near && Math.abs(q.y - y) < near);
        if (h) h.n++;
        else heaps.push({ x, y, n: 1, f });
      }
      for (const h of heaps.slice(0, 3)) this.shell(h.x, h.y, h.f, h.n);
    }
    for (const e of w.fx) if (e.type === 'nova' || e.type === 'barrageHit') this.battle?.blast(e.x, e.y);
    for (const e of w.fx) if (e.type === 'eliminated' && this.time - this.lastHush > 20) {
      this.lastHush = this.time;
      this.hushUntil = this.time + 1.4;
    }
  }

  private shell(x: number, y: number, f: number, n: number): void {
    // (too high up to make out one death: gone soon after play zoom)
    if (this.left < 0.15 || this.time < this.popAt) return;
    const v = this.species.get(f) ?? this.species.get(NEUTRAL), c = this.core;
    if (!v) return;
    const p = c.place(x, y);
    if (p.gain < 0.08 || !c.room('minor') || !c.deathLimit.take()) return;
    const ctx = this.ctx, s = ctx.createBufferSource(), g = ctx.createGain(), pan = ctx.createStereoPanner();
    // deaths come in bursts: a few soft pops say it, one each would bury the rest
    this.battle?.cry(x, y, f);
    this.popAt = this.time + 0.16 + Math.random() * 0.12;
    s.buffer = v.shells[(Math.random() * v.shells.length) | 0];
    s.playbackRate.value = ((0.88 + Math.random() * 0.27) * 1) / n ** 0.12;
    g.gain.value = this.parts.shells! * Math.min(0.4, 0.2 * n ** 0.3) * Math.min(1, p.gain * 2) * Math.sqrt(this.left);
    pan.pan.value = (p.pan / 0.8) * this.width;
    s.connect(g).connect(pan).connect(this.world!);
    c.voices++;
    s.onended = () => {
      c.voices--;
      pan.disconnect();
    };
    s.start();
  }

  /** `shots`: the clock the look draws its shots by, so each is heard as it is seen. */
  update(w: World, dt: number, time: number, won: number, shots = time): void {
    const c = this.core;
    this.time = time;
    if (!this.on || !c.ctx) return;
    if (!this.world) this.build();
    // another match: its colors and notes are made afresh
    if (this.game !== this.app.state.game) (this.game = this.app.state.game), this.quiet();
    this.make(w);
    const ctx = this.ctx, t = ctx.currentTime, cam = this.app.camera, dpr = this.app.renderer.dpr;
    const px = (bodySize() * cam.zoom) / dpr;
    const g = (this.g = ss(2.5, 9, px)), a = (this.a = 1 - ss(1.05, 2.1, cam.zoom / cam.fitZoom));
    const paused = !!this.app.state.game?.session.paused;
    const hush = time < this.hushUntil ? dB(-24) : 1;
    const h = hearing(cam.zoom / dpr);
    this.reach = h.reach;
    this.left = h.left * (1 - 0.5 * a);
    cam.middle(this.mid);
    this.midAt.splice(0, 2, ...(cam.toScreen(this.mid[0], this.mid[1]) as [number, number]));
    this.up = 26 + (40 * dpr) / cam.zoom;
    const set = (p: AudioParam, v: number, k = 0.08) => p.setTargetAtTime(v, t, k);
    set(this.world!.gain, paused ? 0 : 1.25 * this.left * hush, hush < 1 ? 0.05 : 0.12);
    set(this.hp.frequency, 40 * 6.25 ** (1 - g) * 7.2 ** a);
    set(this.lp.frequency, 16000 * 0.56 ** (1 - g) * 0.67 ** a);
    this.width = 0.95 - 0.35 * (1 - g) - 0.35 * a;
    set(c.reverbIn.gain, 0.35 + 0.65 * won, 0.4);

    // the score steps back from a fight on screen, and is gone from high up
    const curve = (v: number) => v * v, vol = this.app.sfx.volumes;
    const F = Math.min(1, this.fight / 60);
    if (F > 0.45) this.loud = true;
    if (this.loud && F < 0.06) {
      if (this.quietSince < 0) this.quietSince = time;
      if (time - this.quietSince > 4) (this.loud = false), (this.quietSince = -1);
    } else this.quietSince = -1;
    const after = this.loud && F < 0.06 ? dB(-12) : 1;
    const duck = dB(-this.parts.step * (0.5 * g + F)) * after * hush;
    const music = won ? 1 : duck * (1 - (1 - (this.parts.score ?? 0.08)) * a);
    set(c.buses.music.gain, curve(vol.music) * music, music < 0.5 ? 0.35 : 1.6);
    set(c.buses.ambience.gain, curve(vol.ambience) * (this.parts.garden ? 1 : (1 - 0.8 * g) * (1 - a)), 0.5);

    this.since += dt;
    if (this.since >= 0.1) {
      this.since = 0;
      this.listen(w, t, paused);
    }
    this.battle?.update(w, dt, shots, paused);
    if (this.bolt && !paused && (!this.battle || battleMix().id === 'was')) this.bolts(w, dt);
    if (this.wind) {
      const gust = 0.65 + 0.35 * Math.sin(time * 0.5) * Math.sin(time * 0.17 + 1);
      set(this.wind.gain.gain, this.parts.garden! * 0.16 * (0.12 + 0.88 * a) * (1 - g) * gust, 0.6);
      set(this.wind.leaves.gain, this.parts.garden! * 0.035 * a * gust * gust, 0.6);
      this.bird -= dt;
      if (this.bird < 0) {
        this.bird = 5 + Math.random() * 9;
        if (a > 0.45 && !paused) this.sing(this.parts.garden! * 0.03 * a);
      }
    }
  }

  /** Ten times a second: who is fighting and marching where, and the loops' levels. */
  private listen(w: World, t: number, paused: boolean): void {
    const c = this.core, { engaged, panX, hurt, seen } = this;
    engaged.fill(0);
    panX.fill(0);
    hurt.fill(0);
    seen.fill(0);
    let march = 0, speed = 0, on = 0;
    for (let i = 0; i < w.n; i++) {
      if (!w.alive[i]) continue;
      const fighting = w.engaged[i] !== 0, v2 = w.vx[i] ** 2 + w.vy[i] ** 2;
      if (!fighting && v2 < 25) continue;
      const p = c.place(w.x[i], w.y[i]);
      const near = p.gain * 2;
      if (near < 0.05) continue;
      if (fighting) {
        const f = w.wild[i] ? NEUTRAL : w.owner[i];
        engaged[f] += near;
        panX[f] += near * p.pan;
        seen[f] += near;
        if (w.hp[i] < UNIT_HALF[w.kind[i]]) hurt[f] += near;
        on += near;
      } else {
        march += near * (w.kind[i] === Kind.Tank ? 3 : 1);
        speed += near * Math.sqrt(v2);
      }
    }
    this.fight = on;
    const set = (p: AudioParam, v: number, k: number) => p.setTargetAtTime(v, t, k);
    const loudest = [...this.species.keys()].sort((x, y) => engaged[y] - engaged[x]).slice(0, this.level === 'low' ? 3 : 6);
    const sp = this.parts.species ?? 0;
    for (const [f, v] of this.species) {
      const n = loudest.includes(f) && !paused ? engaged[f] : 0;
      const full = ss(3, 12, n);
      const cg = sp * 0.6 * Math.sqrt(Math.min(1, n / 60)) * full, sg = sp * 0.2 * Math.min(1, n / 3) * (1 - 0.6 * full);
      set(v.crowd.gain.gain, cg, cg > v.crowd.gain.gain.value ? 0.08 : 0.4);
      set(v.solo.gain.gain, sg, sg > v.solo.gain.gain.value ? 0.08 : 0.4);
      if (n > 0) for (const l of [v.solo, v.crowd]) {
        // (two sides of one fight stand close together: spread them)
        set(l.pan.pan, Math.max(-1, Math.min(1, ((panX[f] / seen[f]) / 0.8) * (1 + 2.5 * this.g))) * this.width, 0.2);
        set(l.src.playbackRate, 1 + (0.06 * hurt[f]) / seen[f], 0.3);
      }
    }
    if (this.feet) {
      set(this.feet.gain.gain, paused ? 0 : this.parts.feet! * 0.35 * this.g * Math.sqrt(Math.min(1, march / 80)), 0.2);
      set(this.feet.src.playbackRate, 0.7 + (0.6 * (march ? speed / march : 0)) / 40, 0.3);
    }
    if (this.rustle.length === 2) {
      set(this.rustle[0].gain.gain, paused ? 0 : this.parts.rustle! * 0.3 * Math.sqrt(Math.min(1, march / 150)), 0.25);
      set(this.rustle[1].gain.gain, paused ? 0 : this.parts.rustle! * 0.7 * Math.sqrt(Math.min(1, on / 80)), on ? 0.1 : 0.5);
    }
  }

  /** One bolt now and then, from someone near the ear: more in a bigger fight, never more than seven a second. */
  private bolts(w: World, dt: number): void {
    const c = this.core;
    this.next -= dt;
    if (this.next > 0 || !w.beamCount || this.left < 0.05) return;
    this.next = 0.14 + Math.random() * 0.5 * (1 - Math.min(1, this.fight / 60));
    let best = -1, top = 0.25;
    for (let q = 0; q < 6; q++) {
      const k = (Math.random() * w.beamCount) | 0, s = w.beams[k * 2];
      if (s < 0 || (w.kind[s] !== Kind.Dot && w.kind[s] !== Kind.Swift)) continue;
      const n = this.near(w.x[s], w.y[s]);
      if (n > top) (top = n), (best = s);
    }
    if (best < 0 || !c.room('minor')) return;
    const ctx = this.ctx, src = ctx.createBufferSource(), g = ctx.createGain(), pan = ctx.createStereoPanner();
    src.buffer = this.bolt;
    src.playbackRate.value = (w.kind[best] === Kind.Swift ? 1.35 : 1) * (0.9 + Math.random() * 0.2) * (0.92 + 0.05 * (w.owner[best] % 4));
    g.gain.value = this.parts.bolts! * 0.35 * top;
    pan.pan.value = (c.place(w.x[best], w.y[best]).pan / 0.8) * this.width;
    src.connect(g).connect(pan).connect(this.world!);
    c.voices++;
    src.onended = () => {
      c.voices--;
      pan.disconnect();
    };
    src.start();
  }

  /** A few whistled notes, a long way off. */
  private sing(vol: number): void {
    const ctx = this.ctx, out = ctx.createGain(), pan = ctx.createStereoPanner(), wet = ctx.createGain();
    pan.pan.value = Math.random() * 1.6 - 0.8;
    out.connect(pan).connect(this.core.buses.ambience);
    wet.gain.value = 1.6;
    pan.connect(wet).connect(this.core.reverbIn);
    const base = 2300 + Math.random() * 1400, n = 2 + ((Math.random() * 4) | 0);
    let at = ctx.currentTime + 0.05;
    for (let k = 0; k < n; k++) {
      const o = ctx.createOscillator(), g = ctx.createGain(), len = 0.07 + Math.random() * 0.13;
      const f = base * [1, 1.12, 0.89, 1.26][(Math.random() * 4) | 0];
      o.frequency.setValueAtTime(f, at);
      o.frequency.exponentialRampToValueAtTime(f * (Math.random() < 0.5 ? 1.18 : 0.84), at + len);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(vol, at + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, at + len);
      o.connect(g).connect(out);
      o.start(at);
      o.stop(at + len + 0.02);
      if (k === n - 1) o.onended = () => (pan.disconnect(), wet.disconnect());
      at += len + 0.03 + Math.random() * 0.12;
    }
  }

  /** The match jumped. */
  reset(): void {
    this.hushUntil = -1;
    this.popAt = 0;
    this.loud = false;
    this.fight = 0;
    this.battle?.reset();
  }

  private quiet(): void {
    if (!this.core.ctx) return;
    const t = this.ctx.currentTime;
    const end = (gain: GainNode, srcs: AudioScheduledSourceNode[]) => {
      gain.gain.cancelScheduledValues(t);
      gain.gain.setTargetAtTime(0, t, 0.06);
      for (const s of srcs) s.stop(t + 0.5);
    };
    for (const v of this.species.values()) for (const l of [v.solo, v.crowd]) end(l.gain, [l.src]);
    for (const l of [this.feet, ...this.rustle]) if (l) end(l.gain, [l.src]);
    if (this.wind) end(this.wind.gain, this.wind.srcs), end(this.wind.leaves, []);
    this.battle?.stop();
    this.battle = null;
    this.species.clear();
    this.feet = this.wind = null;
    this.rustle = [];
  }

  stop(): void {
    this.quiet();
    for (const f of this.restore) f();
    this.restore = [];
    const w = this.world;
    this.world = null;
    if (w) setTimeout(() => w.disconnect(), 800);
  }
}

/** half of each kind's hit points */
const UNIT_HALF = [5, 17, 4, 3, 550];
