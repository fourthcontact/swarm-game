/** Domination, escalation and the end of a match. */

import type { SfxCore } from './core';

export const dominationSfx = (c: SfxCore) => ({
  /** Someone starts dominating: a rising fanfare if it's you, an alarm if not. */
  domStart(mine: boolean): void {
    if (!c.ctx) return;
    if (mine) {
      [0, 4, 7, 12].forEach((s, i) => c.tone(c.ui, c.note(s + 12), 0.7, 'triangle', 0.06, { delay: i * 0.1 }));
    } else {
      for (let k = 0; k < 3; k++) {
        c.tone(c.ui, c.note(7), 0.22, 'square', 0.045, { delay: k * 0.32 });
        c.tone(c.ui, c.note(6), 0.22, 'square', 0.045, { delay: k * 0.32 + 0.16 });
      }
    }
    c.tone(c.reverbIn, c.note(-24), 1.6, 'sawtooth', 0.07, { attack: 0.2 });
  },

  /** Domination broken: a falling sweep, relief for the rest. */
  domBreak(mine: boolean): void {
    if (!c.ctx) return;
    const notes = mine ? [12, 10, 7, 3] : [0, 7, 12];
    notes.forEach((s, i) => c.tone(c.ui, c.note(s), 0.5, mine ? 'sawtooth' : 'triangle', 0.045, { delay: i * 0.09 }));
  },

  /** Countdown tick in the last seconds; urgency 0..1 raises the pitch. */
  domTick(urgency: number, mine: boolean): void {
    if (!c.ctx) return;
    c.tone(c.ui, c.note((mine ? 19 : 12) + Math.round(urgency * 7)), 0.09, 'square', 0.035 + 0.025 * urgency);
  },

  eliminated(): void {
    if (!c.ctx) return;
    c.tone(c.ui, c.note(12), 1.4, 'sine', 0.05, { slide: 0.5 });
    c.tone(c.ui, c.note(15), 1.4, 'sine', 0.035, { slide: 0.5, delay: 0.1 });
  },

  escalation(): void {
    if (!c.ctx) return;
    c.tone(c.ui, c.note(-24), 2.5, 'sawtooth', 0.08, { attack: 0.6 });
    c.tone(c.ui, 58.27, 2.5, 'sawtooth', 0.06, { attack: 0.6 });
    c.noise(c.reverbIn, 2.2, 0.2, 'bandpass', 300, 2400);
  },

  victory(): void {
    if (!c.ctx) return;
    [0, 7, 12, 15, 19, 24].forEach((s, i) => c.tone(c.ui, c.note(s), 0.9, 'triangle', 0.07, { delay: i * 0.13 }));
    c.tone(c.reverbIn, c.note(-12), 3, 'sine', 0.2, { attack: 0.3 });
  },

  defeat(): void {
    if (!c.ctx) return;
    [12, 10, 7, 3, 0].forEach((s, i) => c.tone(c.ui, c.note(s), 0.9, 'sine', 0.07, { delay: i * 0.22, slide: 0.97 }));
    c.tone(c.reverbIn, c.note(-29), 3.5, 'sawtooth', 0.08, { attack: 0.4 });
  },
});

export type DominationSfx = ReturnType<typeof dominationSfx>;
