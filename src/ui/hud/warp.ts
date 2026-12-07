// The Warp button and its aim line (#407). The button shows only where Warp
// is on (Large and Giant maps); while your gate is up it reads as aiming, and
// while it cools down it counts the seconds in place of its cost.
import type { GameView } from '../../game/view';
import { warpState } from '../../game/view/warp';
import { WARP } from '../../sim/constants';
import { setStyle, setText } from '../common/patch';

/** Update the Warp button `b` (its cost label `cost`) for `energy` on hand. */
export function syncWarp(b: HTMLButtonElement, cost: HTMLElement, g: GameView, energy: number): void {
  const st = warpState(g.world, g.human);
  setStyle(b, 'display', st.show && !g.spectating ? '' : 'none');
  if (!st.show) return;
  const blood = !!g.world.factions[g.human]?.mods.bloodPrice;
  const ready = st.ready && (blood || energy >= WARP.cost);
  if (b.disabled !== !ready && !g.warp.active) b.disabled = !ready;
  b.classList.toggle('ready', ready);
  b.classList.toggle('aiming', g.warp.active || st.open);
  setText(cost, st.secs > 0 ? `${st.secs}s` : `${WARP.cost}`);
}

/** The aim line while placing a gate: which end comes next. */
export function warpHint(g: GameView, mobile: boolean): string {
  const end = g.warp.entry ? 'exit' : 'entry';
  return `Warp: ${mobile ? 'tap' : 'click'} near a team nest for the ${end}`;
}
