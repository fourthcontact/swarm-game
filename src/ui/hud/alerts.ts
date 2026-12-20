/**
 * Alert markers (#523): one per alert. Off screen, at the edge with an arrow
 * toward the nest: tap or click it to look there. Beside it, or above the
 * nest while it's on screen, a shield with the number of dots quick defend
 * would send: tap it to send them. A lost nest gets a dim marker and no
 * shield. No words: the icons are the flags' (Attack, Defend).
 *
 * The weak spot assist (a setting) has one green marker of the same kind: the
 * Going flag points to the enemy nest, and its button, the Attack flag with a
 * count, strikes it.
 */
import './alerts.css';
import type { AlertSpot } from '../../game/view/alertMarks';
import { pingIcon } from '../common/pingicons';
import { PING_KINDS } from '../../sim/pings';

/** How far the shield sits from an edge marker's middle (CSS px). */
const SEND_OFF = 46;
/** Room an edge marker keeps from a HUD card (CSS px): half the phone marker, and a gap. */
const CLEAR = 30;

/** A HUD card's box, in the layer's CSS px. */
export interface Box { l: number; t: number; r: number; b: number }
const ATTACK = PING_KINDS.indexOf('attack'), DEFEND = PING_KINDS.indexOf('defend'), GOING = PING_KINDS.indexOf('going');

export interface AlertActions {
  /** look at alert `id` */
  jump(id: number): void;
  /** send quick defend to alert `id` */
  defend(id: number): void;
  /** look at the weak spot */
  lookWeak(): void;
  /** strike the weak spot */
  strike(): void;
}

/**
 * Where an edge marker at (x, y), pointing `rot`, goes so it keeps off the
 * HUD's cards (#523): along its edge, past the card's end toward the middle
 * of a vw × vh screen (cards sit at the edges, such as the counter wheel in
 * a phone's top-right corner).
 */
export function slideOff(x: number, y: number, rot: number, boxes: readonly Box[], vw: number, vh: number): [number, number] {
  // rot 0 points up: a marker on the left or right edge slides up or down, else sideways
  const side = Math.abs(Math.sin(rot)) >= Math.abs(Math.cos(rot));
  for (const b of boxes) {
    if (x + CLEAR <= b.l || x - CLEAR >= b.r || y + CLEAR <= b.t || y - CLEAR >= b.b) continue;
    if (side) y = b.t + b.b < vh ? b.b + CLEAR : b.t - CLEAR;
    else x = b.l + b.r < vw ? b.r + CLEAR : b.l - CLEAR;
  }
  return [x, y];
}

export class AlertLayer {
  private readonly el: HTMLDivElement;
  private readonly marks = new Map<number, { el: HTMLDivElement; send: HTMLElement; n: HTMLElement }>();
  /** HUD cards that float over the map (the counter wheel, a warlord's card): edge markers slide past them */
  private avoid: Box[] = [];

  constructor(root: HTMLElement, private readonly act: AlertActions) {
    this.el = document.createElement('div');
    this.el.className = 'alerts';
    root.prepend(this.el);
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.el.addEventListener('click', (e) => {
      const t = e.target as Element;
      const m = t.closest<HTMLElement>('.alert');
      if (!m) return;
      e.stopPropagation();
      const id = Number(m.dataset.id), send = !!t.closest('.alert-send');
      if (m.classList.contains('weak')) send ? this.act.strike() : this.act.lookWeak();
      else if (send) this.act.defend(id);
      else this.act.jump(id);
    });
  }

  /** The HUD's cards over the map, measured with the rest of its layout. */
  setAvoid(boxes: Box[]): void {
    this.avoid = boxes;
  }

  place(spots: readonly AlertSpot[]): void {
    const live = new Set<number>();
    for (const s of spots) {
      const [x, y] = s.edge ? slideOff(s.x, s.y, s.rot, this.avoid, this.el.clientWidth || innerWidth, this.el.clientHeight || innerHeight) : [s.x, s.y];
      live.add(s.id);
      let m = this.marks.get(s.id);
      if (!m) {
        const el = document.createElement('div');
        el.className = s.weak ? 'alert weak' : 'alert';
        el.dataset.id = String(s.id);
        const [mark, send, label] = s.weak ? [GOING, ATTACK, 'Strike'] : [ATTACK, DEFEND, 'Defend'];
        el.innerHTML = `<button class="alert-mark" type="button" aria-label="Look"><i class="alert-arrow"></i>${pingIcon(mark)}</button><button class="alert-send" type="button" aria-label="${label}">${pingIcon(send)}<b></b></button>`;
        this.el.appendChild(el);
        m = { el, send: el.querySelector('.alert-send')!, n: el.querySelector('.alert-send b')! };
        this.marks.set(s.id, m);
      }
      const { el } = m;
      el.classList.toggle('edge', s.edge);
      el.classList.toggle('lost', s.lost);
      el.classList.toggle('fresh', s.age < 1.2);
      const can = !s.lost && s.send > 0;
      el.classList.toggle('can', can);
      const txt = can ? String(s.send) : '';
      if (m.n.textContent !== txt) m.n.textContent = txt;
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      el.style.setProperty('--rot', `${s.rot.toFixed(3)}rad`);
      // at the edge the shield sits on the marker's inner side, toward the middle of the screen
      if (s.edge) {
        el.style.setProperty('--ox', `${(-Math.sin(s.rot) * SEND_OFF).toFixed(1)}px`);
        el.style.setProperty('--oy', `${(Math.cos(s.rot) * SEND_OFF).toFixed(1)}px`);
      }
      el.style.opacity = s.life.toFixed(2);
    }
    for (const [id, m] of this.marks) {
      if (live.has(id)) continue;
      m.el.remove();
      this.marks.delete(id);
    }
  }

  /** A defend or strike that found no dots: its button shakes. */
  refuse(id: number): void {
    const m = this.marks.get(id);
    if (!m) return;
    m.send.classList.remove('no');
    void m.send.offsetWidth;
    m.send.classList.add('no');
  }

  clear(): void {
    this.place([]);
  }
}
