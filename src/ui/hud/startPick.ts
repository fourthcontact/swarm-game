/**
 * Choose your start (#514): three nest shapes by your start nest early in
 * the match, the one it is now lit. Tap or click one to retype it. A bar
 * under them runs down to the end of the window. No text (show, don't tell).
 */
import { MATCH_HEX } from '../../render/palette';
import { NEST_NAMES } from '../../sim/constants';
import type { StartPickSpot } from '../../game/view/startPick';
import { nestIcon } from '../common/nesticon';
import { setStyle } from '../common/patch';
import './startPick.css';

/** How long a tapped choice pulses while its order is on the way (ms). */
const PENDING_MS = 1500;

export class StartPicker {
  private readonly el: HTMLDivElement;
  private readonly bar: HTMLDivElement;
  private readonly buttons = new Map<number, HTMLButtonElement>();
  private pending = -1;
  private pendingAt = 0;

  constructor(parent: HTMLElement, private readonly pick: (type: number) => void) {
    this.el = document.createElement('div');
    this.el.className = 'start-pick';
    this.bar = document.createElement('div');
    this.bar.className = 'start-pick-bar';
    parent.appendChild(this.el);
  }

  private build(types: readonly number[]): void {
    const row = document.createElement('div');
    row.className = 'start-pick-row';
    for (const t of types) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'start-pick-btn';
      b.innerHTML = nestIcon(t);
      b.dataset.type = String(t);
      // for screen readers only: on screen it's the shape alone
      b.setAttribute('aria-label', NEST_NAMES[t]);
      b.addEventListener('pointerdown', (e) => e.stopPropagation());
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        this.pending = t;
        this.pendingAt = performance.now();
        this.pick(t);
      });
      row.appendChild(b);
      this.buttons.set(t, b);
    }
    this.el.append(row, this.bar);
  }

  /** Each frame: place it, or hide it when `spot` is null. */
  place(spot: StartPickSpot | null, human: number): void {
    this.el.classList.toggle('on', !!spot);
    if (!spot) return;
    if (!this.buttons.size) this.build(spot.types);
    const c = MATCH_HEX[human] ?? '#fff';
    if (this.el.style.getPropertyValue('--c') !== c) this.el.style.setProperty('--c', c);
    if (this.pending === spot.type || performance.now() - this.pendingAt > PENDING_MS) this.pending = -1;
    for (const [t, b] of this.buttons) {
      b.classList.toggle('lit', t === spot.type);
      b.classList.toggle('pending', t === this.pending);
    }
    this.el.classList.toggle('above', spot.above);
    setStyle(this.el, 'transform', `translate(${spot.x}px, ${spot.y}px) translate(-50%, ${spot.above ? '-100%' : '0'})`);
    setStyle(this.bar, 'transform', `scaleX(${spot.left.toFixed(3)})`);
  }
}
