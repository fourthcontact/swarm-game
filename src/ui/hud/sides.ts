/**
 * The side colours switch (#410 trial), for the team list and Settings. Its
 * swatches show what it does: yellow you, blue allies, magenta enemies.
 */
import { SIDE_HEX } from '../../render/palette';

/** The three swatches, in order: you, allies, enemies. */
export const sideSwatches = (): string =>
  `<span class="side-sw">${(['you', 'ally', 'enemy'] as const).map((k) => `<i style="--c:${SIDE_HEX[k]}"></i>`).join('')}</span>`;

/** A switch button; no `data-a`, so the HUD's action wiring leaves it to the team list. */
export function sidesSwitch(on: boolean): string {
  return `<button class="small sides-switch${on ? ' on' : ''}" aria-pressed="${on}">${sideSwatches()}Side colours<kbd>Y</kbd></button>`;
}
