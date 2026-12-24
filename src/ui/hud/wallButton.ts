// Drawn walls (#534): the Wall button, shown while 2+ Shields are selected in
// a match with walls on. It arms drawing (as K does): then a drag draws the
// wall, a tap on your nest rings it. While a stroke is drawn, its price shows
// in the button. Beside it, the Guard button (J), shown once you have a wall
// and units selected that aren't holding one: it posts them behind your
// nearest wall. Loaded only in matches with walls (hud/index.ts).
import type { GameView } from '../../game/view';
import { WALLS } from '../../sim/constants';
import { planWall } from '../../sim/walls';
import { guardUnits } from '../../game/view/wallArt';
import { setDisabled, setStyle, setText } from '../common/patch';
import './wallButton.css';

/** Posts joined by a bar: the wall, as an icon. */
const ICON = '<svg viewBox="0 0 24 12" aria-hidden="true"><path d="M2 8 L12 4 L22 8"/><rect x="0" y="6" width="4" height="4"/><rect x="10" y="2" width="4" height="4"/><rect x="20" y="6" width="4" height="4"/></svg>';

/** Dots in a row behind a bar: guards, as an icon. */
const GUARD = '<svg viewBox="0 0 24 12" aria-hidden="true"><path d="M1 3 L23 3"/><circle cx="5" cy="9" r="1.8"/><circle cx="12" cy="9" r="1.8"/><circle cx="19" cy="9" r="1.8"/></svg>';

export class WallButton {
  readonly el: HTMLButtonElement;
  private readonly cost: HTMLElement;
  private readonly guardEl: HTMLButtonElement;
  private readonly count: HTMLElement;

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
    const q = (this.guardEl = document.createElement('button'));
    q.className = 'power wallbtn';
    q.title = 'Guard (J): the selected units take posts behind your nearest wall and hold there.';
    q.innerHTML = `${GUARD}<kbd>J</kbd><small></small>`;
    this.count = q.querySelector('small')!;
    q.addEventListener('click', (e) => {
      e.stopPropagation();
      game()?.walls.guard();
      q.blur();
    });
    parent.append(b, q);
    setStyle(b, 'display', 'none');
    setStyle(q, 'display', 'none');
  }

  update(g: GameView): void {
    const d = g.walls;
    const shields = d.on && !g.spectating ? d.shields().length : 0;
    const guards = d.on && !g.spectating ? guardUnits(d).length : 0;
    setStyle(this.guardEl, 'display', guards ? '' : 'none');
    if (guards) setText(this.count, String(guards));
    const show = d.armed || !!d.stroke || shields >= WALLS.min;
    setStyle(this.el, 'display', show ? '' : 'none');
    if (!show) return;
    setDisabled(this.el, !d.armed && !d.canDraw());
    this.el.classList.toggle('aiming', d.armed || !!d.stroke);
    const plan = d.stroke && d.stroke.length >= 4 ? planWall(g.world, g.human, d.stroke, shields) : null;
    setText(this.cost, plan ? String(Math.round(plan.cost)) : String(shields));
  }
}
