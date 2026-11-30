/**
 * Small text helpers for the campaign screens (#333): unit glyphs, brood chips and strains,
 * warlord fates. The defeat, debrief and pick screens use these without pulling in the hub and map.
 * Map, cave and terrain names live in `ui/common/labels.ts` (#323).
 */

import type { Brood } from '../../campaign/broods';
import { KIND_NAME, veteran } from '../../campaign/broods';
import { REWARD } from '../../campaign/rewards';
import type { RunState, TurnResult } from '../../campaign/run';
import { TRAITS } from '../../campaign/warlords';
import { FACTION_HEX } from '../../content/factions';
import { Kind } from '../../sim/constants';
import { esc } from '../common/dom';

/** A shape per unit kind, matching the in-battle silhouettes as closely as text allows. */
export const KIND_GLYPH: Record<number, string> = { [Kind.Dot]: '●', [Kind.Tank]: '■', [Kind.Lancer]: '▲', [Kind.Swift]: '◆' };

function broodChip(b: Brood): string {
  const tags = `${veteran(b) ? '★' : ''}${b.strains.length ? '✦'.repeat(b.strains.length) : ''}${b.wounded ? ' ✚' : ''}`;
  return `<span class="brood-chip${b.wounded ? ' hurt' : ''}" title="${esc(b.name)}: ${KIND_NAME[b.kind]} ${b.size}/${b.cap}${strainText(b, ', ')}${b.wounded ? ', wounded' : ''}">${KIND_GLYPH[b.kind]} ${b.size}${tags}</span>`;
}

/** A brood's strains as text ("" if none), after `sep`. */
export function strainText(b: Brood, sep: string): string {
  return b.strains.length ? sep + b.strains.map((s) => REWARD[s]?.name ?? s).join(' + ') : '';
}

export function broods(run: RunState): string {
  return `<span class="broods">${run.broods.map(broodChip).join('')}</span>`;
}

/** What happened to warlords this turn: a domain you broke, a stronghold the Bloom ate. */
export function lordText(run: RunState, res: TurnResult): string {
  const items = res.warlords.map((w) => `<li>${lordItem(run, w)}</li>`);
  return items.length ? `<ul class="brood-events warlord-events">${items.join('')}</ul>` : '';
}

/** One warlord's fate, in words. */
export function lordItem(run: RunState, { id, what }: TurnResult['warlords'][number]): string {
  const w = run.warlords![id];
  const name = `<b style="color:${FACTION_HEX[w.faction]}">♛ ${esc(w.name)}</b>`;
  return what === 'broken'
    ? `${name}'s domain is broken. Trophy: <b>${esc(TRAITS[w.trait].trophy.name)}</b>. ${esc(TRAITS[w.trait].trophy.text)}.`
    : `The Bloom ate ${name}'s stronghold: the warlord is gone.`;
}
