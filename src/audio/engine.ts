import { escalationOf } from '../sim/playtest';
import type { World } from '../sim/world';
import { Ambience } from './ambience';
import { Music, type MusicMode, type SchedulerStats } from './music';
import { audioProfile, audioQuality, setAudioQuality, type AudioQuality } from './quality';
import { CLASSIC, themeById, themeForSeed, type Theme } from './music/themes';
import { readJson, writeJson } from '../common/storage';
import { bloomSfx, type BloomSfx } from './sfx/bloom';
import { AUDIO_OFF, SfxCore, impulse, type Listener, type Placement } from './sfx/core';
import { dominationSfx, type DominationSfx } from './sfx/domination';
import { livingSfx, type LivingSfx } from './sfx/living';
import type { RunmapSfx } from './sfx/runmap';
import { uiSfx, type UiSfx } from './sfx/ui';
import { worldSfx, type WorldSfx } from './sfx/world';

export type { Listener, Placement } from './sfx/core';

export type VolumeKind = 'master' | 'sfx' | 'ambience' | 'music';
export type Volumes = Record<VolumeKind, number>;

const DEFAULT_VOLUMES: Volumes = { master: 0.8, sfx: 0.8, ambience: 0.7, music: 0.6 };

/** `?theme=<id>` forces a theme, to audition them. */
const URL_THEME = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('theme');

/** What the `?audiodebug` overlay shows. */
export interface AudioStats {
  quality: AudioQuality;
  level: string;
  latencyHint: string;
  state: string;
  sampleRate: number;
  baseLatency: number;
  outputLatency: number;
  voices: number;
  softCap: number;
  hardCap: number;
  /** sounds not played because of the voice cap, since the last read */
  dropped: number;
  /** audio-thread underruns since the last read (Chrome only; null elsewhere) */
  underruns: { events: number; ms: number } | null;
  off: string[];
  music: SchedulerStats | null;
}

/**
 * Procedural, camera-aware audio. Sounds are panned by screen position and
 * get quieter, darker and more reverberant the further they are off-screen.
 * Buses: sfx, ambience, music -> compressor -> master.
 *
 * This class is what the game calls: settings, the theme, the per-frame
 * update, and one method per sound effect. The effects are written in sfx/,
 * one module per part of the game, on top of sfx/core.ts; the constructor
 * copies them onto the engine, and this interface gives them their types.
 * The run map's load with the campaign, which adds them (app/campaign.ts).
 */
export interface AudioEngine extends UiSfx, WorldSfx, LivingSfx, BloomSfx, DominationSfx, RunmapSfx {}

export class AudioEngine {
  private readonly sfx = new SfxCore(() => this.theme);
  private ambience: Ambience | null = null;
  private music: Music | null = null;
  private bloom = 0;
  /** suspended by us because the page is hidden */
  private asleep = false;
  private lastUnderrun = { events: 0, secs: 0 };
  private nearLevel = 0;
  private farLevel = 0;
  private tension = 0;

  muted = false;
  volumes: Volumes = { ...DEFAULT_VOLUMES };
  /** 'auto' (a theme per match) or a pinned theme id */
  themePin = 'auto';
  /** the theme the game asked for, applied once the context exists */
  private wanted: Theme = CLASSIC;
  private seed: number | null = null;

  constructor() {
    const c = this.sfx;
    Object.assign(this, uiSfx(c), worldSfx(c), livingSfx(c), bloomSfx(c), dominationSfx(c));
    readJson('swarm.audio', (saved) => {
      this.volumes = { ...DEFAULT_VOLUMES, ...saved.volumes };
      this.muted = !!saved.muted;
      if (typeof saved.theme === 'string' && (saved.theme === 'auto' || themeById(saved.theme))) this.themePin = saved.theme;
    }, undefined);
  }

  /** Add a part's effects, from a chunk loaded later. */
  add(sfx: (c: SfxCore) => object): void {
    Object.assign(this, sfx(this.sfx));
  }

  get ready(): boolean {
    return !!this.sfx.ctx;
  }

  /** Must be called from a user gesture (browser autoplay rules). */
  unlock(): void {
    if (this.sfx.ctx) {
      this.resume();
      return;
    }
    try {
      let ctx: AudioContext;
      try {
        ctx = new AudioContext({ latencyHint: this.sfx.profile.latencyHint });
      } catch {
        ctx = new AudioContext();
      }
      this.build(ctx);
    } catch {
      this.sfx.ctx = null;
    }
  }

  /**
   * Phones suspend or interrupt the context (a call, another app, the iOS
   * silent switch). Try to resume; if the browser wants a gesture, the next
   * pointerdown calls unlock() again. The music skips ahead after a stall.
   */
  resume(): void {
    const ctx = this.sfx.ctx;
    const st = ctx?.state as string | undefined;
    if (st === 'suspended' || st === 'interrupted') void ctx!.resume().catch(() => {});
  }

  /**
   * The page went to the background or came back. Hidden, the timers that
   * drive the music are throttled to about once a second, so it can't keep
   * time: suspend the whole context rather than let it stutter, and resume
   * on return.
   */
  setHidden(hidden: boolean): void {
    const ctx = this.sfx.ctx;
    if (!ctx) return;
    if (hidden && ctx.state === 'running') {
      this.asleep = true;
      void ctx.suspend().catch(() => {});
    } else if (!hidden && this.asleep) {
      this.asleep = false;
      this.resume();
    }
  }

  get quality(): AudioQuality {
    return audioQuality();
  }

  /** Change the quality live. The output buffer size only changes on reload. */
  setQuality(q: AudioQuality): void {
    setAudioQuality(q);
    const c = this.sfx;
    const old = c.profile;
    // A context's buffer size is fixed once made: keep reporting the one in use.
    c.profile = c.ctx ? { ...audioProfile(), latencyHint: old.latencyHint } : audioProfile();
    c.deathLimit.set(...c.profile.deaths);
    if (this.music) this.music.lookahead = c.profile.lookahead;
    if (c.ctx && c.conv && c.profile.reverb !== old.reverb) c.conv.buffer = impulse(c.ctx, c.profile.reverb);
  }

  private build(ctx: AudioContext): void {
    const c = this.sfx;
    c.build(ctx);
    if (!AUDIO_OFF.has('ambience')) this.ambience = new Ambience(ctx, c.buses.ambience, c.reverbIn);
    if (!AUDIO_OFF.has('music')) {
      this.music = new Music(ctx, c.buses.music, c.reverbIn, AUDIO_OFF);
      this.music.lookahead = c.profile.lookahead;
      this.music.setTheme(this.wanted);
      this.music.start();
    }
    this.applyVolumes();
  }

  // ---- settings ------------------------------------------------------------

  setMuted(m: boolean): void {
    this.muted = m;
    this.applyVolumes();
    this.save();
  }

  setVolume(kind: VolumeKind, v: number): void {
    this.volumes[kind] = Math.max(0, Math.min(1, v));
    this.applyVolumes();
    this.save();
  }

  /**
   * Pick the score's theme: the signature theme on the menu (seed null), one
   * from the match seed in a game. A pinned theme or `?theme=` wins.
   */
  useTheme(seed: number | null): void {
    this.seed = seed;
    const forced = themeById(URL_THEME ?? '') ?? themeById(this.themePin);
    this.wanted = forced ?? (seed === null ? CLASSIC : themeForSeed(seed));
    this.music?.setTheme(this.wanted);
  }

  /** Pin a theme ('auto' for one per match); it plays straight away. */
  setTheme(id: string): void {
    this.themePin = id === 'auto' || themeById(id) ? id : 'auto';
    this.save();
    this.useTheme(this.seed);
  }

  /** The theme that's sounding (changes on the bar after a switch). */
  get theme(): Theme {
    return this.music?.key.theme ?? this.wanted;
  }

  private applyVolumes(): void {
    const c = this.sfx;
    if (!c.ctx) return;
    const t = c.ctx.currentTime;
    // Perceptual-ish curve so sliders feel even.
    const curve = (v: number) => v * v;
    c.master.gain.setTargetAtTime(this.muted ? 0 : curve(this.volumes.master), t, 0.05);
    c.buses.sfx.gain.setTargetAtTime(curve(this.volumes.sfx), t, 0.05);
    c.buses.ambience.gain.setTargetAtTime(curve(this.volumes.ambience), t, 0.05);
    c.buses.music.gain.setTargetAtTime(curve(this.volumes.music), t, 0.05);
  }

  private save(): void {
    writeJson('swarm.audio', { volumes: this.volumes, muted: this.muted, theme: this.themePin });
  }

  // ---- spatial ---------------------------------------------------------------

  setListener(l: Listener | null): void {
    this.sfx.listener = l;
  }

  /**
   * How far the camera is "above" the map: 0 when zoomed in close (about 3x
   * the fit zoom or more), 1 at the full-map view, a bit more past it.
   */
  height(): number {
    return this.sfx.height();
  }

  /** Overall loudness from camera height: ~0.5 at full-map zoom, 1 up close. */
  heightGain(): number {
    return this.sfx.heightGain();
  }

  place(x: number, y: number): Placement {
    return this.sfx.place(x, y);
  }

  // ---- per frame -------------------------------------------------------------

  /**
   * Drive the battle beds, ambience and music from the world as the camera sees it.
   * `human` is -1 on the menu.
   */
  update(dt: number, w: World | null, human: number, mode: MusicMode): void {
    const active = mode === 'menu' || mode === 'play';
    const c = this.sfx;
    if (!c.ctx) return;
    c.deathLimit.refill(dt);
    c.spawnLimit.refill(dt);

    let near = 0, far = 0, danger = 0, escal = 0, dom = 0;
    if (w && active && c.listener) {
      // Sample beams: weight by placement. Cap work for huge fights.
      const step = Math.max(1, Math.floor(w.beamCount / 400));
      for (let k = 0; k < w.beamCount; k += step) {
        const t = w.beams[k * 2 + 1];
        const p = c.place(w.x[t], w.y[t]);
        if (p.outside === 0) near += step;
        else far += step * p.gain * 4;
      }
      if (human >= 0) {
        for (const n of w.nests) if (n.owner === human && n.contested) danger = 1;
      }
      escal = escalationOf(w);
      for (let t = 0; t < w.domTicks.length; t++) if (w.domTicks[t] > 0) dom = 1;
    }
    const k = 1 - Math.exp(-dt * 3);
    this.nearLevel += (Math.min(1, near / 220) - this.nearLevel) * k;
    this.farLevel += (Math.min(1, far / 900) - this.farLevel) * k;
    const t = c.ctx.currentTime;
    const beds = AUDIO_OFF.has('sfx') ? 0 : 1;
    c.nearBed.gain.gain.setTargetAtTime(beds * this.nearLevel * 0.12 * c.heightGain(), t, 0.1);
    c.nearBed.filter.frequency.setTargetAtTime(800 + this.nearLevel * 900, t, 0.2);
    c.farBed.gain.gain.setTargetAtTime(beds * this.farLevel * 0.35, t, 0.2);

    this.tension += (Math.min(1, this.nearLevel * 0.8 + this.farLevel * 0.35 + danger * 0.35) - this.tension) * (1 - Math.exp(-dt * 0.8));
    const musicOn = mode === 'ended' || this.muted ? 0 : Math.min(1, this.volumes.music * 1.5);
    this.ambience?.setRoot(this.theme.root);
    this.ambience?.update(dt, { tension: this.tension, danger, escalation: escal, inGame: human >= 0, music: musicOn, paused: mode === 'paused' });
    // The Bloom: set by the run map, or read from a campaign battle (its swarms, its heart).
    const bloom = w && mode !== 'menu' ? (w.heart ? 1 : w.events?.spec.params.bloom ? 0.6 : 0) : this.bloom;
    this.music?.update(dt, { mode, tension: this.tension, danger, escalation: escal, domination: dom, bloom });
  }

  /** For the `?audiodebug` overlay; resets the per-window counters. */
  stats(): AudioStats {
    const c = this.sfx;
    const ctx = c.ctx;
    const s: AudioStats = {
      quality: audioQuality(),
      level: c.profile.level,
      latencyHint: String(c.profile.latencyHint),
      state: ctx?.state ?? 'locked',
      sampleRate: ctx?.sampleRate ?? 0,
      baseLatency: ctx?.baseLatency ?? 0,
      outputLatency: (ctx as AudioContext & { outputLatency?: number })?.outputLatency ?? 0,
      voices: c.voices,
      softCap: c.profile.softCap,
      hardCap: c.profile.hardCap,
      dropped: c.dropped,
      underruns: this.underruns(),
      off: [...AUDIO_OFF],
      music: this.music?.takeStats() ?? null,
    };
    c.dropped = 0;
    return s;
  }

  /** Underruns since the last call, from Chrome's playbackStats (null where it's missing). */
  private underruns(): { events: number; ms: number } | null {
    const ps = (this.sfx.ctx as (AudioContext & { playbackStats?: { underrunEvents: number; underrunDuration: number } }) | null)?.playbackStats;
    if (!ps) return null;
    const d = { events: ps.underrunEvents - this.lastUnderrun.events, ms: (ps.underrunDuration - this.lastUnderrun.secs) * 1000 };
    this.lastUnderrun = { events: ps.underrunEvents, secs: ps.underrunDuration };
    return d;
  }

  /** How close the Bloom is on the run map (0..1); the menu score darkens with it. */
  setBloom(v: number): void {
    this.bloom = Math.max(0, Math.min(1, v));
  }
}
