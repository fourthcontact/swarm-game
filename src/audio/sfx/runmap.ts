/** The campaign outside battles: the run map, camp, rewards, debrief and hub. */

import type { SfxCore } from './core';

export const runmapSfx = (c: SfxCore) => ({
  /** Pointer over a node. */
  mapHover(): void {
    if (!c.ctx || !c.throttle('mapHover', 90)) return;
    c.tone(c.ui, c.note(24), 0.05, 'sine', 0.018);
  },

  /** A node picked for its preview. */
  mapSelect(): void {
    if (!c.ctx || !c.throttle('mapSelect', 80)) return;
    c.tone(c.ui, c.note(12), 0.12, 'triangle', 0.045);
    c.tone(c.ui, c.note(19), 0.14, 'triangle', 0.035, { delay: 0.05 });
  },

  /** The swarm sets off along a link: a few soft, quick steps rising. */
  march(): void {
    if (!c.ctx) return;
    [0, 3, 7].forEach((s, i) => c.tone(c.ui, c.note(s - 12), 0.12, 'triangle', 0.06, { delay: i * 0.09 }));
    c.noise(c.ui, 0.3, 0.03, 'bandpass', 900, 400);
  },

  /** The Bloom advances at the end of a turn: a low, slow swell. */
  bloomAdvance(): void {
    if (!c.ctx) return;
    c.tone(c.ui, c.note(-24), 1.6, 'sawtooth', 0.05, { attack: 0.6, slide: 1.06 });
    c.tone(c.ui, c.note(-23), 1.6, 'sawtooth', 0.035, { attack: 0.7 });
    c.noise(c.reverbIn, 1.6, 0.06, 'lowpass', 200, 700);
  },

  /** A node falls to the Bloom: a wet, low crunch. `i` staggers several. */
  swallow(i = 0): void {
    if (!c.ctx) return;
    const d = 0.25 + i * 0.16;
    c.noise(c.ui, 0.35, 0.09, 'lowpass', 1400, 120, d);
    c.tone(c.ui, c.note(-17), 0.4, 'sine', 0.12, { slide: 0.6, delay: d });
  },

  /** A brood wounded: a dull falling pair. */
  broodWounded(): void {
    if (!c.ctx) return;
    c.tone(c.ui, c.note(3), 0.3, 'triangle', 0.05, { slide: 0.85 });
    c.tone(c.ui, c.note(-2), 0.4, 'triangle', 0.045, { slide: 0.85, delay: 0.14 });
  },

  /** A brood lost: a low toll with a long tail. */
  broodLost(): void {
    if (!c.ctx) return;
    c.tone(c.reverbIn, c.note(-12), 2.4, 'sine', 0.16, { attack: 0.01 });
    c.tone(c.reverbIn, c.note(-5), 2.0, 'sine', 0.06, { attack: 0.01 });
    c.tone(c.ui, c.note(-24), 1.6, 'sine', 0.12, { slide: 0.9 });
  },

  /** A brood rescued: a short rising fanfare. */
  broodRescued(): void {
    if (!c.ctx) return;
    [0, 3, 7, 12, 15].forEach((s, i) => c.tone(c.ui, c.note(s), 0.35, 'triangle', 0.05, { delay: 0.25 + i * 0.07 }));
  },

  /** Camp: biomass spent on an unlock. */
  biomassSpent(): void {
    if (!c.ctx) return;
    c.noise(c.ui, 0.2, 0.05, 'bandpass', 1800, 600);
    c.tone(c.ui, c.note(7), 0.18, 'sine', 0.05, { slide: 0.7 });
    c.tone(c.ui, c.note(19), 0.3, 'triangle', 0.04, { delay: 0.1 });
  },

  /** Debrief (#272): biomass gained, a bright upward shimmer. */
  biomassGained(): void {
    if (!c.ctx) return;
    c.noise(c.ui, 0.18, 0.035, 'bandpass', 2400, 800);
    [12, 19, 24].forEach((s, i) => c.tone(c.ui, c.note(s), 0.25, 'triangle', 0.035, { delay: i * 0.05 }));
  },

  /** Camp: a brood healed. */
  broodHealed(): void {
    if (!c.ctx) return;
    [7, 12, 19].forEach((s, i) => c.tone(c.ui, c.note(s), 0.4, 'sine', 0.04, { delay: i * 0.06, attack: 0.03 }));
  },

  /** Camp: a brood's cap grown. */
  broodGrown(): void {
    if (!c.ctx) return;
    c.tone(c.ui, c.note(0), 0.35, 'triangle', 0.05, { slide: 1.5 });
    c.tone(c.ui, c.note(12), 0.3, 'triangle', 0.035, { delay: 0.12 });
  },

  /** The checkpoint reached: a bright two-chord chime. */
  checkpointReached(): void {
    if (!c.ctx) return;
    [0, 7, 12].forEach((s) => c.tone(c.reverbIn, c.note(s), 1.2, 'sine', 0.05, { attack: 0.02 }));
    [3, 10, 15].forEach((s) => c.tone(c.reverbIn, c.note(s), 1.4, 'sine', 0.04, { attack: 0.02, delay: 0.35 }));
  },

  /** The checkpoint saves the run: time rewinding, then the chime. */
  checkpointRestart(): void {
    if (!c.ctx) return;
    c.tone(c.ui, c.note(24), 0.8, 'sine', 0.05, { slide: 0.25 });
    c.noise(c.reverbIn, 0.8, 0.06, 'bandpass', 3000, 300);
    [0, 7, 12].forEach((s, i) => c.tone(c.reverbIn, c.note(s), 1.2, 'sine', 0.05, { delay: 0.8 + i * 0.08 }));
  },

  /** Rewards: three cards dealt, one soft flick each. */
  cardsRevealed(): void {
    if (!c.ctx) return;
    [0, 1, 2].forEach((i) => {
      c.noise(c.ui, 0.06, 0.03, 'highpass', 4000, 2000, i * 0.09);
      c.tone(c.ui, c.note(12 + i * 4), 0.12, 'triangle', 0.03, { delay: i * 0.09 + 0.01 });
    });
  },

  /** Rewards: a pick. Rarer picks ring higher and longer. */
  rewardPick(tier: 'common' | 'uncommon' | 'rare'): void {
    if (!c.ctx) return;
    const notes = tier === 'rare' ? [0, 7, 12, 16, 19, 24] : tier === 'uncommon' ? [0, 7, 12, 16] : [0, 7, 12];
    notes.forEach((s, i) => c.tone(c.ui, c.note(s + 12), 0.45, 'triangle', 0.045, { delay: i * 0.06 }));
    if (tier === 'rare') c.tone(c.reverbIn, c.note(24), 1.6, 'sine', 0.06, { attack: 0.05, delay: 0.3 });
  },

  /** Rewards: a reroll, cards swept away and dealt again. */
  rerollOffer(): void {
    if (!c.ctx) return;
    c.noise(c.ui, 0.25, 0.05, 'bandpass', 1200, 4000);
    c.tone(c.ui, c.note(7), 0.2, 'sine', 0.035, { slide: 1.6, delay: 0.05 });
  },

  /** Recruit pick (#297): a rescued brood calls out, two rising notes over a flick. */
  recruitArrives(): void {
    if (!c.ctx) return;
    c.noise(c.ui, 0.08, 0.025, 'highpass', 3000, 1500);
    [0, 5].forEach((s, i) => c.tone(c.ui, c.note(s + 7), 0.35, 'triangle', 0.04, { delay: 0.04 + i * 0.14, slide: 1.06 }));
  },

  /** Rewards: a pact taken. Power with a shadow: a low minor stab under the chime. */
  pactTaken(): void {
    if (!c.ctx) return;
    c.tone(c.reverbIn, c.note(-24), 1.8, 'sawtooth', 0.07, { attack: 0.02, slide: 0.97 });
    [0, 3, 6].forEach((s) => c.tone(c.ui, c.note(s - 12), 1.0, 'triangle', 0.045, { attack: 0.01 }));
    [12, 15, 18].forEach((s, i) => c.tone(c.ui, c.note(s), 0.6, 'sine', 0.03, { delay: 0.25 + i * 0.07 }));
  },

  /** Hub: a new run begins. */
  runStart(): void {
    if (!c.ctx) return;
    [0, 7, 12].forEach((s, i) => c.tone(c.ui, c.note(s), 0.3, 'triangle', 0.05, { delay: i * 0.07 }));
  },

  /** A run battle fades in (#299): a low swell under a drum hit. A warlord's ground plays its sting instead. */
  battleEnter(): void {
    if (!c.ctx) return;
    c.tone(c.reverbIn, c.note(-24), 1.4, 'sine', 0.14, { attack: 0.35 });
    c.noise(c.ui, 0.5, 0.05, 'lowpass', 400, 60, 0.3);
    c.tone(c.ui, c.note(-12), 0.5, 'triangle', 0.07, { delay: 0.3, slide: 0.7 });
  },

  /** The run is won (#299): longer and higher than a battle's victory, which has just played. */
  runWon(): void {
    if (!c.ctx) return;
    [0, 4, 7, 12, 16, 19, 24, 28].forEach((s, i) => c.tone(c.ui, c.note(s + 12), 1.1, 'triangle', 0.05, { delay: 0.2 + i * 0.11 }));
    c.noise(c.ui, 1.2, 0.03, 'bandpass', 3000, 6000, 0.2);
    c.tone(c.reverbIn, c.note(0), 4, 'sine', 0.16, { attack: 0.6 });
  },

  /** Debrief: a brood made veteran (#299). Two rising notes and a glint. */
  broodVeteran(): void {
    if (!c.ctx) return;
    c.tone(c.ui, c.note(7), 0.25, 'square', 0.025, { delay: 0.05 });
    c.tone(c.ui, c.note(14), 0.5, 'triangle', 0.05, { delay: 0.16 });
    c.noise(c.ui, 0.15, 0.02, 'highpass', 6000, 9000, 0.16);
  },

  /** Hub: a run deleted. */
  runDelete(): void {
    if (!c.ctx) return;
    c.tone(c.ui, c.note(-5), 0.4, 'sine', 0.06, { slide: 0.5 });
    c.noise(c.ui, 0.3, 0.04, 'lowpass', 800, 100);
  },
});

export type RunmapSfx = ReturnType<typeof runmapSfx>;
