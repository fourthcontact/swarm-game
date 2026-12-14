/**
 * Flag icons over the map (#402): one badge per flag your team holds, by the
 * flag or, off screen, in an arrow at the edge. The ring is the color of who
 * flagged it. Placed every frame, after the camera moves.
 *
 * An ally's flag you can answer (#439) shows a faint tick in its corner, or
 * a dashed rim when others answered it already. The input controller takes
 * the tap, click or V on it (`PingMarks.answerableAt`): badges take no
 * pointer events, so a right-click or a wheel over one still reaches the map.
 */
import type { PingSpot } from '../../game/view/pings';
import { pingIcon } from '../common/pingicons';
import { isEmote } from '../../sim/pings';
import { hex } from '../../game/view/feedback';

/** An ally's answer on the badge (#403): a tick (help is coming) or a cross (it isn't). */
const ACK = '<i class="ping-ack"><svg viewBox="-6 -6 12 12" aria-hidden="true"><path class="yes" d="M-3.4,0.2 L-1,2.8 L3.6,-2.6"/><path class="no" d="M-2.8,-2.8 L2.8,2.8 M2.8,-2.8 L-2.8,2.8"/></svg></i>';

export class PingLayer {
  private readonly el: HTMLDivElement;
  private readonly badges = new Map<number, HTMLDivElement>();

  constructor(root: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'pings';
    // under the HUD's panels and cards
    root.prepend(this.el);
  }

  place(spots: readonly PingSpot[]): void {
    const live = new Set<number>();
    for (const s of spots) {
      live.add(s.id);
      let b = this.badges.get(s.id);
      if (!b) {
        b = document.createElement('div');
        // an emote (#406): no stem, it floats up as it fades
        b.className = isEmote(s.k) ? 'ping-badge emote' : 'ping-badge';
        b.innerHTML = `<i class="ping-arrow"></i>${pingIcon(s.k)}${ACK}`;
        this.el.appendChild(b);
        this.badges.set(s.id, b);
      }
      // each time: side colours can switch while a ping is up (#410)
      const c = hex(s.p);
      if (b.style.getPropertyValue('--c') !== c) b.style.setProperty('--c', c);
      b.classList.toggle('edge', s.edge);
      b.classList.toggle('yes', s.ack > 0);
      b.classList.toggle('no', s.ack < 0);
      b.classList.toggle('mine', s.mine);
      b.classList.toggle('can', s.can);
      b.classList.toggle('over', s.over);
      // an emote rises a little over its life (#406)
      const rise = isEmote(s.k) && !s.edge ? Math.min(1, s.age) * 18 : 0;
      b.style.transform = `translate(${s.x.toFixed(1)}px, ${(s.y - rise).toFixed(1)}px) translate(-50%, ${s.edge ? '-50%' : '-130%'})`;
      b.style.setProperty('--rot', `${s.rot.toFixed(3)}rad`);
      b.style.opacity = s.life.toFixed(2);
    }
    for (const [id, b] of this.badges) {
      if (live.has(id)) continue;
      b.remove();
      this.badges.delete(id);
    }
  }

  clear(): void {
    this.place([]);
  }
}
