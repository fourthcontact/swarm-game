import { gameSpeed, setGameSpeed, SPEEDS } from '../../game/speed';
import { el } from '../common/dom';

/**
 * The game speed buttons (#458), one control for skirmish setup and the
 * single-player pause menu (so a campaign battle and a tutorial mission get it
 * too). A pick is saved; `onPick` applies it to a match under way.
 */
export function speedSeg(onPick?: (v: number) => void): HTMLDivElement {
  const s = el(`<div class="seg" data-a="speed">${SPEEDS.map((v) => `<button data-v="${v}">${v}×</button>`).join('')}</div>`);
  const btns = [...s.querySelectorAll('button')];
  const mark = () => btns.forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === gameSpeed()));
  s.addEventListener('click', (e) => {
    const v = Number((e.target as HTMLElement).closest('button')?.dataset.v);
    if (!v) return;
    setGameSpeed(v);
    mark();
    onPick?.(v);
  });
  mark();
  return s;
}
