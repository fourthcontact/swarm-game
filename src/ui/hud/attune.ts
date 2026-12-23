// Attune (#461): with one of your nests selected (and no dots), four buttons
// retype it. The lit one is what it makes now; each shows the kind it would
// make. Show, don't tell: icons and a price, no hint text.
import type { GameView } from '../../game/view';
import { ATTUNE, ATTUNE_TYPES, NEST_KIND, NEST_NAMES, NestType, UNIT_STATS } from '../../sim/constants';
import { attuneBlock } from '../../sim/doctrine';
import type { Nest } from '../../sim/world';
import { setDisabled, setStyle, setText } from '../common/patch';
import { KIND_ICON } from './cards';
import './attune.css';

/** The nest the strip is for: exactly one of yours selected, no dots, attunable at all. */
export function attuneTarget(g: GameView): Nest | null {
  if (!(ATTUNE.on || g.world.rules.retype) || g.spectating || g.selection.units.size > 0 || g.selection.nests.size !== 1) return null;
  const [id] = g.selection.nests;
  const n = g.world.nests[id];
  if (!n || n.owner !== g.human || n.capital || n.type === NestType.Bastion) return null;
  return n;
}

export class AttuneStrip {
  readonly el: HTMLElement;
  private readonly btns: HTMLButtonElement[];
  private readonly cost: HTMLElement;
  private nest = -1;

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
        if (this.nest >= 0) game()?.attune(this.nest, type);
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
    const n = attuneTarget(g);
    setStyle(this.el, 'display', n ? '' : 'none');
    this.nest = n ? n.id : -1;
    if (!n) return;
    const f = g.world.factions[g.human];
    const afford = f.mods.bloodPrice || f.energy >= ATTUNE.cost;
    this.btns.forEach((b, k) => {
      const type = ATTUNE_TYPES[k];
      b.classList.toggle('on', n.type === type);
      // Locked types (campaign) don't show; the rest grey out while the nest recovers or energy is short.
      const why = attuneBlock(g.world, g.human, n, type);
      setStyle(b, 'display', why === 'locked' ? 'none' : '');
      setDisabled(b, n.type === type || why !== null || !afford);
    });
    setText(this.cost, String(ATTUNE.cost));
  }
}
