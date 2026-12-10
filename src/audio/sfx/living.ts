/** Living-map events: wild swarms, warlords, Hold the line, strongholds, supply drops, the Colossus. */

import { NEUTRAL } from '../../sim/constants';
import { VOICE, type SfxCore } from './core';

export const livingSfx = (c: SfxCore) => ({
  /** Wild swarm arrives: a low, rough two-note horn. */
  swarmHorn(): void {
    if (!c.ctx) return;
    c.tone(c.ui, c.note(-24), 1.6, 'sawtooth', 0.05, { attack: 0.25, slide: 0.94 });
    c.tone(c.ui, c.note(-17), 1.4, 'sawtooth', 0.035, { attack: 0.25, delay: 0.5, slide: 0.94 });
    c.noise(c.reverbIn, 1.4, 0.08, 'lowpass', 900, 200);
  },

  /** A warlord's sting (#66): a short brassy motif in its colour's register. */
  warlordSting(faction: number): void {
    if (!c.ctx) return;
    const v = VOICE[faction] ?? VOICE[NEUTRAL];
    const o = 12 * (v.octave - 2);
    [0, 3, -2, 0].forEach((s, i) => c.tone(c.ui, c.note(s + o - 12), i === 3 ? 0.9 : 0.28, 'sawtooth', 0.04, { delay: i * 0.17, attack: 0.03 }));
    c.tone(c.reverbIn, c.note(o - 24), 1.2, v.type, 0.06, { delay: 0.51, attack: 0.05 });
    c.noise(c.reverbIn, 0.5, 0.05, 'lowpass', 600, 200);
  },

  /** Holding the line (#67): a wave arrives. A long, rising horn over a rumble. */
  siegeWave(): void {
    if (!c.ctx) return;
    c.tone(c.ui, c.note(-26), 1.8, 'sawtooth', 0.055, { attack: 0.3, slide: 1.04 });
    c.tone(c.ui, c.note(-14), 1.2, 'sawtooth', 0.03, { attack: 0.3, delay: 0.3 });
    c.noise(c.reverbIn, 1.6, 0.08, 'lowpass', 500, 120);
  },

  /** Holding the line: a boon on offer. Three bright, rising notes. */
  boonOffer(): void {
    if (!c.ctx) return;
    [12, 16, 19].forEach((s, i) => c.tone(c.ui, c.note(s), 0.3, 'triangle', 0.04, { delay: i * 0.08 }));
  },

  /** Holding the line: your capital has fallen. A fast, urgent alarm. */
  capitalAlarm(): void {
    if (!c.ctx) return;
    for (let k = 0; k < 4; k++) c.tone(c.ui, c.note(k % 2 ? 7 : 12), 0.16, 'square', 0.035, { delay: k * 0.18 });
  },

  /** Holding the line: the clock ran out and the capital stood. */
  lineHeld(): void {
    if (!c.ctx) return;
    [0, 7, 12, 19].forEach((s, i) => c.tone(c.reverbIn, c.note(s), 1.4, 'triangle', 0.05, { delay: i * 0.14, attack: 0.02 }));
  },

  /** A stronghold's citadel is under attack: a low two-note horn. */
  citadelBreach(): void {
    if (!c.ctx) return;
    c.tone(c.ui, c.note(-24), 1.1, 'sawtooth', 0.05, { attack: 0.15, slide: 0.97 });
    c.tone(c.ui, c.note(-19), 1.3, 'sawtooth', 0.045, { attack: 0.15, delay: 0.55, slide: 0.97 });
    c.noise(c.reverbIn, 1, 0.05, 'lowpass', 700, 180);
  },

  /** The citadel falls to you: a bright fanfare. */
  citadelFall(): void {
    if (!c.ctx) return;
    [0, 4, 7, 12, 16].forEach((s, i) => c.tone(c.reverbIn, c.note(s), 0.6 + i * 0.1, 'triangle', 0.05, { delay: i * 0.1 }));
    c.tone(c.reverbIn, c.note(-12), 1.6, 'sawtooth', 0.04, { delay: 0.5, attack: 0.05 });
  },

  /** A warlord's stronghold falls: a crash, then a rising chord. */
  domainBroken(): void {
    if (!c.ctx) return;
    c.noise(c.reverbIn, 0.9, 0.09, 'lowpass', 1200, 150);
    c.tone(c.ui, c.note(-12), 0.6, 'sawtooth', 0.05, { slide: 0.6 });
    [0, 4, 7, 12].forEach((s, i) => c.tone(c.reverbIn, c.note(s), 1.1, 'triangle', 0.045, { delay: 0.35 + i * 0.08 }));
  },

  /** Supply drop incoming: a bright falling chime. */
  dropIncoming(): void {
    if (!c.ctx) return;
    [24, 19, 16, 12].forEach((s, i) => c.tone(c.ui, c.note(s), 0.5, 'sine', 0.035, { delay: i * 0.09 }));
  },

  /** Echoes (#443): a drop is coming where the Echoes voted. A soft, hollow chord that swells, unlike the drop's chime. */
  echoAttune(): void {
    if (!c.ctx) return;
    [0, 7, 14, 19].forEach((s, i) => c.tone(c.reverbIn, c.note(s), 1.6, 'sine', 0.045, { attack: 0.4, delay: i * 0.06 }));
  },

  /**
   * Echoes: your wisp rises. A bright glide upward over a low swell, loud
   * enough to carry over the defeat drone it follows.
   */
  echoRise(): void {
    if (!c.ctx) return;
    c.tone(c.ui, c.note(-5), 1.4, 'sine', 0.05, { attack: 0.3 });
    [7, 14].forEach((s, i) => c.tone(c.reverbIn, c.note(s), 1.3, 'triangle', 0.06, { attack: 0.12, slide: 1.5, delay: i * 0.12 }));
  },

  dropTaken(x: number, y: number, mine: boolean): void {
    if (!c.ctx) return;
    const out = c.at(x, y, mine ? 1.2 : 0.6, 1.2, 0.03);
    if (!out) return;
    [12, 16, 19, 24].forEach((s, i) => c.tone(out, c.note(s + 12), 0.6, 'triangle', 0.05, { delay: i * 0.06 }));
  },

  /** The Colossus: a distant, heavy drum roll. */
  colossus(): void {
    if (!c.ctx) return;
    [0, 0.45, 0.9].forEach((d) => c.tone(c.reverbIn, c.note(-29), 0.9, 'sine', 0.22, { delay: d, slide: 0.7 }));
    c.tone(c.ui, c.note(-21), 2.4, 'sawtooth', 0.04, { attack: 0.8 });
  },

  stomp(x: number, y: number): void {
    if (!c.ctx) return;
    const out = c.at(x, y, 0.9, 0.6, 0.05);
    if (!out) return;
    c.tone(out, c.note(-24), 0.5, 'sine', 0.2, { slide: 0.6 });
    c.noise(out, 0.3, 0.08, 'lowpass', 600, 80);
  },

  colossusDown(x: number, y: number, mine: boolean): void {
    if (!c.ctx) return;
    const out = c.at(x, y, 1.3, 2.5, 0.0);
    if (!out) return;
    c.tone(out, c.note(-17), 2.2, 'sawtooth', 0.12, { slide: 0.5 });
    c.noise(out, 1.8, 0.2, 'lowpass', 1800, 60);
    if (mine) [0, 7, 12, 19, 24].forEach((s, i) => c.tone(c.ui, c.note(s + 12), 0.7, 'triangle', 0.05, { delay: 0.4 + i * 0.08 }));
  },
});

export type LivingSfx = ReturnType<typeof livingSfx>;
