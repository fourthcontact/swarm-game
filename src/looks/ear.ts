/**
 * How a match sounds (#456). The ear hangs over the middle of the view, as high
 * as the camera. What it hears falls off with distance on the ground, whether or
 * not it is on screen, and with height: up close one fight, from the whole map
 * next to nothing. battle.ts makes the fight; the game's own effects still play,
 * heard the same way.
 */
import type { AppContext } from '../app/context';
import type { SfxCore } from '../audio/sfx/core';
import { NEUTRAL } from '../sim/constants';
import type { World } from '../sim/world';
import { Battle, panFor, type Guns, type Place, type Spot } from './battle';
import { bodySize } from './hooks';
import { soundPowers } from './powers';
import type { Level } from './look';

export interface EarParts {
  /** a soft pop for a death, in the dead one's color */
  shells: number;
  /** the laser fight (battle.ts) */
  guns: Guns;
  /** how much of the music is left from the whole map, 0..1 */
  score: number;
  /** how far the music steps back from a fight, dB */
  step: number;
}

const ss = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const dB = (v: number) => 10 ** (v / 20);

/** a death's pitch by color, before it is brought down: Cyan, Magenta, Lime, Amber, Violet, Coral */
const PITCH = [2660, 1080, 3590, 800, 1460, 1970];

/** How far the ear reaches, in map units, and how much is left of a sound right under it. `css`: CSS px a map unit. */
export function hearing(css: number): { reach: number; left: number } {
  const up = 1 / css;
  return { reach: 100 + 110 * up, left: 1 / (1 + up * up) ** 2 };
}
/** What a sound `d` map units from the ear keeps of itself. */
export const heard = (d: number, reach: number): number => Math.exp(-((d / reach) ** 2));

/** Add a damped sine. */
function ping(d: Float32Array, at: number, rate: number, f: number, decay: number, vol: number): void {
  const n = Math.floor(decay * 5 * rate), s = Math.floor(at * rate);
  const w = (2 * Math.PI * f) / rate, k = Math.exp(-1 / (decay * rate));
  let e = vol;
  for (let i = 0; i < n && s + i < d.length; i++, e *= k) d[s + i] += Math.sin(w * i) * e;
}

/** One dot going: a soft, low pop. (A dry crack at first; it cut through everything.) */
function crack(ctx: BaseAudioContext, faction: number): AudioBuffer {
  const sr = ctx.sampleRate, buf = ctx.createBuffer(1, Math.floor(0.07 * sr), sr), d = buf.getChannelData(0);
  const f = (260 + 0.12 * PITCH[faction % 6] * (faction >= 6 ? 1.16 : 1)) * (0.94 + Math.random() * 0.12);
  ping(d, 0, sr, f, 0.014, 1);
  ping(d, 0, sr, f * 1.5, 0.008, 0.35);
  for (let i = 0; i < 0.003 * sr; i++) d[i] *= i / (0.003 * sr);
  let top = 0;
  for (const v of d) top = Math.max(top, Math.abs(v));
  for (let i = 0; i < d.length; i++) d[i] *= 0.5 / top;
  return buf;
}

export class Ear {
  on = true;
  private level: Level = 'full';
  private core: SfxCore;
  private world: GainNode | null = null;
  private hp!: BiquadFilterNode;
  private lp!: BiquadFilterNode;
  /** pops, by color */
  private readonly pops = new Map<number, AudioBuffer[]>();
  private battle: Battle | null = null;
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
  private since = 1;
  /** how many fight near the ear */
  private fight = 0;
  private hushUntil = -1;
  private lastHush = -99;
  private quietSince = -1;
  private loud = false;
  private width = 0.95;
  private time = 0;
  private game: AppContext['state']['game'] = null;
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
      const s = this.spot.at(x, y, this.here);
      p.pan = 0.8 * panFor(s.dx, s.dy, this.up);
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
    sfx.death = () => {};
    const powers = soundPowers(sfx, c, () => this.battle, () => this.app.state.game?.world ?? null);
    this.restore = [
      powers,
      () => (delete own.spatial, delete own.place),
      () => (sfx.death = death),
      () => ((c.nearBed = this.beds!.near), (c.farBed = this.beds!.far)),
      () => c.reverbIn.gain.setTargetAtTime(1, ctx.currentTime, 0.2),
      () => sfx['applyVolumes'](),
    ];
  }

  /** One slow thing a call, so a match's sounds are made over a few frames. */
  private make(w: World): void {
    for (const f of [...w.factions.filter((x) => x.active).map((x) => x.id), NEUTRAL]) {
      if (this.pops.has(f)) continue;
      this.pops.set(f, [0, 1, 2, 3].map(() => crack(this.ctx, f === NEUTRAL ? 3 : f)));
      return;
    }
    this.battle ??= new Battle(this.core, this.world!, this.parts.guns, this.spot, () => this.level === 'low' || this.core.profile.level === 'low');
  }

  /** The dead of this frame, as shells; a color's end, as a held breath. */
  tap(w: World): void {
    if (!this.on || !this.world) return;
    if (w.deaths.length) {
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
    const v = this.pops.get(f) ?? this.pops.get(NEUTRAL), c = this.core;
    if (!v) return;
    const p = c.place(x, y);
    if (p.gain < 0.08 || !c.room('minor') || !c.deathLimit.take()) return;
    const ctx = this.ctx, s = ctx.createBufferSource(), g = ctx.createGain(), pan = ctx.createStereoPanner();
    // deaths come in bursts: a few soft pops say it, one each would bury the rest
    this.battle?.cry(x, y, f);
    this.popAt = this.time + 0.16 + Math.random() * 0.12;
    s.buffer = v[(Math.random() * v.length) | 0];
    s.playbackRate.value = (0.88 + Math.random() * 0.27) / n ** 0.12;
    g.gain.value = this.parts.shells * Math.min(0.4, 0.2 * n ** 0.3) * Math.min(1, p.gain * 2) * Math.sqrt(this.left);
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
    const g = ss(2.5, 9, px), a = 1 - ss(1.05, 2.1, cam.zoom / cam.fitZoom);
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
    const music = won ? 1 : duck * (1 - (1 - this.parts.score) * a);
    set(c.buses.music.gain, curve(vol.music) * music, music < 0.5 ? 0.35 : 1.6);
    set(c.buses.ambience.gain, curve(vol.ambience) * (1 - 0.8 * g) * (1 - a), 0.5);

    this.since += dt;
    if (this.since >= 0.1) {
      this.since = 0;
      this.listen(w);
    }
    this.battle?.update(w, dt, shots, paused);
  }

  /** Ten times a second: how big the fight near the ear is. */
  private listen(w: World): void {
    let on = 0;
    for (let i = 0; i < w.n; i++) {
      if (!w.alive[i] || !w.engaged[i]) continue;
      const near = this.near(w.x[i], w.y[i]);
      if (near >= 0.05) on += near;
    }
    this.fight = on;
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
    this.battle?.stop();
    this.battle = null;
    this.pops.clear();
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
