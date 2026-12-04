/**
 * The run map's march (#309): your dots stream to the new node, then the move happens.
 * While it plays, the map's other ways out (Leave, How to play, the camp) wait: leaving
 * mid-march used to fade to the hub and then start the battle anyway.
 */

export interface Timer {
  set(fn: () => void, ms: number): unknown;
}

const realTimer: Timer = { set: (fn, ms) => setTimeout(fn, ms) };

export interface MarchGate {
  /** a march is under way */
  readonly moving: boolean;
  /**
   * March for `ms`, then `arrive`. False if a march is already under way.
   * A march that arrives stays under way: `arrive` replaces the map, so this one never takes input again.
   * If `arrive` throws, the map is free again and `failed` gets the error: never strand the map mid-march.
   */
  start(ms: number, arrive: () => void, failed: (err: unknown) => void): boolean;
  /** Run `fn` only when no march is under way. */
  idle(fn: () => void): void;
}

export function marchGate(timer: Timer = realTimer): MarchGate {
  let moving = false;
  return {
    get moving() {
      return moving;
    },
    start(ms, arrive, failed) {
      if (moving) return false;
      moving = true;
      timer.set(() => {
        try {
          arrive();
        } catch (err) {
          moving = false;
          failed(err);
        }
      }, ms);
      return true;
    },
    idle(fn) {
      if (!moving) fn();
    },
  };
}
