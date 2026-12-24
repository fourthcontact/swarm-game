// Attune (#461): four buttons retype the selected nests of yours. The lit one
// is what they all make now; each shows the kind it would make. Show, don't
// tell: icons and a price, no hint text.
// From a box select (#534): the strip shows whenever the selection holds one
// of your nests it can retype, dots or not, since a box drag over your dots
// catches the nest under them. With several, a button retypes every one that
// isn't that type yet, and its price is for all of them. Capitals, Bastions
// and other players' nests in the box are left out (attuneTargets).
import type { GameView } from '../../game/view';
import { attuneChanges, attuneTargets } from '../../game/attuneTargets';
import { ATTUNE, ATTUNE_TYPES, NEST_KIND, NEST_NAMES, UNIT_STATS } from '../../sim/constants';
import { attuneBlock } from '../../sim/doctrine';
import type { Nest } from '../../sim/world';
import { setDisabled, setStyle, setText } from '../common/patch';
import { KIND_ICON } from './cards';
import './attune.css';

/** The nests the strip is for, or none: yours in the selection that can be retyped at all. */
export function attuneTarget(g: GameView): Nest[] {
  return g.spectating ? [] : attuneTargets(g.world, g.human, g.selection.nests);
}

export class AttuneStrip {
  readonly el: HTMLElement;
  private readonly btns: HTMLButtonElement[];
  private readonly cost: HTMLElement;
  private targets: Nest[] = [];

  constructor(parent: HTMLElement, game: () => GameView | null) {
    this.el = document.createElement('div');
    this.el.className = 'attune';
    this.btns = ATTUNE_TYPES.map((type) => {
      const b = document.createElement('button');
      b.className = 'atype';
      b.title = `Attune to ${NEST_NAMES[type]}: makes ${UNIT_STATS[NEST_KIND[type]].name}s`;
      b.innerHTML = KIND_ICON[NEST_KIND[type]];
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const g = game();
        if (g) for (const n of attuneChanges(g.world, g.human, this.targets, type)) g.attune(n.id, type);
        b.blur();
      });
      this.el.append(b);
      return b;
    });
    this.cost = document.createElement('small');
    this.el.append(this.cost);
    parent.append(this.el);
    setStyle(this.el, 'display', 'none');
  }

  update(g: GameView): void {
    const ts = (this.targets = attuneTarget(g));
    setStyle(this.el, 'display', ts.length ? '' : 'none');
    if (!ts.length) return;
    const f = g.world.factions[g.human];
    let most = 0;
    this.btns.forEach((b, k) => {
      const type = ATTUNE_TYPES[k];
      const change = attuneChanges(g.world, g.human, ts, type).length;
      most = Math.max(most, change);
      b.classList.toggle('on', ts.every((n) => n.type === type));
      // Locked types (campaign) don't show; the rest grey out when nothing would change or energy is short.
      setStyle(b, 'display', attuneBlock(g.world, g.human, ts[0], type) === 'locked' ? 'none' : '');
      setDisabled(b, change === 0 || !(f.mods.bloodPrice || f.energy >= ATTUNE.cost * change));
    });
    setText(this.cost, String(ATTUNE.cost * Math.max(1, most)));
  }
}
