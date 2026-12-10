/**
 * The bar you get once you're out and watching (#406): step through the
 * players still in (the camera follows), cheer or jeer, and mute others'
 * emotes. Icons only (#295): the eye takes the colour of whoever it follows,
 * with their dots and nests beside it.
 *
 * An emote goes where you put it (#453): tap its button, then the map; or
 * drag the button onto the map. The picked emote rides under the cursor.
 */
import type { GameView } from '../../game/view';
import { hex } from '../../game/view/feedback';
import { echoOf } from '../../sim/echoes';
import { emoteKind, EMOTE_KINDS } from '../../sim/pings';
import { pingIcon } from '../common/pingicons';
import { setHtml, setStyle } from '../common/patch';
import { clientToWorld, EMOTE_DRAG, Watch } from '../../game/view/watch';
import type { Camera } from '../../render/camera';
import type { Renderer } from '../../render/renderer';
import './spectate.css';

const EYE = '<svg viewBox="-12 -12 24 24" aria-hidden="true"><path d="M-10,0 Q0,-9 10,0 Q0,9 -10,0 Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle r="3.6" fill="currentColor"/></svg>';
const SOUND = '<svg viewBox="-12 -12 24 24" aria-hidden="true"><path d="M-9,-3.5 H-5 L1,-9 V9 L-5,3.5 H-9 Z" fill="currentColor"/><path class="on" d="M4.5,-4.5 a6.5,6.5 0 0 1 0,9 M7.5,-7.5 a10.5,10.5 0 0 1 0,15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path class="off" d="M4,-4 L10,4 M10,-4 L4,4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
/** Your Echo (#443): a wisp with its ring */
const WISP = '<svg viewBox="-12 -12 24 24" aria-hidden="true"><circle r="9" fill="currentColor" opacity="0.22"/><path d="M6.4,-6.4 A9,9 0 1 1 -6.4,-6.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle r="3.6" fill="#fff"/></svg>';
const ARROW = (d: 1 | -1) => `<svg viewBox="-12 -12 24 24" aria-hidden="true"><path d="${d > 0 ? 'M-3,-7 L4,0 L-3,7' : 'M3,-7 L-4,0 L3,7'}" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

export class SpectateBar {
  readonly el: HTMLDivElement;
  private readonly eye: HTMLButtonElement;
  private readonly count: HTMLElement;
  private readonly mute: HTMLButtonElement;
  private readonly echo: HTMLButtonElement;
  /** the picked or dragged emote, under the pointer (#453) */
  private readonly ghost: HTMLDivElement;
  private game: GameView | null = null;
  /** your Echo has risen and the camera went to it once (#443) */
  private risen = false;
  /** a press on an emote button: a tap picks it, a drag drops it where it's let go (#453) */
  private press: { id: number; k: number; x: number; y: number; drag: boolean } | null = null;
  /** the click after a drag isn't a tap on the button */
  private dragged = false;
  private readonly onMove = (e: PointerEvent) => this.moved(e);

  constructor(
    parent: HTMLElement,
    private readonly camera: Camera,
    private readonly renderer: Renderer,
  ) {
    const el = (this.el = document.createElement('div'));
    el.className = 'spec-bar';
    el.hidden = true;
    el.innerHTML =
      `<div class="spec-watch"><button data-s="prev" aria-label="Previous player">${ARROW(-1)}</button>` +
      `<button data-s="eye" class="spec-eye" aria-label="Follow a player">${EYE}<span class="spec-count"></span></button>` +
      `<button data-s="next" aria-label="Next player">${ARROW(1)}</button>` +
      `<button data-s="echo" class="spec-echo" aria-label="Follow your Echo" hidden>${WISP}</button></div>` +
      `<div class="spec-emotes">${EMOTE_KINDS.map((e) => `<button data-e="${emoteKind(e)}" aria-label="${e}">${pingIcon(emoteKind(e))}</button>`).join('')}` +
      `<button data-s="mute" class="spec-mute" aria-label="Mute others' emotes">${SOUND}</button></div>`;
    parent.appendChild(el);
    this.eye = el.querySelector('.spec-eye')!;
    this.count = el.querySelector('.spec-count')!;
    this.mute = el.querySelector('.spec-mute')!;
    this.echo = el.querySelector('.spec-echo')!;
    const ghost = (this.ghost = document.createElement('div'));
    ghost.className = 'spec-ghost';
    ghost.hidden = true;
    parent.appendChild(ghost);
    addEventListener('pointermove', this.onMove);
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const b = (e.target as Element).closest('button');
      const g = this.game, watch = g?.watch;
      if (!b || !g || !watch) return;
      b.blur();
      // an emote: a tap picks it for the next tap on the map, or puts it down (#453)
      if (b.dataset.e) {
        if (this.dragged) return void (this.dragged = false);
        watch.arm(Number(b.dataset.e));
        return void this.update(g);
      }
      const w = g.world;
      if (b.dataset.s === 'prev') watch.cycle(w, -1);
      else if (b.dataset.s === 'next') watch.cycle(w, 1);
      // the eye: let go of whoever it follows, or pick someone up
      else if (b.dataset.s === 'eye') watch.faction >= 0 ? watch.follow(-1) : watch.cycle(w, 1);
      else if (b.dataset.s === 'mute') g.pings.muted = !g.pings.muted;
      // your Echo (#443): ride along with it again
      else if (b.dataset.s === 'echo' && echoOf(w, g.human)) watch.followEcho(g.human);
      this.update(g);
    });
    // Pointer events stop here: a tap on the bar isn't a tap on the map.
    el.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      const b = (e.target as Element).closest<HTMLButtonElement>('button[data-e]');
      this.dragged = false;
      if (!b) return;
      // held, so the drag's moves and its release come back here, not to the map
      b.setPointerCapture(e.pointerId);
      this.press = { id: e.pointerId, k: Number(b.dataset.e), x: e.clientX, y: e.clientY, drag: false };
    });
    el.addEventListener('pointerup', (e) => this.released(e));
    el.addEventListener('pointercancel', () => this.endPress());
  }

  /** Window pointer moves: a press on an emote past EMOTE_DRAG is a drag; the ghost follows the pointer. */
  private moved(e: PointerEvent): void {
    const p = this.press;
    if (p && p.id === e.pointerId && !p.drag && Math.hypot(e.clientX - p.x, e.clientY - p.y) > EMOTE_DRAG) p.drag = true;
    const k = p?.drag ? p.k : e.pointerType === 'mouse' ? (this.game?.watch?.armed ?? -1) : -1;
    this.showGhost(k, e.clientX, e.clientY);
  }

  /** A drag let go over the map drops its emote there (#453). Let go over the bar, it does nothing. */
  private released(e: PointerEvent): void {
    const p = this.press, g = this.game;
    if (!p || p.id !== e.pointerId) return;
    this.endPress();
    if (!p.drag) return;
    this.dragged = true;
    if (!g || document.elementFromPoint(e.clientX, e.clientY) !== this.renderer.canvas) return;
    const [x, y] = clientToWorld(this.camera, this.renderer.canvas.getBoundingClientRect(), this.renderer.dpr, e.clientX, e.clientY);
    g.watch?.disarm();
    g.ping(x, y, 0, p.k);
    this.update(g);
  }

  private endPress(): void {
    this.press = null;
    this.showGhost(-1, 0, 0);
  }

  private showGhost(k: number, x: number, y: number): void {
    const on = k >= 0 && !this.el.hidden;
    if (this.ghost.hidden === on) this.ghost.hidden = !on;
    if (!on) return;
    if (this.ghost.dataset.k !== String(k)) {
      this.ghost.dataset.k = String(k);
      this.ghost.innerHTML = pingIcon(k);
    }
    this.ghost.style.transform = `translate(${x}px, ${y}px)`;
  }

  /** The match is over: take the bar, its ghost and its listener away. */
  dispose(): void {
    removeEventListener('pointermove', this.onMove);
    this.el.remove();
    this.ghost.remove();
  }

  /** Shown while you watch, not once the match is over. Returns whether it shows. */
  update(g: GameView): boolean {
    this.game = g;
    // the camera's follow lives in this chunk too: the view holds it once you watch
    if (g.spectating && !g.watch) g.watch = new Watch(this.camera);
    const on = g.spectating && !g.result;
    if (this.el.hidden === on) this.el.hidden = !on;
    if (!on) {
      g.watch?.disarm();
      this.showGhost(-1, 0, 0);
      return false;
    }
    const armed = g.watch?.armed ?? -1;
    for (const b of this.el.querySelectorAll<HTMLButtonElement>('button[data-e]')) b.classList.toggle('armed', Number(b.dataset.e) === armed);
    if (armed < 0 && !this.press?.drag) this.showGhost(-1, 0, 0);
    const f = g.watch?.faction ?? -1, w = g.world;
    this.eye.classList.toggle('on', f >= 0);
    setStyle(this.eye, '--c', f >= 0 ? hex(f) : '');
    let nests = 0;
    if (f >= 0) for (const n of w.nests) if (n.owner === f) nests++;
    setHtml(this.count, f >= 0 ? `<b>${w.unitCount[f]}</b><em>⬡${nests}</em>` : '');
    this.mute.classList.toggle('muted', g.pings.muted);
    // Echoes (#443): the button shows once yours rises, lit while the camera rides it, and
    // pulses until you first move it. When it rises, the camera goes to it.
    const mine = echoOf(w, g.human);
    if (mine && !this.risen && g.watch) {
      this.risen = true;
      g.watch.followEcho(g.human);
    }
    if (this.echo.hidden === !!mine) this.echo.hidden = !mine;
    if (mine) {
      setStyle(this.echo, '--c', hex(g.human));
      this.echo.classList.toggle('on', g.watch?.echo === g.human);
      this.echo.classList.toggle('fresh', !mine.steered);
    }
    return true;
  }
}
