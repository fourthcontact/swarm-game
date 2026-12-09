/**
 * Teammates' name tags at the start of a match (#410): like your YOU tag
 * (#235), one on each teammate's home, in their colour but quieter than
 * yours, so a team sees who starts where.
 */
import { MATCH_HEX } from '../../render/palette';
import type { TagSpot } from '../../game/view/mates';
import type { OwnerSpot } from '../../game/view/ownerHover';
import { setStyle, setText } from '../common/patch';

export class MateTags {
  /** a tag per teammate's faction, made on first use */
  private readonly tags = new Map<number, HTMLDivElement>();

  constructor(private readonly parent: HTMLElement) {}

  /** Each frame, after the camera moves: tags for `spots`, hidden for anyone not in it. */
  place(spots: readonly (TagSpot & { f: number; level: number })[], names: (f: number) => string): void {
    for (const t of this.tags.values()) t.classList.remove('on');
    for (const s of spots) {
      let t = this.tags.get(s.f);
      if (!t) {
        t = document.createElement('div');
        t.className = 'you-tag mate';
        this.parent.appendChild(t);
        this.tags.set(s.f, t);
      }
      // each time: side colours can switch while the tags show (#410)
      if (t.style.getPropertyValue('--c') !== MATCH_HEX[s.f]) t.style.setProperty('--c', MATCH_HEX[s.f]);
      setText(t, names(s.f));
      t.classList.add('on');
      t.classList.toggle('below', s.place === 'below');
      t.classList.toggle('edge', s.place === 'edge');
      const shift = s.place === 'above' ? '-50%, -100%' : s.place === 'below' ? '-50%, 0' : '-50%, -50%';
      setStyle(t, 'transform', `translate(${s.tx}px, ${s.ty}px) translate(${shift})`);
      setStyle(t, 'opacity', String(s.level * 0.85));
    }
  }
}

/**
 * Names on hover (#410): the owner's name over the nest or dots under the
 * cursor, styled like a teammate's tag. Placed by the game view's OwnerHover.
 */
export class OwnerTag {
  private readonly el: HTMLDivElement;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'you-tag mate owner';
    parent.appendChild(this.el);
  }

  place(spot: OwnerSpot | null, names: (f: number) => string): void {
    const t = this.el;
    t.classList.toggle('on', !!spot);
    if (!spot) return;
    if (t.style.getPropertyValue('--c') !== MATCH_HEX[spot.f]) t.style.setProperty('--c', MATCH_HEX[spot.f]);
    setText(t, names(spot.f));
    setStyle(t, 'transform', `translate(${spot.tx}px, ${spot.ty}px) translate(-50%, -100%)`);
    setStyle(t, 'opacity', String(spot.alpha * 0.9));
  }
}
