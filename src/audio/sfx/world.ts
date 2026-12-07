/** Sounds of the match itself, placed where they happen: deaths, captures, powers. */

import { NEUTRAL } from '../../sim/constants';
import { leadNotes } from '../music/themes';
import { hz } from '../synth';
import { VOICE, type SfxCore } from './core';

export const worldSfx = (c: SfxCore) => ({
  death(x: number, y: number, faction: number): void {
    if (!c.ctx) return;
    // Zoomed out, let fewer individual pops through so it stays a texture.
    if (Math.random() > c.heightGain() * 1.4 - 0.2 || !c.deathLimit.take() || !c.room('minor')) return;
    const out = c.at(x, y, 1, 0.3, 0.12);
    if (!out) return;
    const v = VOICE[faction] ?? VOICE[NEUTRAL];
    // Every color plays the theme's lead notes, so fights sound consonant.
    const theme = c.theme;
    const notes = leadNotes(theme);
    const k = Math.floor(Math.random() * (notes.length + 2));
    const semi = (k < notes.length ? notes[k] : notes[k - notes.length] + 12) + 12 * (v.octave - 1);
    c.tone(out, hz(theme.root + semi), 0.16, v.type, 0.045, { slide: 0.92 });
    c.noise(out, 0.04, 0.03, 'highpass', 5000, 3000);
  },

  spawn(x: number, y: number): void {
    if (!c.ctx || !c.spawnLimit.take() || !c.room('minor')) return;
    const out = c.at(x, y, 1, 0.2, 0.3);
    if (!out) return;
    c.tone(out, c.note(43), 0.07, 'sine', 0.012, { slide: 1.1 });
  },

  capture(x: number, y: number, mine: boolean): void {
    if (!c.ctx) return;
    const out = c.at(x, y, mine ? 1.2 : 0.6, 1.2, 0.03);
    if (!out) return;
    const notes = mine ? [0, 7, 12, 19] : [0, 7, 12];
    notes.forEach((s, i) => c.tone(out, c.note(s + 12), 0.5, 'triangle', 0.06, { delay: i * 0.07 }));
    c.noise(out, 0.6, 0.05, 'bandpass', 6000, 1500);
  },

  /** Crystal taken: a glassy two-note shimmer. */
  crystal(x: number, y: number, mine: boolean): void {
    if (!c.ctx) return;
    const out = c.at(x, y, mine ? 0.9 : 0.4, 1.2, 0.04);
    if (!out) return;
    [19, 26, 31].forEach((s, i) => c.tone(out, c.note(s + 12), 0.9, 'sine', 0.03, { delay: i * 0.06 }));
  },

  lost(x: number, y: number): void {
    if (!c.ctx) return;
    const out = c.at(x, y, 1.2, 1.2, 0.0);
    if (!out) return;
    [12, 10, 7, 3].forEach((s, i) => c.tone(out, c.note(s), 0.4, 'sawtooth', 0.035, { delay: i * 0.08, slide: 0.98 }));
    c.tone(out, c.note(-24), 0.8, 'sine', 0.18, { slide: 0.7 });
  },

  levelUp(x: number, y: number, mine: boolean): void {
    if (!c.ctx) return;
    const out = c.at(x, y, mine ? 1 : 0.5, 1, 0.05);
    if (!out) return;
    [0, 3, 7, 12, 15].forEach((s, i) => c.tone(out, c.note(s + 12), 0.25, 'square', 0.025, { delay: i * 0.05 }));
  },

  surge(x: number, y: number, mine: boolean): void {
    if (!c.ctx) return;
    const out = c.at(x, y, mine ? 1 : 0.6, 0.8, 0.05);
    if (!out) return;
    c.tone(out, 140, 0.5, 'sawtooth', 0.05, { slide: 4 });
    c.noise(out, 0.45, 0.12, 'bandpass', 800, 7000);
  },

  nova(x: number, y: number, mine: boolean): void {
    if (!c.ctx) return;
    const out = c.at(x, y, mine ? 1.3 : 1, 2.5, 0.0);
    if (!out) return;
    // Low, round boom: soft-attack sines dropping in pitch, a dark air
    // swell, and a quiet A-minor bloom so it sits with the score.
    c.tone(out, c.note(-12), 1.4, 'sine', 0.4, { slide: 0.4, attack: 0.015 });
    c.tone(out, c.note(-24), 2.0, 'sine', 0.35, { slide: 0.75, attack: 0.03 });
    c.noise(out, 1.6, 0.16, 'lowpass', 800, 60);
    [0, 7, 12].forEach((s) => c.tone(out, c.note(s - 12), 2.2, 'sine', 0.07, { attack: 0.08 }));
  },

  fortify(x: number, y: number, mine: boolean): void {
    if (!c.ctx) return;
    const out = c.at(x, y, mine ? 1 : 0.6, 1, 0.05);
    if (!out) return;
    // Low, solid "shields up": two soft square tones a fifth apart.
    c.tone(out, c.note(-12), 0.5, 'square', 0.03, { attack: 0.01 });
    c.tone(out, c.note(-5), 0.45, 'triangle', 0.05, { attack: 0.02, delay: 0.04 });
    c.noise(out, 0.25, 0.05, 'bandpass', 900, 500);
  },

  barrageCast(x: number, y: number): void {
    if (!c.ctx) return;
    const out = c.at(x, y, 0.8, 1.5, 0.05);
    if (!out) return;
    // Falling whistle across the telegraph time.
    c.tone(out, c.note(19), 1.3, 'sine', 0.20, { slide: 0.35, attack: 0.05 });
  },

  barrageHit(x: number, y: number, mine: boolean): void {
    if (!c.ctx) return;
    const out = c.at(x, y, mine ? 1.1 : 0.9, 2, 0.0);
    if (!out) return;
    c.tone(out, c.note(-4), 0.8, 'sine', 0.35, { slide: 0.45, attack: 0.014 });
    c.noise(out, 0.7, 0.17, 'lowpass', 1400, 80);
  },

  blink(x0: number, y0: number, x: number, y: number, mine: boolean): void {
    if (!c.ctx) return;
    const a = c.at(x0, y0, mine ? 0.9 : 0.5, 0.5, 0.05);
    const b = c.at(x, y, mine ? 1 : 0.6, 0.6, 0.05);
    if (a) c.tone(a, c.note(7), 0.18, 'sine', 0.05, { slide: 2.5 });
    if (b) c.tone(b, c.note(19), 0.3, 'sine', 0.05, { slide: 0.6, delay: 0.08 });
  },

  lockdown(x: number, y: number, involved: boolean): void {
    if (!c.ctx) return;
    const out = c.at(x, y, involved ? 1 : 0.6, 1, 0.05);
    if (!out) return;
    // Descending stepped tones: something powering down.
    [12, 7, 3, 0].forEach((s, i) => c.tone(out, c.note(s), 0.16, 'triangle', 0.05, { delay: i * 0.07 }));
    c.tone(out, c.note(-24), 0.9, 'sine', 0.12, { slide: 0.8, delay: 0.25 });
  },

  /** Warp (#407): a hum that rises through the gate's wind-up (`secs`). */
  warpHum(x: number, y: number, mine: boolean, secs: number): void {
    if (!c.ctx) return;
    const out = c.at(x, y, mine ? 1 : 0.7, secs, 0.04);
    if (!out) return;
    c.tone(out, c.note(-12), secs, 'sine', 0.09, { slide: 2, attack: secs * 0.8 });
    c.tone(out, c.note(-5), secs, 'triangle', 0.025, { slide: 2, attack: secs * 0.9 });
  },

  /** A soft tick as a batch of dots comes through a gate. Throttled per gate. */
  warpTick(x: number, y: number, gate: number): void {
    if (!c.ctx || !c.throttle(`warp${gate}`, 220) || !c.room('minor')) return;
    const out = c.at(x, y, 0.8, 0.1, 0.05);
    if (!out) return;
    c.tone(out, c.note(31), 0.06, 'sine', 0.025, { slide: 1.3 });
  },

  /** A gate closing: a soft pop. */
  warpClose(x: number, y: number, mine: boolean): void {
    if (!c.ctx) return;
    const out = c.at(x, y, mine ? 1 : 0.6, 0.4, 0.05);
    if (!out) return;
    c.tone(out, c.note(14), 0.14, 'sine', 0.08, { slide: 0.35 });
    c.noise(out, 0.08, 0.05, 'bandpass', 2400, 600);
  },
});

export type WorldSfx = ReturnType<typeof worldSfx>;
