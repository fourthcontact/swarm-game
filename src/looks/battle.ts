/**
 * How a tiny war is mixed (#456). Every sound has a place: each frame, a few of
 * the things that just happened near the ear are given a voice where they
 * happened. A shot leaves its shooter and lands on its target; feet and
 * cries come from the dots that make them. The shots are the ones you see. How
 * many you hear follows the size of the fight, up to a ceiling: past it the
 * fight grows by volleys, hums and level. ear.ts decides what is near.
 */
import type { SfxCore } from '../audio/sfx/core';
import { Kind } from '../sim/constants';
import type { World } from '../sim/world';
import { el } from '../ui/common/dom';
import { blast, charge, feet, hit, hum, LOOP, NEST, roll, shot, voice, volley } from './shots';

export interface Mix { id: string; name: string; say: string;
  shots: number; volleys: number; hum: number; hits: number; feet: number; roll: number;
  /** fighting beyond the ear's reach, muffled, from the side it is on */
  afar: number;
  voices: number }
/** What the panel's Battle row offers. `was`: the one pew of before, to compare. */
export const MIXES: Mix[] = [
  { id: 'was', name: 'Before', say: 'One pew, seven a second at most.', shots: 0, volleys: 0, hum: 0, hits: 0, feet: 0, roll: 0, afar: 0, voices: 0 },
  { id: 'lasers', name: 'Lasers', say: 'Shots and where they land. The clearest.', shots: 1, volleys: 0.6, hum: 0.6, hits: 1, feet: 0, roll: 0, afar: 0, voices: 0 },
  { id: 'war', name: 'War', say: 'Lasers, marching feet, a low roll, and far fighting off to its side.', shots: 1, volleys: 1, hum: 1, hits: 1, feet: 1, roll: 0.6, afar: 1, voices: 0 },
  { id: 'voices', name: 'War + voices', say: 'War, with tiny shouts and cries up close.', shots: 0.9, volleys: 1, hum: 0.8, hits: 1, feet: 1, roll: 0.6, afar: 1, voices: 1 },
];
let mix = MIXES[2];
/** place sounds for headphones: in front, behind and to the side, not just left to right */
let phones = false;
export const battleMix = (): Mix => mix;
export const setBattleMix = (id: string): void => void (mix = MIXES.find((m) => m.id === id) ?? mix);
export const setHeadphones = (on: boolean): void => void (phones = on);

/** The panel's row. `?battle=<id>` starts on one, `?headphones` with them on. */
export function battleRow(): HTMLElement {
  const q = new URLSearchParams(location.search);
  setBattleMix(q.get('battle') ?? '');
  setHeadphones(q.has('headphones'));
  const row = el(`<div class="looks-row"><b>Battle</b>${MIXES.map((m) => `<button data-battle="${m.id}" title="${m.say}">${m.name}</button>`).join('')}<button data-battle="" title="Places sounds in front and behind as well. For headphones only.">Headphones</button></div>`);
  const sync = () => row.querySelectorAll<HTMLElement>('button').forEach((b) => b.classList.toggle('on', b.dataset.battle ? b.dataset.battle === mix.id : phones));
  row.addEventListener('click', (e) => {
    const id = (e.target as HTMLElement).dataset.battle;
    if (id) setBattleMix(id);
    else if (id === '') setHeadphones(!phones);
    sync();
  });
  sync();
  return row;
}

const ss = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Shots a second for `n` shooters near the ear, beams and all: in Tactical many are Spears. Three are a few separate shots; past about 80 it hardly grows. */
export const shotRate = (n: number, low: boolean): number => (low ? 10 : 18) * (1 - Math.exp(-n / 30));
/** Volleys a second: none until single shots no longer say how big it is. */
export const volleyRate = (n: number, low: boolean): number => (low ? 2 : 4.5) * ss(12, 60, n);
/** What each sound keeps as they pile up: a fight ten times the size is louder, not ten times louder. */
export const crowded = (n: number): number => (1 + n / 40) ** -0.35;
/** voices a fight may hold at once, well inside the caps in quality.ts */
export const voicesFor = (low: boolean): number => (low ? 10 : 26);

/** Left to right for something `dx`, `dy` map units from under the ear (screen directions), `up` units over the ground: the sine of its angle. */
export const panFor = (dx: number, dy: number, up: number): number => dx / Math.hypot(dx, dy, up);
/** How a sound `d` units off differs from one right under the ear, before the falloff: `near` 1 → 0, what is left of its top, Hz, and seconds late. */
export function depth(d: number, up: number): { near: number; top: number; late: number } {
  const near = 1 / (1 + (d / (up * 1.6)) ** 2);
  return { near, top: 1100 + 14000 * near ** 1.3, late: Math.min(0.12, d * 0.00035) };
}

/** What mix.ts draws: shots a second by kind (for a beam, pulses), and one bolt in how many is a tracer. */
export interface Guns { rate: (kind: number) => number; tracer: number }
const isBolt = (kind: number) => kind === Kind.Dot || kind === Kind.Swift;
/** The clock shots run on: it stops with the match, so they hang in the air on pause. What is seen and what is heard share it. */
export const shotClock = (was: number, dt: number, paused: boolean): number => (paused ? was : was + dt);

/** Did `s` (a slot, or a nest as in w.beams) fire between two moments, 1, and was it a tracer, 2? The same sums as `ray` in mix.ts. */
export function fired(g: Guns, kind: number, s: number, from: number, to: number): 0 | 1 | 2 {
  const rate = g.rate(kind), id = s < 0 ? 400 - s : s, beat = Math.floor(to * rate + id * 0.618);
  if (beat === Math.floor(from * rate + id * 0.618)) return 0;
  return isBolt(kind) && (beat + id) % g.tracer === 0 ? 2 : 1;
}

/** Where a point is for the ear. */
export interface Spot {
  /** what distance leaves of it, 0..1 */
  near: number;
  /** map units off, along the screen: right, and down (nearer the viewer) */
  dx: number; dy: number; d: number;
}
/** Where the ear is, as ear.ts has it. */
export interface Place {
  /** (reuses `out`) */
  at(x: number, y: number, out: Spot): Spot;
  /** what height leaves of any sound, 0..1 */
  left: number;
  /** how high the ear is, map units */
  up: number;
  /** how far it hears, map units */
  reach: number;
  /** how much of the stereo picture is used, 0..1 */
  width: number;
}
const spot = (): Spot => ({ near: 0, dx: 0, dy: 0, d: 0 });

/** A shot fired this frame that may be given a sound. */
interface Due { s: number; tag: string; kind: number; f: number; x: number; y: number; target: number; tracer: boolean; bolt: boolean; score: number }

/** Samples dealt so that none comes twice in a row. */
class Deal {
  readonly bufs: AudioBuffer[] = [];
  private last = -1;
  next(): AudioBuffer | null {
    const n = this.bufs.length;
    if (!n) return null;
    let k = (Math.random() * n) | 0;
    if (k === this.last) k = (k + 1) % n;
    return this.bufs[(this.last = k)];
  }
}

const LOW = 12000;
const HUMS = [Kind.Tank, Kind.Lancer, NEST];
const HUM_VOL = [0.13, 0.05, 0.1];
const KINDS = [Kind.Dot, Kind.Tank, Kind.Swift];
/** a second or so between things of a kind, never regular */
const gap = (rate: number) => Math.min(3, Math.max(0.3, -Math.log(1 - Math.random()))) / Math.max(0.1, rate);

export class Battle {
  private readonly out: GainNode;
  private readonly duck: GainNode;
  /** what the ground gives back: two short echoes, one a side. Far sounds are mostly this. */
  private readonly field: GainNode;
  private readonly deals = new Map<string, Deal>();
  private todo: (() => void)[] = [];
  private readonly known = new Set<number>();
  private loops: { src: AudioBufferSourceNode; gain: GainNode; pan: StereoPannerNode }[] = [];
  private live = 0;
  /** seconds to the next of each */
  private readonly next = { shot: 0, volley: 0, feet: 0, afar: 0, bark: 0, charge: 0, hit: 0 };
  private last = 0;
  /** shooters near the ear, each by how near, smoothed: the size of the fight; and as it was some seconds ago */
  size = 0;
  private slow = 0;
  private readonly n = [0, 0, 0];
  private readonly x = [0, 0, 0];
  private readonly s = spot();
  private readonly q = spot();

  constructor(private readonly core: SfxCore, private readonly to: AudioNode, private readonly guns: Guns, private readonly place: Place, private readonly low: () => boolean) {
    const ctx = core.ctx!, sr = ctx.sampleRate;
    this.out = ctx.createGain();
    this.duck = ctx.createGain();
    this.out.connect(this.duck).connect(to);
    this.field = ctx.createGain();
    const soft = ctx.createBiquadFilter();
    soft.type = 'lowpass';
    soft.frequency.value = 1900;
    this.field.connect(soft);
    for (const [secs, side] of [[0.019, -0.8], [0.031, 0.8]]) {
      const d = ctx.createDelay(0.1), p = ctx.createStereoPanner(), back = ctx.createGain();
      d.delayTime.value = secs;
      p.pan.value = side;
      back.gain.value = 0.32;
      soft.connect(d).connect(p).connect(this.out);
      d.connect(back).connect(d);
    }
    for (const [k, h] of HUMS.entries()) this.todo.push(() => (this.loops[k] = this.loop(hum(LOW, h))));
    this.todo.push(() => (this.loops[3] = this.loop(roll(LOW))));
    this.add('blast', 2, () => blast(sr));
    this.add('hit', 5, () => hit(sr, false));
    this.add('ring', 5, () => hit(sr, true));
    for (const k of KINDS) this.add(`feet${k}`, 4, () => feet(sr, k));
  }

  private buffer(d: Float32Array, rate = this.core.ctx!.sampleRate): AudioBuffer {
    const b = this.core.ctx!.createBuffer(1, d.length, rate);
    b.getChannelData(0).set(d);
    return b;
  }

  private add(key: string, count: number, make: () => Float32Array): void {
    const deal = new Deal();
    this.deals.set(key, deal);
    for (let k = 0; k < count; k++) this.todo.push(() => deal.bufs.push(this.buffer(make())));
  }

  /** (`d` at LOW samples a second: nothing in a loop is above 1 kHz, and at full rate one takes 40 ms to make) */
  private loop(d: Float32Array): Battle['loops'][number] {
    const ctx = this.core.ctx!, src = ctx.createBufferSource(), gain = ctx.createGain(), pan = ctx.createStereoPanner();
    src.buffer = this.buffer(d, LOW);
    src.loop = true;
    gain.gain.value = 0;
    src.connect(gain).connect(pan).connect(this.out);
    src.start(0, Math.random() * LOOP);
    return { src, gain, pan };
  }

  /** A color's kind fires for the first time: its samples go on the list. */
  meet(faction: number, kind: number): void {
    const id = faction * 16 + kind + 1;
    if (this.known.has(id)) return;
    this.known.add(id);
    const sr = this.core.ctx!.sampleRate, few = this.low() ? 0.5 : 1, tag = `${faction}.${kind}`;
    for (const far of [false, true]) for (const tracer of isBolt(kind) ? [false, true] : [false]) this.add(`${tag}.${far}.${tracer}`, Math.ceil((tracer ? 4 : 6) * few), () => shot(sr, { faction, kind, tracer, far }));
    this.add(`${tag}.v`, Math.ceil(4 * few), () => volley(sr, faction, kind));
    if (this.deals.has(`bark${faction}`)) return;
    this.add(`bark${faction}`, 6 * few, () => voice(sr, faction, 'bark'));
    this.add(`cry${faction}`, 6 * few, () => voice(sr, faction, 'fall'));
    this.add(`charge${faction}`, 2, () => charge(sr, faction));
  }

  /** Samples for something rare: made the first time it is wanted, one now and the rest over the next frames. */
  need(key: string, count: number, make: () => Float32Array): void {
    if (this.deals.has(key)) return;
    this.add(key, count, make);
    this.deals.get(key)!.bufs.push(this.buffer(make()));
    this.todo.pop();
  }

  /** One sound at a point on the map. `fly`: where it has got to by its end; `end`: it is as near as that end. `mine`: a player's own power, never quite lost to distance or height. */
  sound(key: string, x: number, y: number, vol: number, o: { rate?: number; delay?: number; fly?: [number, number]; top?: number; near?: number; major?: boolean; mine?: boolean; end?: boolean } = {}): boolean {
    const c = this.core, p = this.place, s = p.at(x, y, this.q), low = this.low();
    if (o.end && o.fly) {
      const e = p.at(...o.fly, spot());
      if (e.near > s.near) (s.near = e.near), (s.d = e.d);
    }
    const z = depth(o.mine ? Math.min(s.d, p.up * 1.6) : s.d, p.up);
    // near ones stand out, the rest fall back into the field
    const v = vol * (o.near ?? (o.mine ? Math.max(0.5, s.near) : s.near)) * (0.3 + 0.7 * z.near) * (o.mine ? Math.max(1, Math.min(8, 0.16 / p.left)) : 1);
    if (v < 0.003 || (!o.major && this.live >= voicesFor(low)) || !c.room(o.major ? 'major' : 'minor')) return false;
    const buf = this.deals.get(key)?.next();
    if (!buf) return false;
    const ctx = c.ctx!, src = ctx.createBufferSource(), g = ctx.createGain(), t = ctx.currentTime + (o.delay ?? 0) + z.late;
    src.buffer = buf;
    src.playbackRate.value = (o.rate ?? 1) * (0.95 + 0.1 * Math.random());
    g.gain.value = v;
    let from: AudioNode = src;
    if (!low || o.top) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.Q.value = 0.3;
      f.frequency.value = Math.min(o.top ?? 1e5, z.top);
      from = src.connect(f);
    }
    from.connect(g);
    const end = this.aim(g, o.major ? this.to : this.out, s, t, buf.duration, o.fly);
    let send: GainNode | null = null;
    if (!low) {
      send = ctx.createGain();
      send.gain.value = 0.55 * (1 - z.near);
      g.connect(send).connect(this.field);
    }
    c.voices++;
    this.live++;
    src.onended = () => {
      c.voices--;
      this.live--;
      end.disconnect();
      send?.disconnect();
    };
    src.start(t);
    return true;
  }

  /** Put a voice where `s` is: by its angle from the ear, or all round the head on headphones. */
  private aim(g: AudioNode, to: AudioNode, s: Spot, t: number, secs: number, fly?: [number, number]): AudioNode {
    const ctx = this.core.ctx!, p = this.place;
    const b = fly ? p.at(...fly, spot()) : null;
    if (phones && !this.low()) {
      const n = ctx.createPanner();
      n.panningModel = 'HRTF';
      n.rolloffFactor = 0; // (the levels are ours)
      // the top of the screen is ahead; a head above the field, looking up it
      const set = (q: Spot, at: number, first: boolean) => {
        for (const [a, v] of [[n.positionX, q.dx * p.width], [n.positionY, -0.5 * p.up], [n.positionZ, q.dy]] as [AudioParam, number][]) first ? a.setValueAtTime(v, at) : a.linearRampToValueAtTime(v, at);
      };
      set(s, t, true);
      if (b) set(b, t + secs, false);
      g.connect(n).connect(to);
      return n;
    }
    const n = ctx.createStereoPanner();
    n.pan.setValueAtTime(panFor(s.dx, s.dy, p.up) * p.width, t);
    if (b) n.pan.linearRampToValueAtTime(panFor(b.dx, b.dy, p.up) * p.width, t + secs);
    g.connect(n).connect(to);
    return n;
  }

  /** Every frame. `time` is the clock the shots are drawn by. */
  update(w: World, dt: number, time: number, paused: boolean): void {
    // samples are made a couple of milliseconds a frame
    for (const end = performance.now() + 2; this.todo.length && performance.now() < end;) this.todo.shift()!();
    const { n, x, place: p, next, s: at } = this, low = this.low(), t = this.core.ctx!.currentTime, from = Math.max(this.last, time - 0.12);
    this.last = time;
    n.fill(0);
    x.fill(0);
    const due: Due[] = [];
    let near = 0, farN = 0, farX = 0, farY = 0, farTag = '';
    for (let k = 0; k < w.beamCount; k++) {
      const s = w.beams[k * 2], nest = s < 0 ? w.nests[-s - 1] : null;
      const sx = nest ? nest.x : w.x[s], sy = nest ? nest.y : w.y[s], { near: close, d, dx, dy } = p.at(sx, sy, at);
      const kind = nest ? NEST : w.kind[s], f = nest ? nest.owner : w.owner[s];
      if (close < 0.06) {
        // one of those too far to hear, by lot: where the far fighting comes from
        if (d < 3.2 * p.reach && Math.random() * ++farN < 1) (farX = sx), (farY = sy), (farTag = `${f}.${kind}`), this.meet(f, kind);
        continue;
      }
      const bolt = isBolt(kind);
      this.meet(f, kind);
      near += close;
      const h = HUMS.indexOf(kind);
      if (h >= 0) (n[h] += close), (x[h] += close * panFor(dx, dy, p.up));
      const now = fired(this.guns, kind, s, from, time);
      if (!now) continue;
      // near ones first, by lot; bolts before beams, as they are the sound of the fight
      const e: Due = { s, tag: `${f}.${kind}`, kind, f, x: sx, y: sy, target: w.beams[k * 2 + 1], tracer: now === 2, bolt, score: close * (0.35 + 0.65 * Math.random()) * (now === 2 ? 1.6 : bolt ? 1.35 : 1) };
      if (due.length < 2) due.push(e);
      else if (e.score > due[1].score) due[1] = e;
      if (due.length === 2 && due[1].score > due[0].score) due.reverse();
    }
    this.size += (near - this.size) * (1 - Math.exp(-dt * (near > this.size ? 6 : 2.5)));
    this.slow += (near - this.slow) * (1 - Math.exp(-dt * 0.3));
    const size = this.size, trim = crowded(size), quiet = paused || p.left < 0.05;
    for (const k in next) next[k as keyof typeof next] -= dt;

    // held beams and the roll, in the score's key
    const key = this.core.note(0) / 220;
    for (const [k, l] of this.loops.entries()) {
      const vol = quiet ? 0 : k < 3 ? HUM_VOL[k] * mix.hum * Math.sqrt(Math.min(1, n[k] / 24)) : 0.2 * mix.roll * ss(15, 70, size);
      l.gain.gain.setTargetAtTime(vol, t, vol > l.gain.gain.value ? 0.12 : 0.35);
      if (k < 3 && n[k] > 0) l.pan.pan.setTargetAtTime((x[k] / n[k]) * p.width, t, 0.2);
      if (k < 3) l.src.playbackRate.setTargetAtTime(key, t, 0.5);
    }
    if (quiet || mix.id === 'was') return;

    // the fight ebbs and swells: a steady rate sounds like a machine
    const ebb = 1 + 0.35 * Math.sin(time * 1.9) * Math.sin(time * 0.73 + 1);
    for (const e of due) {
      if (next.shot > 0) break;
      this.shoot(w, e, trim, dt);
      // (never slower than this: the first shots come before the size has caught up)
      next.shot += gap(Math.max(1.5, shotRate(size, low) * ebb) * mix.shots);
    }
    // (nobody fired while one was due: play the next at once, but don't save them up)
    next.shot = Math.max(next.shot, -0.05);
    const lead = due[0];
    if (lead && next.volley <= 0) {
      const rate = volleyRate(size, low) * ebb * mix.volleys;
      if (rate > 0.2) this.sound(`${lead.tag}.v`, lead.x, lead.y, 0.24 * trim * (0.7 + 0.5 * Math.random()), { top: 2600 });
      next.volley = gap(Math.max(1, rate));
    }
    // up close they shout as they fight, and together when a fight breaks out
    const close = ss(0.3, 0.8, p.left);
    if (lead && lead.kind !== NEST && mix.voices > 0 && close > 0.1) {
      if (next.charge <= 0 && size > 9 && size > 2.2 * this.slow) {
        this.sound(`charge${lead.f}`, lead.x, lead.y, 0.4 * close * mix.voices);
        next.charge = 9;
      } else if (next.bark <= 0) {
        this.sound(`bark${lead.f}`, lead.x, lead.y, 0.2 * close * mix.voices * trim);
        next.bark = gap(0.5 + 2.2 * ss(4, 40, size)) + 0.12;
      }
    }
    if (farN > 5 && next.afar <= 0 && mix.afar > 0) {
      const d = p.at(farX, farY, at).d;
      this.sound(`${farTag}.v`, farX, farY, 0.32 * mix.afar * p.left * Math.min(1, farN / 40), { top: 520, rate: 0.8, near: 1 - ss(p.reach, 3.2 * p.reach, d) });
      next.afar = gap(1 + 1.5 * Math.min(1, farN / 60));
    }
    if (mix.feet > 0 && close > 0.05 && next.feet <= 0) this.march(w, close);
  }

  /** Someone on the move near the ear, by lot. (Raiders going past had a whoosh of their own at first: it sounded like a towel wiped across a board, over everything.) */
  private march(w: World, close: number): void {
    const { next, place: p, s: at } = this;
    let n = 0, who = -1;
    for (let i = 0; i < w.n; i++) {
      if (!w.alive[i] || w.engaged[i] || w.vx[i] ** 2 + w.vy[i] ** 2 < 60) continue;
      const { near } = p.at(w.x[i], w.y[i], at);
      if (near < 0.15) continue;
      const m = near * (w.kind[i] === Kind.Tank ? 2.5 : 1);
      n += m;
      if (Math.random() * n < m) who = i;
    }
    if (who >= 0) {
      const k = w.kind[who] === Kind.Tank || w.kind[who] === Kind.Swift ? w.kind[who] : Kind.Dot;
      this.sound(`feet${k}`, w.x[who], w.y[who], 0.13 * mix.feet * close * Math.min(1, 0.45 + n / 40), { fly: [w.x[who] + w.vx[who] * 0.6, w.y[who] + w.vy[who] * 0.6] });
    }
    next.feet = gap((this.low() ? 3 : 5) * Math.min(1, 0.2 + n / 40));
  }

  /** A shot, from where it is fired; and, for some, its landing where it lands. */
  private shoot(w: World, e: Due, trim: number, dt: number): void {
    const p = this.place, z = depth(p.at(e.x, e.y, this.s).d, p.up);
    // further off or higher up, more of them are the dull kind
    const far = Math.random() > ss(0.1, 0.6, z.near) * (0.25 + 0.75 * ss(0.15, 0.6, p.left)), t = e.target, wait = Math.random() * Math.min(0.05, dt);
    const vol = (e.tracer ? 0.32 : e.bolt ? 0.28 : 0.2) * trim * (0.6 + 0.4 * Math.random());
    this.sound(`${e.tag}.${far}.${e.tracer}`, e.x, e.y, vol, { delay: wait, rate: e.s >= 0 && w.surge[e.s] > w.tick ? 1.14 : 1, fly: e.tracer ? [w.x[t] * 1.5 - e.x * 0.5, w.y[t] * 1.5 - e.y * 0.5] : undefined });
    if (e.bolt && mix.hits > 0 && this.next.hit <= 0) {
      // (a surged dot fires higher, and a fortified one rings like a Shield)
      const ring = w.kind[t] === Kind.Tank || w.fortify[t] > w.tick;
      // (it arrives when the drawn bolt does)
      this.sound(ring ? 'ring' : 'hit', w.x[t], w.y[t], (ring ? 0.26 : 0.32) * mix.hits * trim, { delay: wait + 0.4 / this.guns.rate(e.kind) });
      this.next.hit = 0.09 + 0.12 * Math.random();
    }
  }

  /** Someone fell: up close, a small cry with the pop. */
  cry(x: number, y: number, f: number): void {
    if (mix.voices > 0 && Math.random() < 0.6) this.sound(`cry${f}`, x, y, 0.26 * mix.voices * ss(0.3, 0.8, this.place.left) * crowded(this.size));
  }

  /** A Nova or a shell near the ear: everything else makes room for it for half a second. */
  blast(x: number, y: number): void {
    const near = this.place.at(x, y, this.s).near, t = this.core.ctx!.currentTime, g = this.duck.gain;
    if (near < 0.1 || this.place.left < 0.05 || mix.id === 'was') return;
    this.sound('blast', x, y, 0.3, { major: true });
    g.cancelScheduledValues(t);
    g.setTargetAtTime(1 - 0.7 * near, t, 0.02);
    g.setTargetAtTime(1, t + 0.3, 0.3);
  }

  /** The match jumped. */
  reset(): void {
    this.size = this.slow = 0;
  }

  stop(): void {
    const t = this.core.ctx!.currentTime;
    this.out.gain.setTargetAtTime(0, t, 0.06);
    for (const l of this.loops) l?.src.stop(t + 0.5);
    this.todo = [];
    setTimeout(() => this.duck.disconnect(), 800);
  }
}
