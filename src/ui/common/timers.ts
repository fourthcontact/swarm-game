/**
 * Timeouts owned by a screen, so its destroy can cancel the ones still
 * pending (#317): toasts fading out after the screen is gone, say.
 */
export interface Timers {
  /** run `f` after `ms`, unless cleared first */
  later: (f: () => void, ms: number) => void;
  /** cancel every pending timeout */
  clear: () => void;
  /** how many are pending */
  readonly size: number;
}

export function timers(): Timers {
  const live = new Set<ReturnType<typeof setTimeout>>();
  return {
    later: (f, ms) => {
      const t = setTimeout(() => {
        live.delete(t);
        f();
      }, ms);
      live.add(t);
    },
    clear: () => {
      for (const t of live) clearTimeout(t);
      live.clear();
    },
    get size() {
      return live.size;
    },
  };
}
