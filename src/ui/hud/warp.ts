// The Warp button and its aim line (#407). The button shows only where Warp
// is on (Large and Giant maps); while your gate is up it reads as aiming, and
// while it cools down it counts the seconds in place of its cost.
import type { GameView } from '../../game/view';
import { warpState } from '../../game/view/warp';
import { setStyle, setText } from '../common/patch';

/** Update the Warp button `b`: `cost` is its cost label, `price` the text for it (energy, or dots under Blood price), `afford` whether p can pay. */
export function syncWarp(b: HTMLButtonElement, cost: HTMLElement, g: GameView, afford: boolean, price: string): void {
  const st = warpState(g.world, g.human);
  setStyle(b, 'display', st.show && !g.spectating ? '' : 'none');
  if (!st.show) return;
  const ready = st.ready && afford;
  if (b.disabled !== !ready && !g.warp.active) b.disabled = !ready;
  b.classList.toggle('ready', ready);
  b.classList.toggle('aiming', g.warp.active || st.open);
  setText(cost, st.secs > 0 ? `${st.secs}s` : price);
}

/** The aim line while placing a gate: which end comes next. */
export function warpHint(g: GameView, mobile: boolean): string {
  const end = g.warp.entry ? 'exit' : 'entry';
  return `Warp: ${mobile ? 'tap' : 'click'} near a team nest for the ${end}`;
}
