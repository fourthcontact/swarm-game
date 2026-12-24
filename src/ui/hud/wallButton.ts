// Drawn walls (#534): the Wall button, shown while 2+ Shields are selected in
// a match with walls on. It arms drawing (as K does): then a drag draws the
// wall, a tap on your nest rings it. While a stroke is drawn, its price shows
// in the button. Loaded only in matches with walls (hud/index.ts).
import type { GameView } from '../../game/view';
import { WALLS } from '../../sim/constants';
import { planWall } from '../../sim/walls';
import { canDraw, freeShields } from '../../game/view/wallArt';
import { setDisabled, setStyle, setText } from '../common/patch';
import './wallButton.css';

/** Posts joined by a bar: the wall, as an icon. */
const ICON = '<svg viewBox="0 0 24 12" aria-hidden="true"><path d="M2 8 L12 4 L22 8"/><rect x="0" y="6" width="4" height="4"/><rect x="10" y="2" width="4" height="4"/><rect x="20" y="6" width="4" height="4"/></svg>';

export class WallButton {
  readonly el: HTMLButtonElement;
  private readonly cost: HTMLElement;

  constructor(parent: HTMLElement, game: () => GameView | null) {
    const b = (this.el = document.createElement('button'));
    b.className = 'power wallbtn';
    b.title = 'Wall (K): then drag a line for your selected Shields to hold, or click one of your nests to ring it.';
    b.innerHTML = `${ICON}<kbd>K</kbd><small></small>`;
    this.cost = b.querySelector('small')!;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      game()?.walls.toggle();
      b.blur();
    });
    parent.append(b);
    setStyle(b, 'display', 'none');
  }

  update(g: GameView): void {
    const d = g.walls;
    const shields = d.on && !g.spectating ? freeShields(d).length : 0;
    const show = d.armed || !!d.stroke || shields >= WALLS.min;
    setStyle(this.el, 'display', show ? '' : 'none');
    if (!show) return;
    setDisabled(this.el, !d.armed && !canDraw(d));
    this.el.classList.toggle('aiming', d.armed || !!d.stroke);
    const plan = d.stroke && d.stroke.length >= 4 ? planWall(g.world, g.human, d.stroke, shields) : null;
    setText(this.cost, plan ? String(Math.round(plan.cost)) : String(shields));
  }
}
