/** The Bloom in a campaign battle: its swarms and its heart. */

import type { SfxCore } from './core';

export const bloomSfx = (c: SfxCore) => ({
  /** A Bloom swarm arrives: the wild-swarm horn, lower and wetter, a tritone apart. */
  bloomSwarm(): void {
    if (!c.ctx || !c.throttle('bloomSwarm', 4000)) return;
    c.tone(c.ui, c.note(-29), 1.8, 'sawtooth', 0.05, { attack: 0.35, slide: 0.9 });
    c.tone(c.ui, c.note(-23), 1.6, 'sawtooth', 0.035, { attack: 0.35, delay: 0.55, slide: 0.88 });
    c.noise(c.reverbIn, 1.8, 0.09, 'lowpass', 500, 120);
  },

  /** The heart draws breath before a pulse: a rising, swelling hum. */
  heartWindup(x: number, y: number): void {
    if (!c.ctx) return;
    const out = c.at(x, y, 1, 1.2, 0.08);
    if (!out) return;
    c.tone(out, c.note(-31), 1.4, 'sawtooth', 0.05, { attack: 1.1, slide: 1.25 });
    c.noise(out, 1.4, 0.05, 'bandpass', 200, 900);
  },

  /** The heart's pulse lands: a deep double thump, like a heartbeat. */
  heartPulse(x: number, y: number): void {
    if (!c.ctx) return;
    const out = c.at(x, y, 1.3, 1.6, 0.1);
    if (!out) return;
    c.tone(out, c.note(-33), 0.45, 'sine', 0.3, { slide: 0.55 });
    c.tone(out, c.note(-31), 0.4, 'sine', 0.22, { slide: 0.55, delay: 0.22 });
    c.noise(out, 0.4, 0.07, 'lowpass', 500, 60);
  },

  /** The heart weakens and rages: a falling roar with a growl under it. */
  heartPhase(): void {
    if (!c.ctx) return;
    c.tone(c.reverbIn, c.note(-12), 1.8, 'sawtooth', 0.09, { attack: 0.08, slide: 0.6 });
    c.tone(c.reverbIn, c.note(-18), 1.8, 'sawtooth', 0.07, { attack: 0.08, slide: 0.6 });
    c.noise(c.reverbIn, 1.6, 0.16, 'lowpass', 2400, 120);
  },

  /** The heart dies: a long collapse, then (if it was you) a bright release. */
  heartDown(x: number, y: number, mine: boolean): void {
    if (!c.ctx) return;
    const out = c.at(x, y, 1.6, 3, 0.0) ?? c.ui;
    c.tone(c.reverbIn, c.note(-24), 3.2, 'sawtooth', 0.14, { slide: 0.35 });
    c.tone(out, c.note(-36), 2.6, 'sine', 0.3, { slide: 0.5 });
    c.noise(c.reverbIn, 2.8, 0.22, 'lowpass', 2200, 40);
    if (mine) [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => c.tone(c.ui, c.note(s + 12), 0.9, 'triangle', 0.05, { delay: 0.9 + i * 0.1 }));
  },
});

export type BloomSfx = ReturnType<typeof bloomSfx>;
