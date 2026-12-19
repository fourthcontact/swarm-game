/**
 * Alert markers (#523): one per alert. Off screen, at the edge with an arrow
 * toward the nest: tap or click it to look there. Beside it, or above the
 * nest while it's on screen, a shield with the number of dots quick defend
 * would send: tap it to send them. A lost nest gets a dim marker and no
 * shield. No words: the icons are the flags' (Attack, Defend).
 */
import './alerts.css';
import type { AlertSpot } from '../../game/view/alertMarks';
import { pingIcon } from '../common/pingicons';
import { PING_KINDS } from '../../sim/pings';

/** How far the shield sits from an edge marker's middle (CSS px). */
const SEND_OFF = 46;
const ATTACK = PING_KINDS.indexOf('attack'), DEFEND = PING_KINDS.indexOf('defend');

export interface AlertActions {
  /** look at alert `id` */
  jump(id: number): void;
  /** send quick defend to alert `id` */
  defend(id: number): void;
}

export class AlertLayer {
  private readonly el: HTMLDivElement;
  private readonly marks = new Map<number, { el: HTMLDivElement; send: HTMLElement; n: HTMLElement }>();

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
      const id = Number(m.dataset.id);
      if (t.closest('.alert-send')) this.act.defend(id);
      else this.act.jump(id);
    });
  }

  place(spots: readonly AlertSpot[]): void {
    const live = new Set<number>();
    for (const s of spots) {
      live.add(s.id);
      let m = this.marks.get(s.id);
      if (!m) {
        const el = document.createElement('div');
        el.className = 'alert';
        el.dataset.id = String(s.id);
        el.innerHTML = `<button class="alert-mark" type="button" aria-label="Look"><i class="alert-arrow"></i>${pingIcon(ATTACK)}</button><button class="alert-send" type="button" aria-label="Defend">${pingIcon(DEFEND)}<b></b></button>`;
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
      el.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px)`;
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

  /** A defend that found no dots: the shield shakes. */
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
