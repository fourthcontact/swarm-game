/** Interface sounds: clicks, orders, and the multiplayer room. Centre, dry. */

import type { SfxCore } from './core';

export const uiSfx = (c: SfxCore) => ({
  click(): void {
    if (!c.ctx || !c.throttle('click', 45)) return;
    c.tone(c.ui, 1320, 0.05, 'sine', 0.05, { slide: 0.75 });
  },

  order(): void {
    if (!c.ctx || !c.throttle('order', 70)) return;
    c.tone(c.ui, 660, 0.09, 'triangle', 0.06, { slide: 1.5 });
    c.tone(c.ui, 990, 0.08, 'sine', 0.04, { slide: 1.25, delay: 0.035 });
  },

  fail(): void {
    if (!c.ctx || !c.throttle('fail', 150)) return;
    c.tone(c.ui, 180, 0.16, 'square', 0.035, { slide: 0.8 });
  },

  /** Someone came into the room (#184): two soft rising notes. */
  joined(): void {
    if (!c.ctx || !c.throttle('joined', 200)) return;
    [7, 12].forEach((st, i) => c.tone(c.ui, c.note(st), 0.22, 'triangle', 0.04, { delay: i * 0.09 }));
  },

  /** Someone left the room (#184): the same two notes, falling. */
  left(): void {
    if (!c.ctx || !c.throttle('left', 200)) return;
    [7, 0].forEach((st, i) => c.tone(c.ui, c.note(st), 0.22, 'triangle', 0.03, { delay: i * 0.09 }));
  },

  /** Start's countdown (#184): a tick for 3, 2, 1, and a higher one at go. */
  countTick(n: number): void {
    if (!c.ctx) return;
    c.tone(c.ui, c.note(n > 0 ? 12 : 24), n > 0 ? 0.12 : 0.3, 'sine', 0.05);
  },
});

export type UiSfx = ReturnType<typeof uiSfx>;
