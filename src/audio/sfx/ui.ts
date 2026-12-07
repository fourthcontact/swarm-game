/** Interface sounds: clicks, orders, and the multiplayer room. Centre, dry. */

import type { SfxCore } from './core';
import { isEmote } from '../../sim/pings';

/** A ping's two notes by kind (PING_KINDS): ping, help, attack, defend, going, danger; then the emotes (#406): cheer, jeer, laugh, wow. */
const PING_NOTES: readonly (readonly [number, number])[] = [[19, 24], [24, 19], [24, 31], [12, 19], [19, 26], [7, 0], [24, 36], [10, 5], [28, 24], [17, 29]];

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

  /**
   * An ally's map ping or flag (#402): a bright two-note chirp, its pitch by
   * kind so the ear tells a Danger (low, falling) from a plain ping. Throttled,
   * so a burst of flags sounds once.
   */
  ping(kind: number): void {
    // emotes (#406) on their own throttle, so a cheer never swallows a flag's chirp
    if (!c.ctx || !c.throttle(isEmote(kind) ? 'emote' : 'ping', 250)) return;
    const [a, b] = PING_NOTES[kind] ?? PING_NOTES[0];
    c.tone(c.ui, c.note(a), 0.12, 'sine', 0.06);
    c.tone(c.ui, c.note(b), 0.16, 'triangle', 0.045, { delay: 0.07 });
  },

  /**
   * An ally answered your flag (#403): the ping's chirp, shorter. Yes rises
   * (help is coming), no falls and is quieter.
   */
  pingAck(ok: boolean): void {
    if (!c.ctx || !c.throttle('pingAck', 250)) return;
    const [a, b] = ok ? [24, 31] : [12, 7];
    c.tone(c.ui, c.note(a), 0.08, 'sine', ok ? 0.05 : 0.035);
    c.tone(c.ui, c.note(b), 0.12, 'triangle', ok ? 0.04 : 0.025, { delay: 0.06 });
  },

  /** Start's countdown (#184): a tick for 3, 2, 1, and a higher one at go. */
  countTick(n: number): void {
    if (!c.ctx) return;
    c.tone(c.ui, c.note(n > 0 ? 12 : 24), n > 0 ? 0.12 : 0.3, 'sine', 0.05);
  },
});

export type UiSfx = ReturnType<typeof uiSfx>;
