/**
 * What the room will play, in a few words (#392): the header's chip for
 * everyone, and the settings a guest sees in place of the host's controls.
 */

import { MATCH_MODE_LABEL, WAVE_NAMES } from '../../game/matchSetup';
import { echoesOn, echoesPossible, roomRules, teamsOf, type LobbyState } from '../../net/lobby';
import { RULESET_LABEL } from '../common/rulesSeg';

import { esc } from '../common/dom';
import { CAVE_LABEL, LAYOUT_LABEL, SIZE_LABEL } from '../common/labels';

const cap = (w: string) => w[0].toUpperCase() + w.slice(1);

/** "Free for all", "2 teams", or "Co-op" for Hold the line. */
export function teamsLabel(s: LobbyState): string {
  if (s.mode === 'hold') return 'Co-op';
  return s.teams ? `${teamsOf(s)} teams` : 'Free for all';
}

/** The header's chip: "Conquest · Rush · Giant · 2 teams". */
export function summaryLine(s: LobbyState): string {
  return [MATCH_MODE_LABEL[s.mode], RULESET_LABEL[roomRules(s)], s.randomMap ? 'Quick match' : SIZE_LABEL[s.map.size], teamsLabel(s)].join(' · ');
}

/** The host's settings, read-only, for a guest: a list, not greyed-out controls. */
export function settingsHtml(s: LobbyState): string {
  const rows: [string, string][] = [
    ['Match', MATCH_MODE_LABEL[s.mode]],
    ['Rules', RULESET_LABEL[roomRules(s)]],
    ...(s.mode === 'hold' ? [['Waves', WAVE_NAMES[s.waves ?? 1]] as [string, string]] : []),
    ['Teams', teamsLabel(s)],
    ...(s.randomMap
      ? [['Map', 'Quick match: a new random map at the start'] as [string, string]]
      : ([
          ['Size', SIZE_LABEL[s.map.size]],
          ['Terrain', cap(s.map.terrain)],
          ['Ground', CAVE_LABEL[s.map.caves]],
          ['Layout', LAYOUT_LABEL[s.map.layout]],
        ] as [string, string][])),
    ['Events', cap(s.map.events)],
    ...(s.mode !== 'hold' ? [['Echoes', echoesOn(s) && echoesPossible(s) ? 'On' : 'Off'] as [string, string]] : []),
    ['Names', s.names ? 'Custom' : 'Characters'],
    ...(s.randomMap ? [] : [['Seed', s.seed] as [string, string]]),
  ];
  return `<dl class="summary-list">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
}
