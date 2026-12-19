/**
 * The ruleset choice (#520): Rush or Tactical, as a two-button segment. Each
 * button shows its game in a small picture (show, don't tell, #295): Rush a
 * loose blob charging in, Tactical rows of types marching in formation. The
 * title gives the one-line difference on desktop.
 */
import { RULESET_NAMES, type RulesetName } from '../../sim/rules';
import { el } from './dom';

export const RULESET_LABEL: Record<RulesetName, string> = { rush: 'Rush', tactical: 'Tactical' };
export const RULESET_TITLE: Record<RulesetName, string> = {
  rush: 'Fast: blobs charge in, Raiders peel off to raid',
  tactical: 'Slower: formations, Spear siege, counters and a start pick',
};

/** A blob with speed lines; a Shield row ahead, Swarmers, a Spear row behind. 30 × 16, in the button's colour. */
const GLYPH: Record<RulesetName, string> = {
  rush:
    '<path d="M2 5h7M1 8h8M2 11h7" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" opacity=".5"/>' +
    [[15, 6], [19, 4], [18, 9], [22, 7], [23, 11], [26, 8], [14, 11], [20, 12]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.7"/>`).join(''),
  tactical:
    [3, 8, 13].map((y) => `<path d="M5 ${y - 2}l2 4h-4z"/><circle cx="14" cy="${y}" r="1.7"/><rect x="21" y="${y - 2}" width="4" height="4" rx=".6"/>`).join(''),
};

export const rulesGlyph = (r: RulesetName): string =>
  `<svg class="rules-glyph" viewBox="0 0 30 16" width="30" height="16" fill="currentColor" aria-hidden="true">${GLYPH[r]}</svg>`;

/**
 * The segment, `now` marked. `pick` runs on a click (after the mark moves).
 * `set` marks another, as when a room's state comes in.
 */
export function rulesSeg(now: RulesetName, pick: (r: RulesetName) => void): { el: HTMLDivElement; set: (r: RulesetName) => void } {
  const seg = el(`<div class="seg rules-seg" data-a="rules">${RULESET_NAMES.map((r) => `<button data-v="${r}" title="${RULESET_TITLE[r]}">${rulesGlyph(r)}<span>${RULESET_LABEL[r]}</span></button>`).join('')}</div>`) as HTMLDivElement;
  const buttons = [...seg.querySelectorAll<HTMLButtonElement>('button')];
  const set = (r: RulesetName) => buttons.forEach((b) => b.classList.toggle('on', b.dataset.v === r));
  buttons.forEach((b) =>
    b.addEventListener('click', () => {
      const r = b.dataset.v as RulesetName;
      set(r);
      pick(r);
    }),
  );
  set(now);
  return { el: seg, set };
}
