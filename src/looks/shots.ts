/**
 * A tiny war's sounds as samples (#456), plain maths so tests can look at
 * them. Shots grow from one pew the user liked: a sine falling from 1900 to 430 Hz
 * in 85 ms, soft at both ends. Colors bend its shape, Raiders fire a lighter one,
 * tracers a longer one; a pulse down a beam is a rounder, slower cousin. Nothing
 * here starts or stops at once: a hard edge clicks.
 */
import { Kind } from '../sim/constants';

/** a nest's guns, where a unit has its kind */
export const NEST = -1;

type Rand = () => number;
const TAU = 2 * Math.PI;

/** pitch; how far it falls, Hz; how fast; 2nd and 3rd harmonics; wobble depth; ms spent rising first */
type Voice = [pitch: number, fall: number, curve: number, h2: number, h3: number, wobble: number, hook: number];
/** Cyan (the pew as it was), Magenta, Lime, Amber, Violet, Coral; seats 7 to 12 are the same, a step up and longer */
const VOICES: Voice[] = [
  [1, 1500, 5, 0.25, 0, 0, 0],
  [0.84, 1350, 4, 0.55, 0.12, 0, 0],
  [1.24, 1500, 7.5, 0.1, 0, 0, 0],
  [0.72, 1500, 3.4, 0.35, 0.22, 0, 0],
  [1.1, 1100, 4.5, 0.2, 0, 0.16, 0],
  [0.94, 1700, 5.5, 0.3, 0.06, 0, 13],
];

/** The kinds that hold beams: where the pulse ends and how far it falls, as a share of the pew's; how long; ms to swell; what its partials are, as ratio and level. */
const PULSES: Record<number, { low: number; fall: number; secs: number; swell: number; parts: [number, number][] }> = {
  // Spears: glass
  [Kind.Lancer]: { low: 1.75, fall: 0.42, secs: 0.17, swell: 9, parts: [[1, 1], [2.76, 0.16], [0.5, 0.25]] },
  // Shields: a soft low knock of current
  [Kind.Tank]: { low: 0.5, fall: 0.2, secs: 0.19, swell: 10, parts: [[1, 1], [2, 0.5], [3, 0.32], [5, 0.08]] },
  // nests, and the wild giant: the biggest guns
  [NEST]: { low: 0.3, fall: 0.3, secs: 0.3, swell: 12, parts: [[1, 1], [2, 0.6], [3, 0.4], [4, 0.2]] },
  [Kind.Colossus]: { low: 0.3, fall: 0.3, secs: 0.3, swell: 12, parts: [[1, 1], [2, 0.6], [3, 0.4], [4, 0.2]] },
};

export interface PewShape { faction: number; kind: number; tracer: boolean; far: boolean }

/** Same loudness whatever the shape: `e` is the sample's energy, in seconds at full scale. */
function level(d: Float32Array, sr: number, e: number): Float32Array {
  let sum = 0;
  for (const v of d) sum += v * v;
  const k = Math.sqrt((e * sr) / (sum || 1));
  for (let i = 0; i < d.length; i++) d[i] *= k;
  return d;
}

/** Duller and softer at the front, as from across the field. */
function dull(d: Float32Array, sr: number, hz: number): void {
  const k = 1 - Math.exp((-TAU * hz) / sr);
  let a = 0, b = 0;
  for (let i = 0; i < d.length; i++) {
    a += (d[i] - a) * k;
    b += (a - b) * k;
    d[i] = b;
  }
  // (the filter lags: what is left at the end would be cut off)
  const out = Math.min(d.length, Math.floor(0.006 * sr));
  for (let i = 0; i < out; i++) d[d.length - 1 - i] *= i / out;
}

/** One laser bolt. Two of the same shape are never quite the same. */
export function pew(sr: number, s: PewShape, rand: Rand = Math.random): Float32Array {
  const [pitch, fall, curve, h2, h3, wobble, hook] = VOICES[s.faction % 6], late = s.faction >= 6;
  const vary = (by: number) => 1 + (rand() * 2 - 1) * by;
  const swift = s.kind === Kind.Swift;
  const secs = (s.tracer ? 0.17 : 0.085) * (swift ? 0.68 : 1) * (late ? 1.2 : 1) * (s.far ? 1.2 : 1) * vary(0.18);
  const n = Math.floor(secs * sr), p = pitch * (swift ? 1.32 : 1) * (late ? 1.12 : 1) * vary(0.05);
  const low = 420 * p, drop = fall * p * (s.tracer ? 1.35 : 1) * vary(0.22), c = curve * (s.tracer ? 1.15 : 1) * vary(0.18);
  const a2 = h2 * vary(0.35) * (swift ? 0.6 : 1), a3 = h3 * vary(0.35), beat = 38 + 14 * rand();
  const rise = (s.far ? 0.006 : 0.0025) * sr, up = (hook / 1000) * sr;
  const d = new Float32Array(n);
  let ph = 0, side = 0;
  for (let i = 0; i < n; i++) {
    const k = i / n;
    const f = (low + drop * Math.exp(-k * c)) * (1 + wobble * Math.sin((TAU * beat * i) / sr)) * (i < up ? 0.55 + (0.45 * i) / up : 1);
    ph += (TAU * f) / sr;
    // a tracer is two bolts a hair apart: it shimmers
    side += (TAU * f * 1.012) / sr;
    let v = Math.sin(ph) + a2 * Math.sin(2 * ph) + a3 * Math.sin(3 * ph);
    if (s.tracer) v = 0.65 * v + 0.45 * Math.sin(side);
    // Raiders: a quick flutter, two or three beats in one bolt
    if (swift) v *= 0.62 + 0.38 * Math.cos(TAU * 2.5 * k);
    d[i] = v * Math.min(1, i / rise) * (1 - k) ** (s.tracer ? 1.7 : 2);
  }
  if (s.far) dull(d, sr, 1500);
  return level(d, sr, (s.tracer ? 0.0036 : 0.0021) * (swift ? 0.7 : 1));
}

/** One pulse running down a held beam. */
export function pulse(sr: number, faction: number, kind: number, far: boolean, rand: Rand = Math.random): Float32Array {
  const [pitch, , curve, , , wobble] = VOICES[faction % 6], b = PULSES[kind], vary = (by: number) => 1 + (rand() * 2 - 1) * by;
  // (colors sit closer together here: a deep beam must stay deep)
  const p = pitch ** 0.7 * vary(0.05), low = 420 * b.low * p, drop = 1500 * b.fall * p * vary(0.3), c = curve * vary(0.2);
  const n = Math.floor(b.secs * (far ? 1.15 : 1) * vary(0.18) * sr), d = new Float32Array(n), swell = (b.swell / 1000) * (far ? 1.6 : 1) * sr, warble = Math.max(0.05, wobble) * 0.6, beat = 20 + 8 * rand();
  const parts = b.parts.map(([x, v], k) => [x, k ? v * vary(0.4) : v]);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const k = i / n;
    ph += ((TAU * (low + drop * Math.exp(-k * c))) / sr) * (1 + warble * 0.3 * Math.sin((TAU * beat * i) / sr));
    let v = 0;
    for (const [x, vol] of parts) v += vol * Math.sin(ph * x);
    const up = Math.min(1, i / swell);
    d[i] = v * up * up * (3 - 2 * up) * (1 - k) ** 1.8;
  }
  if (far) dull(d, sr, 1500);
  return level(d, sr, b.secs > 0.25 ? 0.006 : kind === Kind.Tank ? 0.0042 : 0.0024);
}

/** Any shot, by who fires it. */
export const shot = (sr: number, s: PewShape, rand: Rand = Math.random): Float32Array =>
  s.kind === Kind.Dot || s.kind === Kind.Swift ? pew(sr, s, rand) : pulse(sr, s.faction, s.kind, s.far, rand);

/** Several of one color firing together, further off: one voice that says "many". */
export function volley(sr: number, faction: number, kind: number, rand: Rand = Math.random): Float32Array {
  const secs = 0.42, d = new Float32Array(Math.floor((secs + 0.3) * sr));
  const shots = 4 + Math.floor(rand() * 3);
  for (let k = 0; k < shots; k++) {
    const p = shot(sr, { faction, kind, tracer: rand() < 0.2, far: true }, rand);
    const at = Math.floor(((k + rand() * 0.9) / shots) * secs * sr), vol = 0.45 + 0.55 * rand();
    for (let i = 0; i < p.length && at + i < d.length; i++) d[at + i] += p[i] * vol;
  }
  return level(d, sr, 0.006);
}

export const LOOP = 4;
/** Whole turns in a loop, so its end meets its start. */
const turns = (hz: number) => Math.round(hz * LOOP) / LOOP;

/** What holding beams sounds like, `LOOP` seconds that join up. Written in A; the player moves it to the score's key. */
export function hum(sr: number, kind: number): Float32Array {
  const n = LOOP * sr, d = new Float32Array(n);
  // partials: Hz, level. Each has a twin a fraction of a hertz off, so it breathes.
  const parts: [number, number][] = kind === Kind.Lancer ? [[440, 0.6], [659.25, 0.5], [880, 0.28]] : kind === NEST ? [[110, 1], [220, 0.5], [329.6, 0.22]] : [[110, 0.7], [165, 0.5], [220, 0.6], [330, 0.35], [440, 0.18]];
  for (const [hz, vol] of parts) {
    const a = (TAU * turns(hz)) / sr, b = (TAU * turns(hz + 0.75)) / sr;
    for (let i = 0; i < n; i++) d[i] += vol * (Math.sin(a * i) + 0.7 * Math.sin(b * i));
  }
  // the flicker of the light where a beam lands (mix.ts), slower for a nest
  const f1 = turns(kind === NEST ? 1.5 : 3.75), f2 = turns(kind === NEST ? 0.75 : 2.25), depth = kind === Kind.Lancer ? 0.45 : 0.35;
  for (let i = 0; i < n; i++) d[i] *= 1 - depth + depth * Math.sin((TAU * f1 * i) / sr) * Math.sin((TAU * f2 * i) / sr + 1);
  return level(d, sr, 0.01 * LOOP);
}

/** The body of a big battle: a soft low roll, no hiss. Joins up like `hum`. */
export function roll(sr: number, rand: Rand = Math.random): Float32Array {
  const n = LOOP * sr, noise = new Float32Array(n), d = new Float32Array(n);
  for (let i = 0; i < n; i++) noise[i] = rand() * 2 - 1;
  const lo = 1 - Math.exp((-TAU * 210) / sr), hi = 1 - Math.exp((-TAU * 80) / sr);
  let a = 0, b = 0, c = 0, e = 0;
  // twice round: the second time the filters start where they left off
  for (let i = 0; i < 2 * n; i++) {
    a += (noise[i % n] - a) * lo;
    b += (a - b) * lo;
    e += (b - e) * lo;
    c += (e - c) * hi;
    if (i >= n) d[i - n] = e - c;
  }
  for (let i = 0; i < n; i++) d[i] *= 0.75 + 0.25 * Math.sin((TAU * 0.75 * i) / sr) * Math.sin((TAU * 1.25 * i) / sr + 2);
  return level(d, sr, 0.01 * LOOP);
}

/** What a Nova or a shell adds over the game's own boom, which is all below 200 Hz: small speakers miss it. */
export function blast(sr: number, rand: Rand = Math.random): Float32Array {
  const n = Math.floor(0.55 * sr), d = new Float32Array(n), low = 85 * (0.93 + 0.14 * rand());
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const k = i / n;
    ph += (TAU * (low + 620 * Math.exp(-k * 9))) / sr;
    d[i] = Math.tanh(1.6 * Math.sin(ph)) * Math.min(1, i / (0.008 * sr)) * (1 - k) ** 2.5;
  }
  dull(d, sr, 1800);
  return level(d, sr, 0.02);
}

/** A soft low bump: feet, and a bolt landing. */
function bump(d: Float32Array, at: number, sr: number, hz: number, secs: number, vol: number): void {
  const n = Math.floor(secs * sr), rise = 0.004 * sr;
  for (let i = 0; i < n && at + i < d.length; i++) {
    const k = i / n;
    d[at + i] += vol * Math.sin((TAU * hz * i * (1 - 0.25 * k)) / sr) * Math.min(1, i / rise) * (1 - k) ** 2;
  }
}

/** A bolt landing. On a Shield it rings, on anyone else it is a small soft thud. */
export function hit(sr: number, shield: boolean, rand: Rand = Math.random): Float32Array {
  const v = 0.9 + 0.2 * rand();
  if (!shield) {
    const d = new Float32Array(Math.floor(0.075 * sr));
    bump(d, 0, sr, 330 * v, 0.07, 1);
    bump(d, 0, sr, 610 * v, 0.035, 0.4);
    return level(d, sr, 0.0016);
  }
  const n = Math.floor(0.22 * sr), d = new Float32Array(n), rise = 0.003 * sr;
  // a struck plate's partials: not a chord, so it says metal
  for (const [x, vol, dies] of [[1, 1, 4], [1.52, 0.5, 6], [2.41, 0.4, 8], [3.6, 0.15, 12]]) {
    const f = 560 * v * x * (0.98 + 0.04 * rand());
    for (let i = 0; i < n; i++) d[i] += vol * Math.sin((TAU * f * i) / sr) * Math.exp((-dies * i) / n) * Math.min(1, i / rise) * (1 - i / n);
  }
  return level(d, sr, 0.0018);
}

/** Two thirds of a second of a few dots marching, faded in and out so many of these make one crowd. */
export function feet(sr: number, kind: number, rand: Rand = Math.random): Float32Array {
  const [steps, hz, secs] = kind === Kind.Tank ? [6, 105, 0.09] : kind === Kind.Swift ? [22, 300, 0.028] : [14, 190, 0.045];
  const n = Math.floor(0.68 * sr), d = new Float32Array(n);
  for (let k = 0; k < steps; k++) {
    const at = Math.floor(((k + 0.8 * rand()) / steps) * n), v = 0.8 + 0.4 * rand();
    bump(d, at, sr, hz * v, secs, 0.5 + 0.5 * rand());
    bump(d, at, sr, hz * 2.7 * v, secs * 0.5, 0.2 * rand());
  }
  for (let i = 0; i < n; i++) d[i] *= Math.sin((Math.PI * i) / n) ** 0.8;
  return level(d, sr, 0.006);
}

/** A Raider going past: air, no edge to it. */
export function rush(sr: number, rand: Rand = Math.random): Float32Array {
  const n = Math.floor((0.3 + 0.1 * rand()) * sr), d = new Float32Array(n);
  let lo = 0, band = 0;
  for (let i = 0; i < n; i++) {
    const k = i / n, f = 2 * Math.sin((Math.PI * (380 + 900 * Math.sin(Math.PI * k) ** 2)) / sr);
    // a state-variable filter whose middle rises and falls as it passes
    lo += f * band;
    band += f * (rand() * 2 - 1 - lo - 0.5 * band);
    d[i] = band * Math.sin(Math.PI * k) ** 2;
  }
  return level(d, sr, 0.003);
}

/** mouth shapes: three formants, Hz, for a mouth this small */
const VOWELS = [[1150, 1900, 4100], [780, 2900, 4300], [900, 1500, 3900], [640, 1300, 3700]];
/** A very small throat. `fall`: a cry that drops away; otherwise a short bark. */
export function voice(sr: number, faction: number, fall: boolean, rand: Rand = Math.random): Float32Array {
  const n = Math.floor((fall ? 0.2 : 0.13) * (0.8 + 0.5 * rand()) * sr), d = new Float32Array(n);
  const f0 = 430 * VOICES[faction % 6][0] ** 0.6 * (0.88 + 0.26 * rand()), f = VOWELS[(faction + (rand() < 0.3 ? 1 : 0)) % 4];
  const res = f.map((hz, k) => ({ a: 2 * Math.exp((-Math.PI * (130 + 70 * k)) / sr) * Math.cos((TAU * hz) / sr), b: -Math.exp((-TAU * (130 + 70 * k)) / sr), g: [1, 0.55, 0.18][k] / 60, y1: 0, y2: 0 }));
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const k = i / n, pitch = f0 * (fall ? 1.5 - 0.75 * k : 0.85 + 0.4 * Math.sin(Math.PI * Math.min(1, k * 1.3))) * (1 + 0.03 * Math.sin((TAU * 27 * i) / sr));
    ph += (TAU * pitch) / sr;
    // a rounded pulse a turn, as vocal cords give
    const open = Math.max(0, Math.sin(ph)) ** 3 - 0.21;
    let v = 0;
    for (const q of res) {
      const y = open + q.a * q.y1 + q.b * q.y2;
      q.y2 = q.y1;
      q.y1 = y;
      v += y * q.g;
    }
    d[i] = v * Math.min(1, k / 0.12) * (1 - k) ** 1.2;
  }
  dull(d, sr, 4500);
  return level(d, sr, 0.002);
}

/** A crowd going in: a dozen small voices, not quite together. */
export function charge(sr: number, faction: number, rand: Rand = Math.random): Float32Array {
  const d = new Float32Array(Math.floor(1.1 * sr));
  for (let k = 0; k < 14; k++) {
    const v = voice(sr, faction, rand() < 0.3, rand), at = Math.floor((rand() + rand()) * 0.36 * sr);
    for (let i = 0; i < v.length && at + i < d.length; i++) d[at + i] += v[i] * (0.4 + 0.6 * rand());
  }
  return level(d, sr, 0.012);
}
