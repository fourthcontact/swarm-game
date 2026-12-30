/**
 * The sound of the prototype looks (#456), after the sound review's "Ear to the
 * Ground". Everything in the world goes through one lens that follows the camera:
 * rising takes away the bass, the width and the level, so a far war is small, not
 * grand. Synthesised here; the game's own effects still play, through the lens.
 */
import type { AppContext } from '../app/context';
import type { SfxCore } from '../audio/sfx/core';
import { Kind, NEUTRAL } from '../sim/constants';
import type { World } from '../sim/world';
import { bodySize } from './hooks';
import type { Level } from './look';

export interface EarParts {
  /** each color rasps like its own insect as it fights */
  species?: number;
  /** a dry crack for each death, in the dead one's color */
  shells?: number;
  /** feet on the ground */
  feet?: number;
  /** grains pouring: marching and fighting as one fine crackle */
  rustle?: number;
  /** a held note per living colony, louder with height */
  census?: number;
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
/** the census chord, by seat: semitones over A3, mapped into the match's key */
const CHORD = [0, 7, 12, 15, 19, 24, 27, 31, 3, 10, 22, 34];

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

/** One shell cracking. */
function crack(ctx: BaseAudioContext, faction: number): AudioBuffer {
  const sr = ctx.sampleRate, buf = ctx.createBuffer(1, Math.floor(0.07 * sr), sr), d = buf.getChannelData(0);
  const f = Math.min(3200, voiceOf(faction).f) * (0.94 + Math.random() * 0.12);
  for (let i = 0; i < 0.0012 * sr; i++) d[i] += (Math.random() * 2 - 1) * 0.9;
  ping(d, 0, sr, f, 0.011, 1);
  ping(d, 0, sr, f * 1.47, 0.007, 0.6);
  ping(d, 0, sr, f * 2.09, 0.005, 0.4);
  let top = 0;
  for (const v of d) top = Math.max(top, Math.abs(v));
  for (let i = 0; i < d.length; i++) d[i] *= 0.5 / top;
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
  private notes: { o: OscillatorNode[]; gain: GainNode; pan: StereoPannerNode; deg: number }[] = [];
  private beds: { near: SfxCore['nearBed']; far: SfxCore['farBed'] } | null = null;
  private restore: (() => void)[] = [];
  private readonly engaged = new Float32Array(NEUTRAL + 1);
  private readonly panX = new Float32Array(NEUTRAL + 1);
  private readonly hurt = new Float32Array(NEUTRAL + 1);
  private readonly seen = new Float32Array(NEUTRAL + 1);
  private since = 1;
  private wait = 0;
  private fight = 0;
  private hushUntil = -1;
  private lastHush = -99;
  private quietSince = -1;
  private loud = false;
  private bird = 4;
  private direct = false;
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
    // the game's placed sounds go through the lens; your own losses stay loud at any height
    const own = c as unknown as { spatial?: SfxCore['spatial'] };
    const spatial = c['spatial'].bind(c);
    own.spatial = (p, vol, t, dur) => {
      const wide = this.direct ? 1 : this.width / 0.8;
      const out = spatial({ ...p, pan: Math.max(-1, Math.min(1, p.pan * wide)), wet: 0.04 + Math.min(0.3, p.outside * 0.2) }, vol, t, dur);
      const chain = c['chains'].get(out);
      if (chain && !this.direct && this.world) {
        chain.g.disconnect(c.buses.sfx);
        chain.g.connect(this.world);
      }
      return out;
    };
    const lost = sfx.lost, death = sfx.death;
    sfx.lost = (x, y) => {
      this.direct = true;
      lost.call(sfx, x, y);
      this.direct = false;
    };
    if (this.parts.shells) sfx.death = () => {};
    this.restore = [
      () => delete own.spatial,
      () => ((sfx.lost = lost), (sfx.death = death)),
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
      this.species.set(f, { solo: this.loop(rasp(ctx, v, 1)), crowd: this.loop(rasp(ctx, v, this.level === 'low' ? 12 : 24)), shells: [0, 1, 2, 3].map(() => crack(ctx, v)) });
      return;
    }
    if (p.feet && !this.feet) return void (this.feet = this.loop(grains(ctx, 40, 3000, 1)));
    if (p.rustle && this.rustle.length < 2) return void this.rustle.push(this.loop(grains(ctx, this.rustle.length ? 260 : 60, this.rustle.length ? 4000 : 2500, 0)));
    if (p.garden && !this.wind) return this.makeWind();
    if (p.census && !this.notes.length) this.makeNotes(w);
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

  private makeNotes(w: World): void {
    const ctx = this.ctx;
    const seats = w.factions.filter((f) => f.active && f.id < NEUTRAL);
    seats.forEach((_, i) => {
      const gain = ctx.createGain(), pan = ctx.createStereoPanner(), o: OscillatorNode[] = [];
      gain.gain.value = 0;
      gain.connect(pan).connect(this.core.buses.sfx);
      for (const [k, v] of [[1, 1], [2, 0.15]]) {
        const osc = ctx.createOscillator(), g = ctx.createGain();
        osc.frequency.value = this.core.note(CHORD[i]) * k;
        osc.detune.value = (Math.random() - 0.5) * 6;
        g.gain.value = v;
        osc.connect(g).connect(gain);
        osc.start();
        o.push(osc);
        if (this.level === 'low') break;
      }
      this.notes.push({ o, gain, pan, deg: CHORD[i] });
    });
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
      for (const h of heaps.slice(0, 6)) this.shell(h.x, h.y, h.f, h.n);
    }
    for (const e of w.fx) if (e.type === 'eliminated' && this.time - this.lastHush > 20) {
      this.lastHush = this.time;
      this.hushUntil = this.time + 1.4;
    }
  }

  private shell(x: number, y: number, f: number, n: number): void {
    const v = this.species.get(f) ?? this.species.get(NEUTRAL), c = this.core;
    if (!v) return;
    const p = c.place(x, y);
    if (p.gain < 0.05 || !c.room('minor') || !c.deathLimit.take()) return;
    const ctx = this.ctx, s = ctx.createBufferSource(), g = ctx.createGain(), pan = ctx.createStereoPanner();
    s.buffer = v.shells[(Math.random() * v.shells.length) | 0];
    s.playbackRate.value = ((0.88 + Math.random() * 0.27) * 1) / n ** 0.12;
    g.gain.value = this.parts.shells! * Math.min(0.8, 0.3 * Math.sqrt(n)) * Math.min(1, p.gain * 2.4);
    pan.pan.value = (p.pan / 0.8) * this.width;
    s.connect(g).connect(pan).connect(this.world!);
    c.voices++;
    s.onended = () => {
      c.voices--;
      pan.disconnect();
    };
    s.start();
  }

  update(w: World, dt: number, time: number, won: number): void {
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
    // Rush is played from near the map view: lose less there
    const drop = w.rules.small ? 18 : 10;
    const set = (p: AudioParam, v: number, k = 0.08) => p.setTargetAtTime(v, t, k);
    set(this.world!.gain, paused ? 0 : dB(4 * ss(9, 24, px) - 8 * (1 - g) - drop * a) * hush, hush < 1 ? 0.05 : 0.12);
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
    const music = won ? 1 : duck * (1 - 0.92 * a);
    set(c.buses.music.gain, curve(vol.music) * music, music < 0.5 ? 0.35 : 1.6);
    set(c.buses.ambience.gain, curve(vol.ambience) * (this.parts.garden ? 1 : (1 - 0.8 * g) * (1 - a)), 0.5);

    this.since += dt;
    if (this.since >= 0.1) {
      this.since = 0;
      this.listen(w, t, paused);
    }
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
      const near = p.outside === 0 ? 1 : Math.min(1, p.gain * 0.6);
      if (near < 0.03) continue;
      if (fighting) {
        const f = w.wild[i] ? NEUTRAL : w.owner[i];
        engaged[f] += near;
        panX[f] += near * p.pan;
        seen[f] += near;
        if (w.hp[i] < UNIT_HALF[w.kind[i]]) hurt[f] += near;
        if (p.outside === 0) on++;
      } else if (p.outside === 0) {
        march += w.kind[i] === Kind.Tank ? 3 : 1;
        speed += Math.sqrt(v2);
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
    this.wait -= 0.1;
    if (this.notes.length && this.wait < 0) {
      this.wait = 0.3;
      const seats = w.factions.filter((f) => f.active && f.id < NEUTRAL), total = w.nests.length;
      let alive = 0;
      for (const f of seats) if (!f.eliminated) alive++;
      seats.forEach((f, i) => {
        const note = this.notes[i];
        if (!note) return;
        let n = 0, x = 0;
        for (const q of w.nests) if (q.owner === f.id) n++, (x += q.x);
        const level = f.eliminated || !n || paused ? 0 : Math.min(0.06, 0.03 * Math.sqrt((n / total) * Math.max(1, alive)) * 1.4) * (0.12 + 0.88 * this.a);
        // dying takes its note down a tone as it goes, once
        set(note.gain.gain, this.parts.census! * level, level ? 0.5 : 1.2);
        note.o.forEach((o, k) => set(o.frequency, c.note(note.deg) * (k + 1) * (f.eliminated ? 0.89 : 1), f.eliminated ? 1.5 : 0.8));
        if (n) set(note.pan.pan, ((x / n / w.width) * 2 - 1) * 0.7, 0.5);
      });
    }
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
    this.loud = false;
    this.fight = 0;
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
    for (const n of this.notes) end(n.gain, n.o);
    if (this.wind) end(this.wind.gain, this.wind.srcs), end(this.wind.leaves, []);
    this.species.clear();
    this.feet = this.wind = null;
    this.rustle = [];
    this.notes = [];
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
