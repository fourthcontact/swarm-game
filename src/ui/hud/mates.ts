/**
 * Teammates' name tags at the start of a match (#410): like your YOU tag
 * (#235), one on each teammate's home, in their colour but quieter than
 * yours, so a team sees who starts where.
 */
import { FACTION_HEX } from '../../content/factions';
import type { TagSpot } from '../../game/view/mates';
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
        t.style.setProperty('--c', FACTION_HEX[s.f]);
        this.parent.appendChild(t);
        this.tags.set(s.f, t);
      }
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
