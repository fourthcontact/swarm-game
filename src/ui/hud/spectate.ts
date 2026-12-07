/**
 * The bar you get once you're out and watching (#406): step through the
 * players still in (the camera follows), cheer or jeer, and mute others'
 * emotes. Icons only (#295): the eye takes the colour of whoever it follows,
 * with their dots and nests beside it.
 */
import type { GameView } from '../../game/view';
import { hex } from '../../game/view/feedback';
import { MUTE_KEY } from '../../game/view/pings';
import { writeKey } from '../../common/storage';
import { emoteKind, EMOTE_KINDS } from '../../sim/pings';
import { pingIcon } from '../common/pingicons';
import { setHtml, setStyle } from '../common/patch';
import { Watch } from '../../game/view/watch';
import type { Camera } from '../../render/camera';
import './spectate.css';

const EYE = '<svg viewBox="-12 -12 24 24" aria-hidden="true"><path d="M-10,0 Q0,-9 10,0 Q0,9 -10,0 Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle r="3.6" fill="currentColor"/></svg>';
const SOUND = '<svg viewBox="-12 -12 24 24" aria-hidden="true"><path d="M-9,-3.5 H-5 L1,-9 V9 L-5,3.5 H-9 Z" fill="currentColor"/><path class="on" d="M4.5,-4.5 a6.5,6.5 0 0 1 0,9 M7.5,-7.5 a10.5,10.5 0 0 1 0,15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path class="off" d="M4,-4 L10,4 M10,-4 L4,4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
const ARROW = (d: 1 | -1) => `<svg viewBox="-12 -12 24 24" aria-hidden="true"><path d="${d > 0 ? 'M-3,-7 L4,0 L-3,7' : 'M3,-7 L-4,0 L3,7'}" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

export class SpectateBar {
  readonly el: HTMLDivElement;
  private readonly eye: HTMLButtonElement;
  private readonly count: HTMLElement;
  private readonly mute: HTMLButtonElement;
  private game: GameView | null = null;

  constructor(
    parent: HTMLElement,
    private readonly camera: Camera,
  ) {
    const el = (this.el = document.createElement('div'));
    el.className = 'spec-bar';
    el.hidden = true;
    el.innerHTML =
      `<div class="spec-watch"><button data-s="prev" aria-label="Previous player">${ARROW(-1)}</button>` +
      `<button data-s="eye" class="spec-eye" aria-label="Follow a player">${EYE}<span class="spec-count"></span></button>` +
      `<button data-s="next" aria-label="Next player">${ARROW(1)}</button></div>` +
      `<div class="spec-emotes">${EMOTE_KINDS.map((e) => `<button data-e="${emoteKind(e)}" aria-label="${e}">${pingIcon(emoteKind(e))}</button>`).join('')}` +
      `<button data-s="mute" class="spec-mute" aria-label="Mute others' emotes">${SOUND}</button></div>`;
    parent.appendChild(el);
    this.eye = el.querySelector('.spec-eye')!;
    this.count = el.querySelector('.spec-count')!;
    this.mute = el.querySelector('.spec-mute')!;
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const b = (e.target as Element).closest('button');
      const g = this.game, watch = g?.watch;
      if (!b || !g || !watch) return;
      b.blur();
      if (b.dataset.e) return g.emote(Number(b.dataset.e));
      const w = g.world;
      if (b.dataset.s === 'prev') watch.cycle(w, -1);
      else if (b.dataset.s === 'next') watch.cycle(w, 1);
      // the eye: let go of whoever it follows, or pick someone up
      else if (b.dataset.s === 'eye') watch.faction >= 0 ? watch.follow(-1) : watch.cycle(w, 1);
      else if (b.dataset.s === 'mute') {
        g.pings.muted = !g.pings.muted;
        writeKey(MUTE_KEY, g.pings.muted ? '1' : '0');
      }
      this.update(g);
    });
    // Pointer events stop here: a tap on the bar isn't a tap on the map.
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
  }

  /** Shown while you watch, not once the match is over. Returns whether it shows. */
  update(g: GameView): boolean {
    this.game = g;
    // the camera's follow lives in this chunk too: the view holds it once you watch
    if (g.spectating && !g.watch) g.watch = new Watch(this.camera);
    const on = g.spectating && !g.result;
    if (this.el.hidden === on) this.el.hidden = !on;
    if (!on) return false;
    const f = g.watch?.faction ?? -1, w = g.world;
    this.eye.classList.toggle('on', f >= 0);
    setStyle(this.eye, '--c', f >= 0 ? hex(f) : '');
    let nests = 0;
    if (f >= 0) for (const n of w.nests) if (n.owner === f) nests++;
    setHtml(this.count, f >= 0 ? `<b>${w.unitCount[f]}</b><em>⬡${nests}</em>` : '');
    this.mute.classList.toggle('muted', g.pings.muted);
    return true;
  }
}
