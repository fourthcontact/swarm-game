/** A check for color-blind eyes (#456): the canvas as they would see it. */
import { SEEN } from '../render/sight';

export const SIGHTS: { id: string; name: string; m?: readonly number[] }[] = [
  { id: '', name: 'Typical' },
  { id: 'deutan', name: 'Deutan', m: SEEN.deutan },
  { id: 'protan', name: 'Protan', m: SEEN.protan },
  { id: 'tritan', name: 'Tritan', m: SEEN.tritan },
];

export function seeAs(canvas: HTMLElement, id: string): void {
  document.getElementById('looks-eye')?.remove();
  const m = SIGHTS.find((s) => s.id === id)?.m;
  canvas.style.filter = m ? 'url(#looks-eye-f)' : '';
  if (!m) return;
  const row = (k: number) => `${m.slice(k * 3, k * 3 + 3).join(' ')} 0 0`;
  document.body.insertAdjacentHTML('beforeend', `<svg id="looks-eye" width="0" height="0" style="position:absolute"><filter id="looks-eye-f" color-interpolation-filters="linearRGB"><feColorMatrix values="${row(0)} ${row(1)} ${row(2)} 0 0 0 1 0"/></filter></svg>`);
}
