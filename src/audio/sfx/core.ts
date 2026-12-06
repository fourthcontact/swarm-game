/**
 * What every sound effect shares: the context and its buses, where a sound
 * sits for the camera, the voice caps, and the two primitives (`tone`,
 * `noise`) the effects are built from. The effects themselves are in the
 * modules beside this one; `AudioEngine` (../engine.ts) is what the game calls.
 */

import { mapSemi, type Theme } from '../music/themes';
import { admit, audioProfile, parseAudioOff, type AudioProfile, type Priority } from '../quality';

/** What the audio needs to know about the camera. */
export interface Listener {
  toScreenInto(wx: number, wy: number, out: Float64Array): Float64Array;
  viewW: number;
  viewH: number;
  zoom: number;
  fitZoom: number;
}

export interface Placement {
  pan: number;
  gain: number;
  cutoff: number;
  /** reverb send: distant sounds are wetter */
  wet: number;
  /** 0 in view, grows with distance off-screen (in half-viewports) */
  outside: number;
}

/** Per-faction register and timbre, so colors are distinguishable by ear. */
export const VOICE: { octave: number; type: OscillatorType }[] = [
  { octave: 2, type: 'sine' },
  { octave: 2, type: 'triangle' },
  { octave: 3, type: 'sine' },
  { octave: 1, type: 'triangle' },
  { octave: 3, type: 'triangle' },
  { octave: 1, type: 'sine' },
  // Giant maps' colors 6..11 (#389): the first six registers, in square and sawtooth
  { octave: 2, type: 'square' },
  { octave: 2, type: 'sawtooth' },
  { octave: 3, type: 'square' },
  { octave: 1, type: 'sawtooth' },
  { octave: 3, type: 'sawtooth' },
  { octave: 1, type: 'square' },
  // neutral
  { octave: 0, type: 'sine' },
];
const A = 220;
export const hz = (semi: number) => A * Math.pow(2, semi / 12);
/** `?audiooff=music,ambience,reverb,sfx` switches parts off, to find what a device struggles with (#118). */
export const AUDIO_OFF = parseAudioOff(typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('audiooff'));

/** Token bucket so dense fights stay a texture, not a wall of noise. */
export class RateLimit {
  private tokens: number;
  constructor(private perSec: number, private burst: number) {
    this.tokens = burst;
  }
  set(perSec: number, burst: number): void {
    this.perSec = perSec;
    this.burst = burst;
    this.tokens = Math.min(this.tokens, burst);
  }
  refill(dt: number): void {
    this.tokens = Math.min(this.burst, this.tokens + dt * this.perSec);
  }
  take(): boolean {
    if (this.tokens < 1) return false;
    this.tokens--;
    return true;
  }
}

/** Generated impulse response: stereo decaying noise. */
export function impulse(ctx: AudioContext, secs: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * secs);
  const ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
  }
  return ir;
}

/**
 * How far the camera is "above" the map: 0 when zoomed in close (about 3x
 * the fit zoom or more), 1 at the full-map view, a bit more past it.
 */
export function heightOf(l: Listener | null): number {
  if (!l) return 0.5;
  return Math.max(0, Math.min(1.3, (l.fitZoom / l.zoom - 0.33) / 0.67));
}

/** Where a sound at a world point sits for the camera. `pt` is scratch. */
export function placeFor(l: Listener | null, x: number, y: number, pt: Float64Array): Placement {
  if (!l) return { pan: 0, gain: 1, cutoff: 18000, wet: 0.15, outside: 0 };
  const p = l.toScreenInto(x, y, pt);
  const sx = p[0], sy = p[1];
  const nx = (sx / l.viewW) * 2 - 1;
  const ny = (sy / l.viewH) * 2 - 1;
  const outside = Math.max(0, Math.max(Math.abs(nx), Math.abs(ny)) - 1);
  // Higher camera: quieter, a little duller and more distant.
  const h = heightOf(l);
  return {
    pan: Math.max(-1, Math.min(1, nx)) * 0.8,
    gain: 1 / (2 + h) / Math.pow(1 + outside * 2.2, 2),
    cutoff: Math.max(500, 18000 / (1 + outside * 7) / (1 + h * 0.8)),
    wet: 0.12 + h * 0.12 + Math.min(0.6, outside * 0.45),
    outside,
  };
}

/** Buses: sfx, ambience, music -> compressor -> master. */
export class SfxCore {
  ctx: AudioContext | null = null;
  master!: GainNode;
  buses!: Record<'sfx' | 'ambience' | 'music', GainNode>;
  reverbIn!: GainNode;
  conv: ConvolverNode | null = null;
  private noiseBuf!: AudioBuffer;
  nearBed!: { gain: GainNode; filter: BiquadFilterNode };
  farBed!: { gain: GainNode; filter: BiquadFilterNode };
  listener: Listener | null = null;
  /** Scratch for place(), which runs per positioned sound (#379). */
  private readonly pt = new Float64Array(2);
  private last = new Map<string, number>();
  profile: AudioProfile = audioProfile();
  deathLimit = new RateLimit(...this.profile.deaths);
  spawnLimit = new RateLimit(3, 2);
  /** one-shot sound sources playing now */
  voices = 0;
  dropped = 0;
  /** placement chains and how many sources still feed each, so they can be let go */
  private chains = new Map<AudioNode, { n: number; g: GainNode }>();

  /** `themeOf` reads the theme that's sounding: effects play in its key. */
  constructor(private readonly themeOf: () => Theme) {}

  /** Build the graph on a new context: compressor, master, buses, reverb, noise and the battle beds. */
  build(ctx: AudioContext): void {
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 12;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.25;
    this.master = ctx.createGain();
    comp.connect(this.master).connect(ctx.destination);

    const bus = () => {
      const g = ctx.createGain();
      g.connect(comp);
      return g;
    };
    this.buses = { sfx: bus(), ambience: bus(), music: bus() };

    // Reverb: the costliest node, so its tail is shorter on Low quality.
    // Switched off, the sends go into a gain that leads nowhere.
    this.reverbIn = ctx.createGain();
    if (!AUDIO_OFF.has('reverb')) {
      const conv = (this.conv = ctx.createConvolver());
      conv.buffer = impulse(ctx, this.profile.reverb);
      const wet = ctx.createGain();
      wet.gain.value = 0.55;
      this.reverbIn.connect(conv).connect(wet).connect(comp);
    }

    // Shared noise for beds and transients.
    const nlen = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, nlen, ctx.sampleRate);
    const nd = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < nlen; i++) nd[i] = Math.random() * 2 - 1;

    // Battle beds: crackle for fights in view, muffled rumble for fights elsewhere.
    this.nearBed = this.bed('bandpass', 1000, 0.8, 0.25);
    this.farBed = this.bed('lowpass', 260, 0.7, 0.5);
  }

  private bed(type: BiquadFilterType, freq: number, q: number, send: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(this.buses.sfx);
    const s = ctx.createGain();
    s.gain.value = send;
    gain.connect(s).connect(this.reverbIn);
    src.start();
    return { gain, filter };
  }

  get theme(): Theme {
    return this.themeOf();
  }

  /** A pitch written in A minor, moved into the current theme. */
  note(semi: number): number {
    return hz(mapSemi(this.theme, semi));
  }

  // ---- spatial ---------------------------------------------------------------

  height(): number {
    return heightOf(this.listener);
  }

  /** Overall loudness from camera height: ~0.5 at full-map zoom, 1 up close. */
  heightGain(): number {
    return 1 / (2 + this.height());
  }

  place(x: number, y: number): Placement {
    return placeFor(this.listener, x, y, this.pt);
  }

  /** Route a source through a placement: filter -> pan -> gain -> sfx (+ reverb send). */
  private spatial(p: Placement, vol: number, t: number, dur: number): AudioNode {
    const ctx = this.ctx!;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = p.cutoff;
    const pan = ctx.createStereoPanner();
    pan.pan.value = p.pan;
    const g = ctx.createGain();
    g.gain.value = vol * p.gain;
    filter.connect(pan).connect(g).connect(this.buses.sfx);
    const send = ctx.createGain();
    send.gain.value = p.wet;
    g.connect(send).connect(this.reverbIn);
    // Let the graph go once the last source feeding it ends (see track()).
    // If the cap dropped every source, nothing will end: let it go now.
    const chain = { n: 0, g };
    this.chains.set(filter, chain);
    queueMicrotask(() => {
      if (chain.n === 0) this.release(filter);
    });
    return filter;
  }

  private release(out: AudioNode): void {
    const chain = this.chains.get(out);
    if (!chain) return;
    this.chains.delete(out);
    chain.g.disconnect();
  }

  // ---- voice caps ------------------------------------------------------------

  /** A one-shot source may start: under the hard cap, and effects not switched off. */
  private open(): boolean {
    if (AUDIO_OFF.has('sfx')) return false;
    if (admit(this.voices, 'major', this.profile)) return true;
    this.dropped++;
    return false;
  }

  /** Count a source while it plays, and free its placement chain after the last one. */
  private track(src: AudioScheduledSourceNode, out: AudioNode): void {
    this.voices++;
    const chain = this.chains.get(out);
    if (chain) chain.n++;
    src.onended = () => {
      this.voices--;
      // The reverb tail rings on inside the convolver, so the chain can go now.
      if (chain && --chain.n === 0) this.release(out);
    };
  }

  /** Minor sounds (they come in bulk) give way first when many are playing. */
  room(priority: Priority): boolean {
    if (admit(this.voices, priority, this.profile)) return true;
    this.dropped++;
    return false;
  }

  throttle(key: string, ms: number): boolean {
    const now = performance.now();
    if ((this.last.get(key) ?? -1e9) + ms > now) return false;
    this.last.set(key, now);
    return true;
  }

  // ---- primitives ------------------------------------------------------------

  tone(
    out: AudioNode,
    freq: number,
    dur: number,
    type: OscillatorType,
    vol: number,
    opts: { slide?: number; delay?: number; attack?: number } = {},
  ): void {
    if (!this.open()) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime + (opts.delay ?? 0);
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (opts.slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * opts.slide), t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + (opts.attack ?? 0.006));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out);
    this.track(o, out);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  noise(out: AudioNode, dur: number, vol: number, type: BiquadFilterType, from: number, to: number, delay = 0): void {
    if (!this.open()) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, to), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(out);
    this.track(src, out);
    src.start(t, Math.random() * 1.5, dur + 0.05);
  }

  /** Non-positional UI output (center, dry). */
  get ui(): AudioNode {
    return this.buses.sfx;
  }

  /** The output for a sound at a world point, or null when it's too quiet there to bother. */
  at(x: number, y: number, vol: number, dur: number, minGain = 0.02): AudioNode | null {
    if (!this.ctx) return null;
    const p = this.place(x, y);
    if (p.gain < minGain) return null;
    return this.spatial(p, vol, this.ctx.currentTime, dur);
  }
}
