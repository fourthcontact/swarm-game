/**
 * The powers in a tiny war (#456). The dots do them, so the dots sound them: a
 * surge is a few small throats going up together where the surged dots stand, a
 * Fortify is plates locking one after another, a Nova throws bolts outward.
 * Rising means go, falling means stop or strike. Your own can be heard from
 * higher up than anyone else's, quietly: they answer your key press.
 */
import type { AudioEngine } from '../audio/engine';
import type { SfxCore } from '../audio/sfx/core';
import { TICK_HZ } from '../sim/constants';
import type { World } from '../sim/world';
import { battleMix, type Battle } from './battle';
import { dull, level, voice } from './shots';

type Rand = () => number;
const TAU = 2 * Math.PI;
/** soft in and out: `up` and `down` seconds */
const ends = (i: number, n: number, sr: number, up: number, down: number) => {
  const a = Math.min(1, i / (up * sr)), b = Math.min(1, (n - 1 - i) / (down * sr));
  return a * a * (3 - 2 * a) * b * b * (3 - 2 * b);
};
/** A tone whose pitch follows `hz(k)`, k 0..1, with partials [ratio, level] and a loudness `amp(k)`. */
function sweep(sr: number, secs: number, hz: (k: number) => number, parts: [number, number][], amp: (k: number) => number, up: number, down: number): Float32Array {
  const n = Math.floor(secs * sr), d = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const k = i / n;
    ph += (TAU * hz(k)) / sr;
    let v = 0;
    for (const [x, vol] of parts) v += vol * Math.sin(ph * x);
    d[i] = v * amp(k) * ends(i, n, sr, up, down);
  }
  return d;
}

/** Surge, the throats: eight small voices that climb and arrive together. */
export function rally(sr: number, faction: number, rand: Rand = Math.random): Float32Array {
  const d = new Float32Array(Math.floor(0.72 * sr));
  for (let k = 0; k < 8; k++) {
    const v = voice(sr, faction, 'rise', rand), at = Math.floor((k / 8) * 0.24 * sr * (0.7 + 0.6 * rand())), vol = 0.5 + 0.5 * rand();
    for (let i = 0; i < v.length && at + i < d.length; i++) d[at + i] += v[i] * vol;
  }
  for (let i = 0; i < d.length; i++) d[i] *= ends(i, d.length, sr, 0.004, 0.05);
  return level(d, sr, 0.012);
}
/** Surge, the engine under them: it winds up and lets go. */
export function windup(sr: number, rand: Rand = Math.random): Float32Array {
  const f = 95 * (0.95 + 0.1 * rand());
  const d = sweep(sr, 0.6, (k) => f * (1 + 2.4 * k ** 1.6) * (1 + 0.02 * Math.sin(TAU * 9 * k)), [[1, 1], [2, 0.6], [3, 0.35], [4, 0.2]], (k) => (0.25 + 0.75 * k) * (0.8 + 0.2 * Math.cos(TAU * 14 * k * (1 + k))), 0.03, 0.16);
  return level(d, sr, 0.014);
}
/** Fortify: one plate dropping into place. */
export function plate(sr: number, rand: Rand = Math.random): Float32Array {
  const f = 235 * (0.9 + 0.2 * rand()), n = Math.floor(0.3 * sr), d = new Float32Array(n);
  for (const [x, vol, dies] of [[1, 1, 5], [1.49, 0.6, 6], [2.31, 0.4, 9], [3.4, 0.2, 14], [0.5, 0.8, 7]]) for (let i = 0; i < n; i++) d[i] += vol * Math.sin((TAU * f * x * i) / sr) * Math.exp((-dies * i) / n) * ends(i, n, sr, 0.004, 0.08);
  return level(d, sr, 0.006);
}
/** Fortify, once the plates are down: a low fifth that closes over the group. */
export function wallOf(sr: number): Float32Array {
  return level(sweep(sr, 0.8, (k) => 110 * (1.06 - 0.06 * Math.min(1, k * 5)), [[1, 1], [1.5, 0.7], [2, 0.5], [3, 0.25]], (k) => (1 - k) ** 1.4, 0.03, 0.2), sr, 0.014);
}
/** A shell in the air for `secs`: a falling whistle, swelling as it comes. */
export function whistle(sr: number, secs: number, rand: Rand = Math.random): Float32Array {
  const f = 1500 * (0.93 + 0.14 * rand());
  return level(sweep(sr, secs, (k) => f * (1 - 0.68 * k ** 1.5) * (1 + 0.012 * Math.sin(TAU * 6 * secs * k)), [[1, 1], [2, 0.12]], (k) => 0.12 + 0.88 * k ** 2, 0.08, 0.03), sr, 0.007 * secs);
}
/** The gun that sent it. */
export function thump(sr: number, rand: Rand = Math.random): Float32Array {
  const f = 70 * (0.95 + 0.1 * rand());
  return level(sweep(sr, 0.28, (k) => f + 260 * Math.exp(-k * 9), [[1, 1], [2, 0.4]], (k) => (1 - k) ** 2, 0.006, 0.05), sr, 0.012);
}
/** Blink: gone, a sip of air upward; and back, a drop of glass. */
export function sip(sr: number, rand: Rand = Math.random): Float32Array {
  const f = 340 * (0.9 + 0.2 * rand());
  return level(sweep(sr, 0.17, (k) => f * (1 + 5 * k ** 2), [[1, 1], [2, 0.2]], (k) => k ** 1.5, 0.01, 0.014), sr, 0.004);
}
export function drop(sr: number, rand: Rand = Math.random): Float32Array {
  const f = 860 * (0.88 + 0.24 * rand());
  return level(sweep(sr, 0.26, (k) => f * (1 + 1.3 * Math.exp(-k * 16)), [[1, 1], [2.76, 0.2], [0.5, 0.3]], (k) => (1 - k) ** 2.4, 0.004, 0.05), sr, 0.004);
}
/** Lockdown: a motor running down. */
export function rundown(sr: number): Float32Array {
  let turn = 0, last = 0;
  const d = sweep(sr, 1.1, (k) => 300 * (1 - k) ** 1.5 + 48, [[1, 1], [2, 0.6], [3, 0.4], [5, 0.15]], (k) => {
    turn += (k - last) * (26 * (1 - k) + 3);
    last = k;
    return (0.55 + 0.45 * Math.cos(TAU * turn)) * (1 - 0.5 * k);
  }, 0.02, 0.2);
  dull(d, sr, 2600);
  return level(d, sr, 0.018);
}
/** A gate winding up for `secs`: two tones closing on each other as they climb. */
export function gate(sr: number, secs: number): Float32Array {
  const a = sweep(sr, secs, (k) => 110 * (1 + k), [[1, 1], [2, 0.4], [3, 0.2]], (k) => 0.15 + 0.85 * k, 0.1, 0.06);
  const b = sweep(sr, secs, (k) => 124 * (1 + k) - 14 * k, [[1, 0.8], [2, 0.4]], (k) => 0.15 + 0.85 * k, 0.1, 0.06);
  for (let i = 0; i < a.length; i++) a[i] += b[i] ?? 0;
  return level(a, sr, 0.009 * secs);
}

/** How loud someone else's power is, `since` seconds after the last of its kind. */
export const othersLoud = (since: number): number => 0.6 * (0.45 + 0.55 * Math.min(1, since / 6));

type Names = 'surge' | 'nova' | 'fortify' | 'barrageCast' | 'barrageHit' | 'blink' | 'lockdown' | 'warpHum' | 'warpTick' | 'warpClose';
type Own = Pick<AudioEngine, Names>;

/** Sounds the powers through `battle`, in place of the engine's own. Returns the way back. */
export function soundPowers(sfx: AudioEngine, core: SfxCore, battle: () => Battle | null, world: () => World | null): () => void {
  const was = {} as Own, sr = () => core.ctx!.sampleRate, any = Math.random;
  /** Up to `n` of the dots `is` says yes to round a point, by lot; the point itself when there are none. */
  const some = (n: number, x: number, y: number, r: number, is: (w: World, i: number) => boolean): [number, number][] => {
    const w = world(), out: [number, number][] = [];
    let seen = 0;
    if (w) for (let i = 0; i < w.n; i++) {
      if (!w.alive[i] || Math.abs(w.x[i] - x) > r || Math.abs(w.y[i] - y) > r || !is(w, i)) continue;
      const k = seen < n ? seen : (any() * (seen + 1)) | 0;
      if (k < n) out[k] = [w.x[i], w.y[i]];
      seen++;
    }
    return out.length ? out : [[x, y]];
  };
  /** Whose it was: the event that is being played. */
  const by = (type: string, x: number, y: number) => world()?.fx.find((e) => e.type === type && e.x === x && e.y === y)?.f ?? 0;
  /** seconds since the context began, by power, of the last one that was not yours */
  const heard = new Map<Names, number>();
  /** Yours sound in full. Bots cast all the time: theirs are softer, and softer again soon after the last. */
  const loud = (name: Names, mine: boolean) => {
    if (mine) return 1;
    const t = core.ctx!.currentTime, since = t - (heard.get(name) ?? -99);
    heard.set(name, t);
    return othersLoud(since);
  };
  const few = (n: number) => (core.profile.level === 'low' ? Math.ceil(n / 2) : n);
  const own = (b: Battle): Own => {
    const say = b.sound.bind(b);
    /** a sample made for this once, or once and kept */
    const need = (key: string, count: number, make: () => Float32Array) => b.need(key, count, make);
    return {
      surge(x, y, mine) {
        const l = loud('surge', mine), f = by('surge', x, y), at = some(3, x, y, 220, (w, i) => w.owner[i] === f && w.surge[i] > w.tick);
        need(`rally${f}`, 3, () => rally(sr(), f));
        need('windup', 2, () => windup(sr()));
        at.forEach(([a, c], k) => say(`rally${f}`, a, c, (0.4 * l) / Math.sqrt(at.length), { delay: k * 0.05, major: true, mine }));
        say('windup', x, y, 0.28 * l, { major: true, mine });
      },
      fortify(x, y, mine) {
        const l = loud('fortify', mine), f = by('fortify', x, y);
        need('plate', 5, () => plate(sr()));
        need('wallOf', 1, () => wallOf(sr()));
        some(few(6), x, y, 220, (w, i) => w.owner[i] === f && w.fortify[i] > w.tick).forEach(([a, c], k) => say('plate', a, c, (0.3 + 0.03 * k) * l, { delay: k * 0.045 + 0.02 * any(), major: true, mine }));
        say('wallOf', x, y, 0.34 * l, { delay: 0.2, rate: core.note(0) / 220, major: true, mine });
      },
      nova(x, y, mine) {
        was.nova.call(sfx, x, y, mine);
        // bolts of its color thrown outward, all round
        const f = by('nova', x, y), n = few(8), turn = any() * TAU;
        b.meet(f, 0);
        for (let k = 0; k < n; k++) {
          const a = turn + (k / n) * TAU, u = Math.cos(a), v = Math.sin(a);
          say(`${f}.0.false.true`, x + u * 12, y + v * 12, 0.34, { delay: 0.03 + 0.16 * any(), rate: 0.62 + 0.2 * any(), fly: [x + u * 130, y + v * 130], major: true, mine });
        }
      },
      barrageCast(x, y) {
        // from the nest that fires, along its flight, until it lands
        const w = world(), shell = w?.barrages.find((q) => q.t0 >= w.tick - 1 && Math.hypot(q.x - x, q.y - y) < 200);
        const x0 = shell?.x0 ?? x, y0 = shell?.y0 ?? y, secs = Math.max(0.35, Math.min(4, shell && w ? (shell.impact - w.tick) / TICK_HZ : 1.3));
        need('thump', 2, () => thump(sr()));
        say('thump', x0, y0, 0.4, { major: true });
        const len = Math.round(secs * 5) / 5;
        need(`whistle${len}`, 1, () => whistle(sr(), len));
        say(`whistle${len}`, x0, y0, 0.34, { fly: [x, y], major: true, end: true });
      },
      barrageHit(x, y, mine) {
        was.barrageHit.call(sfx, x, y, mine);
        // what it threw up comes down
        for (let k = 0; k < few(6); k++) say('hit', x + (any() - 0.5) * 120, y + (any() - 0.5) * 120, 0.3 * (0.5 + 0.5 * any()), { delay: 0.12 + 0.45 * any(), rate: 0.6 + 0.4 * any() });
      },
      blink(x0, y0, x, y, mine) {
        need('sip', 4, () => sip(sr()));
        need('drop', 5, () => drop(sr()));
        const l = loud('blink', mine), f = by('blink', x, y);
        for (let k = 0; k < few(3); k++) say('sip', x0 + (any() - 0.5) * 24, y0 + (any() - 0.5) * 24, 0.32 * l, { delay: k * 0.03, major: true, mine });
        some(few(5), x, y, 90, (w, i) => w.owner[i] === f).forEach(([a, c], k) => say('drop', a, c, 0.32 * l, { delay: 0.13 + k * 0.035, major: true, mine }));
      },
      lockdown(x, y, involved) {
        const l = loud('lockdown', involved);
        need('rundown', 1, () => rundown(sr()));
        need('plate', 5, () => plate(sr()));
        say('rundown', x, y, 0.32 * l, { major: true, mine: involved });
        say('plate', x, y, 0.36 * l, { delay: 0.85, rate: 0.6, major: true, mine: involved });
      },
      warpHum(x, y, mine, secs) {
        const l = loud('warpHum', mine);
        need(`gate${secs}`, 1, () => gate(sr(), secs));
        const e = world()?.fx.find((q) => q.type === 'warp' && q.x0 === x && q.y0 === y);
        for (const [a, c] of e ? [[x, y], [e.x, e.y]] : [[x, y]]) say(`gate${secs}`, a, c, 0.3 * l, { rate: core.note(0) / 220, major: true, mine });
      },
      warpTick(x, y, id) {
        if (!core.throttle(`warp${id}`, 170)) return;
        need('drop', 5, () => drop(sr()));
        say('drop', x, y, 0.13, { rate: 1.25 });
      },
      warpClose(x, y, mine) {
        need('sip', 4, () => sip(sr()));
        say('sip', x, y, 0.32, { rate: 0.7, major: true, mine });
      },
    };
  };
  let made: { b: Battle; own: Own } | null = null;
  const target = sfx as unknown as Record<Names, (...a: unknown[]) => void>;
  const names: Names[] = ['surge', 'nova', 'fortify', 'barrageCast', 'barrageHit', 'blink', 'lockdown', 'warpHum', 'warpTick', 'warpClose'];
  for (const n of names) {
    const old = target[n];
    (was as unknown as typeof target)[n] = old;
    target[n] = (...a) => {
      const b = battle();
      if (!b || !core.ctx || battleMix().id === 'was') return old.apply(sfx, a);
      if (made?.b !== b) made = { b, own: own(b) };
      (made.own as unknown as typeof target)[n](...a);
    };
  }
  return () => {
    for (const n of names) target[n] = (was as unknown as typeof target)[n];
  };
}
