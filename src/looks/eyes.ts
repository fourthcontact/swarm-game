/** Checks for color-blind eyes (#456): the canvas as they would see it, and default colors that keep further apart. */
import { FACTION_HEX, FACTION_NAMES, FACTION_RGB } from '../content/factions';
import { MATCH_HEX, MATCH_NAMES, MATCH_RGB } from '../render/palette';

/** full-strength simulations (Machado and others, 2009), on linear light */
export const SIGHTS: { id: string; name: string; m?: number[] }[] = [
  { id: '', name: 'Typical' },
  { id: 'deutan', name: 'Deutan', m: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881] },
  { id: 'protan', name: 'Protan', m: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998] },
  { id: 'tritan', name: 'Tritan', m: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039] },
];

export function seeAs(canvas: HTMLElement, id: string): void {
  document.getElementById('looks-eye')?.remove();
  const m = SIGHTS.find((s) => s.id === id)?.m;
  canvas.style.filter = m ? 'url(#looks-eye-f)' : '';
  if (!m) return;
  const row = (k: number) => `${m.slice(k * 3, k * 3 + 3).join(' ')} 0 0`;
  document.body.insertAdjacentHTML('beforeend', `<svg id="looks-eye" width="0" height="0" style="position:absolute"><filter id="looks-eye-f" color-interpolation-filters="linearRGB"><feColorMatrix values="${row(0)} ${row(1)} ${row(2)} 0 0 0 1 0"/></filter></svg>`);
}

/** Blue, Yellow, Ice and Crimson for the first four seats; the rest move along, so no two seats share. */
export const DEAL = [6, 7, 10, 11, 4, 5, 0, 1, 8, 9, 2, 3];
export const SAFER = { on: false };

export function setSafer(on: boolean): void {
  SAFER.on = on;
  DEAL.forEach((to, f) => {
    const q = on ? to : f;
    MATCH_HEX[f] = FACTION_HEX[q];
    MATCH_NAMES[f] = FACTION_NAMES[q];
    FACTION_RGB[q].forEach((v, k) => (MATCH_RGB[f][k] = v));
  });
}
