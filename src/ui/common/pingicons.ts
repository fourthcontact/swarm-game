/**
 * Ping and flag icons (#402): one glyph and one colour per kind, the same on
 * the wheel and on the map, so the wheel teaches what the map shows. Indexed
 * like PING_KINDS: ping, help, attack, defend, going, danger; then the emotes
 * (#406, EMOTE_KINDS): cheer, jeer, laugh, wow. Faces and a star, no words.
 */
import type { RGB } from '../../content/factions';

/** Each kind's colour, as CSS. */
export const PING_CSS: readonly string[] = ['#e8ecff', '#ffd23f', '#ff4d5e', '#4da3ff', '#5ee07a', '#ff8a1f', '#ffe066', '#b98cff', '#ffb347', '#5fe3ff'];

/** Each kind's colour, as RGB for the renderer. */
export const PING_RGB: readonly RGB[] = PING_CSS.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB);

/** The kinds the wheel offers, clockwise from the top: Attack, Going, Danger, Defend, Help. */
export const WHEEL: readonly number[] = [2, 4, 5, 3, 1];

/** An emote's face, and the stroke its features are drawn with. */
const FACE = '<circle cx="0" cy="0" r="8.8" fill="currentColor"/>';
const INK = 'fill="none" stroke="#0b0d16" stroke-width="1.6" stroke-linecap="round"';

const PATHS: readonly string[] = [
  // ping: a dot in a ring
  '<circle cx="0" cy="0" r="3.2" fill="currentColor"/><circle cx="0" cy="0" r="7" fill="none" stroke="currentColor" stroke-width="2"/>',
  // help: a plus
  '<path d="M-2.2,-8 h4.4 v5.8 h5.8 v4.4 h-5.8 v5.8 h-4.4 v-5.8 h-5.8 v-4.4 h5.8 z" fill="currentColor"/>',
  // attack: crossed blades
  '<path d="M-7,-7 L7,7 M7,-7 L-7,7" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M-8,4 l4,4 M8,4 l-4,4" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
  // defend: a shield
  '<path d="M0,-8.5 L7,-5.5 V0.5 C7,5 3.5,7.5 0,8.5 C-3.5,7.5 -7,5 -7,0.5 V-5.5 Z" fill="currentColor"/>',
  // going: an arrow
  '<path d="M-7,1.8 H2 V6.5 L8.5,0 L2,-6.5 V-1.8 H-7 Z" fill="currentColor"/>',
  // danger: a warning sign
  '<path d="M0,-8.5 L8.5,7.5 H-8.5 Z" fill="currentColor"/><path d="M0,-3 V2.5" stroke="#0b0d16" stroke-width="2.2" stroke-linecap="round"/><circle cx="0" cy="5" r="1.2" fill="#0b0d16"/>',
  // cheer: a star
  '<path d="M0,-8.6 L2.3,-2.6 L8.7,-2.2 L3.7,1.8 L5.4,8 L0,4.5 L-5.4,8 L-3.7,1.8 L-8.7,-2.2 L-2.3,-2.6 Z" fill="currentColor"/>',
  // jeer: a face blowing a raspberry
  `${FACE}<path d="M-5,-3.2 l2.4,1.4 l-2.4,1.4 M5,-3.2 l-2.4,1.4 l2.4,1.4" ${INK}/><path d="M-3.5,3 H3.5" ${INK}/><path d="M-1.8,3 v2.6 a1.8,1.8 0 0 0 3.6,0 v-2.6 z" fill="#ff4d7a"/>`,
  // laugh: eyes shut, mouth wide open
  `${FACE}<path d="M-5,-2 q1.6,-2.4 3.2,0 M1.8,-2 q1.6,-2.4 3.2,0" ${INK}/><path d="M-4.6,1.6 H4.6 A4.6,4.6 0 0 1 -4.6,1.6 Z" fill="#0b0d16"/>`,
  // wow: round eyes, round mouth
  `${FACE}<circle cx="-3" cy="-2.6" r="1.4" fill="#0b0d16"/><circle cx="3" cy="-2.6" r="1.4" fill="#0b0d16"/><ellipse cx="0" cy="3.6" rx="2" ry="2.6" fill="#0b0d16"/>`,
];

/** A kind's icon as inline SVG, in its colour. */
export function pingIcon(kind: number): string {
  return `<svg class="ping-ico" viewBox="-10 -10 20 20" style="color:${PING_CSS[kind] ?? PING_CSS[0]}" aria-hidden="true">${PATHS[kind] ?? PATHS[0]}</svg>`;
}
