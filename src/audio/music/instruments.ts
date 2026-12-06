/**
 * The score's instruments. Each is a function of the context, the node it
 * plays into and a start time: it builds its nodes, schedules them and keeps
 * nothing. Settings come from the style (styles.ts); the sequencer decides
 * what plays and when.
 */

import type { Style } from './styles';

/** Called with each gain that holds a long note and the time it ends, so a theme switch can cut it. */
export type Hold = (g: GainNode, end: number) => void;

export function env(g: GainNode, t: number, peak: number, attack: number, dur: number, release: number): void {
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  g.gain.setValueAtTime(peak, t + Math.max(attack, dur - release));
  g.gain.linearRampToValueAtTime(0.0001, t + dur + release);
}

/** One chord: every tone as a detuned pair. `freqs` are the tones' pitches. */
export function pad(ctx: AudioContext, dest: AudioNode, t: number, freqs: number[], dur: number, p: Style['pad'], hold: Hold): void {
  // Same loudness however many notes the voicing has.
  const peak = (0.022 * 3) / freqs.length;
  for (const freq of freqs) {
    for (const det of [-p.detune, p.detune]) {
      const o = ctx.createOscillator();
      o.type = p.type;
      o.frequency.value = freq;
      o.detune.value = det;
      const g = ctx.createGain();
      env(g, t, peak, p.attack, dur, 1.6);
      hold(g, t + dur + 1.6);
      o.connect(g).connect(dest);
      o.start(t);
      o.stop(t + dur + 1.8);
    }
  }
}

export function pluck(ctx: AudioContext, dest: AudioNode, t: number, freq: number, dur: number, a: Style['arp']): void {
  const o = ctx.createOscillator();
  o.type = a.type;
  o.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(a.peak, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(dest);
  o.start(t);
  o.stop(t + dur + 0.05);
}

export function bass(ctx: AudioContext, dest: AudioNode, t: number, freq: number, dur: number, b: Style['bass'], hold: Hold): void {
  const o = ctx.createOscillator();
  o.type = b.type;
  o.frequency.value = freq;
  const sub = ctx.createOscillator();
  sub.type = 'sine';
  sub.frequency.value = freq / 2;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.setValueAtTime(b.cutoff[0], t);
  f.frequency.exponentialRampToValueAtTime(b.cutoff[1], t + Math.min(dur, 0.4));
  const g = ctx.createGain();
  env(g, t, 0.06, 0.01, dur, Math.min(0.15, dur * 0.3));
  hold(g, t + dur + 0.3);
  o.connect(f).connect(g).connect(dest);
  sub.connect(g);
  o.start(t);
  sub.start(t);
  o.stop(t + dur + 0.3);
  sub.stop(t + dur + 0.3);
}

type Kit = Style['drums']['kit'];

export function kick(ctx: AudioContext, dest: AudioNode, t: number, v: number, k: Kit['kick']): void {
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(k.from, t);
  o.frequency.exponentialRampToValueAtTime(k.to, t + 0.12);
  const g = ctx.createGain();
  g.gain.setValueAtTime(Math.min(0.45, k.vol * v), t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + k.decay);
  o.connect(g).connect(dest);
  o.start(t);
  o.stop(t + k.decay + 0.05);
}

export function snare(ctx: AudioContext, dest: AudioNode, t: number, v: number, kind: Kit['snare'], noise: AudioBuffer): void {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  // rim: a short, high click; brush: a soft, long swish; snare: noise plus a body tone
  const [freq, q, vol, decay] = kind === 'rim' ? [3200, 4, 0.09, 0.05] : kind === 'brush' ? [1300, 0.6, 0.07, 0.26] : [1900, 0.8, 0.1, 0.18];
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol * v, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  src.connect(f).connect(g).connect(dest);
  src.start(t, Math.random() * 0.5, decay + 0.02);
  if (kind !== 'snare') return;
  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(190, t);
  o.frequency.exponentialRampToValueAtTime(140, t + 0.08);
  const og = ctx.createGain();
  og.gain.setValueAtTime(0.08 * v, t);
  og.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
  o.connect(og).connect(dest);
  o.start(t);
  o.stop(t + 0.12);
}

export function hat(ctx: AudioContext, dest: AudioNode, t: number, v: number, h: Kit['hat'], noise: AudioBuffer): void {
  // Accents ring longer in styles with an open hat.
  const dur = v > 1 && h.open ? h.open : h.decay;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = 'highpass';
  f.frequency.value = h.cutoff;
  const g = ctx.createGain();
  g.gain.setValueAtTime(h.vol * v, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(dest);
  src.start(t, Math.random() * 0.8, dur + 0.02);
}

/** A low tom pitched on the key. */
export function tom(ctx: AudioContext, dest: AudioNode, t: number, freq: number, v: number): void {
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(freq * 1.2, t);
  o.frequency.exponentialRampToValueAtTime(freq, t + 0.06);
  const g = ctx.createGain();
  g.gain.setValueAtTime(Math.min(0.4, 0.22 * v), t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
  o.connect(g).connect(dest);
  o.start(t);
  o.stop(t + 0.45);
}

/** `from` is the last lead pitch (0 for none), for styles that glide; `vibrato` false leaves it unconnected. */
export function lead(ctx: AudioContext, dest: AudioNode, t: number, freq: number, dur: number, l: Style['lead'], from: number, vibrato: boolean): void {
  const o = ctx.createOscillator();
  o.type = l.type;
  if (l.glide > 0 && from > 0) {
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(freq, t + l.glide);
  } else o.frequency.value = freq;
  const vib = ctx.createOscillator();
  vib.frequency.value = 5;
  const vibAmt = ctx.createGain();
  vibAmt.gain.setValueAtTime(0, t);
  vibAmt.gain.linearRampToValueAtTime(freq * l.vibrato, t + dur * 0.6);
  if (vibrato) vib.connect(vibAmt).connect(o.frequency);
  const g = ctx.createGain();
  env(g, t, 0.032, 0.08, dur, dur * 0.5);
  if (l.cutoff < 8000) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = l.cutoff;
    o.connect(f).connect(g).connect(dest);
  } else o.connect(g).connect(dest);
  o.start(t);
  vib.start(t);
  o.stop(t + dur * 1.6);
  vib.stop(t + dur * 1.6);
}
