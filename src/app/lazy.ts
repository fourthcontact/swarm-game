/**
 * Parts of the app that load on first use (#197): the campaign, the tutorial,
 * the multiplayer room and the dev scenes. Each is its own chunk, so the main
 * chunk holds only what the menu and its demo battle need.
 */

import { el } from '../ui/common/dom';

/** A module loaded once, on first use. A failed load (offline, or a deploy removed its chunk) can be tried again. */
export class Lazy<T> {
  /** the loaded part, once it has loaded */
  value: T | null = null;
  private pending: Promise<T> | null = null;

  constructor(private readonly load: () => Promise<T>) {}

  get(): Promise<T> {
    return (this.pending ??= this.load().then(
      (v) => (this.value = v),
      (err: unknown) => {
        this.pending = null;
        throw err;
      },
    ));
  }

  /** Load it now, ahead of its first use. A failure is ignored: the real use reports it. */
  prefetch(): void {
    this.get().catch(() => {});
  }
}

/** How long a load may take before the spinner shows: most are cached by the menu's prefetch and take no time. */
const SPINNER_MS = 120;

/**
 * Run `use` once `part` has loaded. A slow load shows a spinner; a failed one
 * offers a reload (`failed`). `stale()` is checked when the load finishes: a
 * click elsewhere meanwhile (a match started, another screen opened) wins.
 */
export function withPart<T>(part: Lazy<T>, use: (v: T) => void, ui: HTMLElement, failed: (err: unknown) => void, stale: () => boolean = () => false): void {
  if (part.value) return use(part.value);
  const slow = setTimeout(() => ui.classList.add('loading'), SPINNER_MS);
  const done = () => {
    clearTimeout(slow);
    ui.classList.remove('loading');
  };
  part.get().then(
    (v) => {
      done();
      if (!stale()) use(v);
    },
    (err: unknown) => {
      done();
      failed(err);
    },
  );
}

/** After the menu shows and the page is idle, load these so a click on them doesn't wait. */
export function prefetchWhenIdle(parts: Lazy<unknown>[]): void {
  const go = () => parts.forEach((p) => p.prefetch());
  if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 4000 });
  else setTimeout(go, 1500);
}

/**
 * A chunk failed to load: the page is offline, or it is from an older deploy
 * whose chunks are gone. A reload gets the current build.
 */
export function loadFailedCard(back: () => void): HTMLDivElement {
  const m = el(
    `<div class="screen modal dim"><div class="card"><h2>Couldn't load</h2><p>You may be offline, or SWARM was updated since this page opened.</p><div class="row end"><button class="primary" data-a="reload">Reload</button><button data-a="back">Back</button></div></div></div>`,
  );
  m.querySelector('[data-a=reload]')!.addEventListener('click', () => location.reload());
  m.querySelector('[data-a=back]')!.addEventListener('click', back);
  return m;
}
