import { FACTION_HEX, FACTION_NAMES } from '../../content/factions';
import { rulesSeg } from '../common/rulesSeg';
import { dealSkirmishColors } from '../../game/teamColors';
import { DIFFICULTY_BLURBS, DIFFICULTY_NAMES, DIFFICULTY_ORDER, PERSONALITIES, type Personality } from '../../sim/ai/bot/config';
import { CAVE_LEVELS, EVENT_LEVELS, MAP_LAYOUTS, TERRAIN_LEVELS, type CaveLevel, type EventLevel, type MapSize, type TerrainLevel } from '../../sim/mapgen';
import type { MatchSetup } from '../../sim/setup';
import { NEUTRAL } from '../../sim/constants';
import { CAVE_LABEL, LAYOUT_LABEL, PERSONALITY_LABEL, SIZE_LABEL, teamLetter } from '../common/labels';
import { recordingEnabled } from '../../game/replay/store';
import { buildSetup, loadPrefs, MAX_PLAYERS, PLAYER_COLORS, MATCH_MODES, MATCH_MODE_BLURB, MATCH_MODE_LABEL, prefsProblem, prefsSizeProblem, randomSeed, savePrefs, settleTeams, WAVE_NAMES, type MatchMode, type SetupPrefs } from '../../game/matchSetup';
import { el } from '../common/dom';
import { speedSeg } from './speed';

/** `<option>`s for a bot difficulty picker, easiest first. */
export function difficultyOptions(selected: number): string {
  return DIFFICULTY_ORDER.map((k) => `<option value="${k}"${k === selected ? ' selected' : ''}>${DIFFICULTY_NAMES[k]}</option>`).join('');
}

/** Fixed scenarios for recording sessions (#29), replayed on the same seeds so games compare. */
interface Scenario {
  name: string;
  seed: string;
  size: MapSize;
  caves: CaveLevel;
  bots: (Personality | 'random')[];
  /** nest share that wins by domination, if not the size's usual one (campaign domination nodes use 0.5) */
  domShare?: number;
}

const SCENARIOS: Scenario[] = [
  ...PERSONALITIES.map((p): Scenario => ({ name: `1v1 vs ${PERSONALITY_LABEL[p]}`, seed: `rec-duel-${p}`, size: 'small', caves: 'off', bots: [p] })),
  { name: '4-player FFA', seed: 'rec-ffa-4', size: 'medium', caves: 'off', bots: ['random', 'random', 'random'] },
  { name: '1v1 on Caves', seed: 'rec-caves', size: 'small', caves: 'full', bots: ['random'] },
  { name: '1v1 on Cave belt', seed: 'rec-belt', size: 'small', caves: 'belt', bots: ['random'] },
  { name: '6 players, large', seed: 'rec-ffa-6', size: 'large', caves: 'off', bots: ['random', 'random', 'random', 'random', 'random'] },
  { name: '12 players, giant', seed: 'rec-ffa-12', size: 'giant', caves: 'off', bots: Array.from({ length: 11 }, () => 'random' as const) },
  { name: '3-player FFA, domination', seed: 'rec-dom-3', size: 'medium', caves: 'off', bots: ['random', 'random'], domShare: 0.5 },
];

/** The map's choices, as the skirmish screen and the multiplayer lobby (#162) show them. */
export interface MapChoice {
  size: MapSize;
  terrain: TerrainLevel;
  caves: CaveLevel;
  layout: SetupPrefs['layout'];
  events: EventLevel;
}

/**
 * Map size, terrain, ground, layout and events as segmented buttons.
 * `onChange` gets each pick; `render` shows a choice (and, with `readOnly`,
 * nothing can be picked: a guest's view of the host's lobby).
 */
export function mapFields(onChange: (patch: Partial<MapChoice>) => void): { el: HTMLDivElement; render: (m: MapChoice, readOnly?: boolean, fixed?: Partial<MapChoice>) => void } {
  const f = el(`
    <div class="mapfields">
      <div class="field two">
        <div>
          <label>Map size</label>
          <div class="seg" data-a="size">
            ${(Object.keys(SIZE_LABEL) as MapSize[]).map((s) => `<button data-v="${s}">${SIZE_LABEL[s]}</button>`).join('')}
          </div>
        </div>
        <div>
          <label>Terrain</label>
          <div class="seg" data-a="terrain">
            ${TERRAIN_LEVELS.map((t) => `<button data-v="${t}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}
          </div>
        </div>
      </div>
      <div class="field">
        <label>Ground <small>open, a ring of caves around the center, or one big cave system</small></label>
        <div class="seg" data-a="caves">
          ${CAVE_LEVELS.map((t) => `<button data-v="${t}">${CAVE_LABEL[t]}</button>`).join('')}
        </div>
      </div>
      <div class="field">
        <label>Map <small>how the nests are spread</small></label>
        <div class="seg wrap" data-a="layout">
          ${(['random', ...MAP_LAYOUTS] as const).map((t) => `<button data-v="${t}">${LAYOUT_LABEL[t]}</button>`).join('')}
        </div>
      </div>
      <div class="field">
        <label>Events <small>wild swarms, drops, the Colossus</small></label>
        <div class="seg" data-a="events">
          ${EVENT_LEVELS.map((t) => `<button data-v="${t}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}
        </div>
      </div>
    </div>`) as HTMLDivElement;
  const keys = ['size', 'terrain', 'caves', 'layout', 'events'] as const;
  for (const k of keys) {
    f.querySelector(`[data-a=${k}]`)!.addEventListener('click', (e) => {
      const v = (e.target as HTMLElement).dataset.v;
      const b = (e.target as HTMLElement).closest('button');
      if (v && !b?.disabled) onChange({ [k]: v } as Partial<MapChoice>);
    });
  }
  /** `fixed`: fields the match type sets (#222: a fortress has open ground), shown but not pickable */
  const render = (m: MapChoice, readOnly = false, fixed: Partial<MapChoice> = {}) => {
    for (const k of keys) {
      const v = fixed[k] ?? m[k];
      f.querySelectorAll<HTMLButtonElement>(`[data-a=${k}] button`).forEach((b) => {
        b.classList.toggle('on', b.dataset.v === v);
        b.disabled = (readOnly || fixed[k] !== undefined) && b.dataset.v !== v;
      });
    }
  };
  return { el: f, render };
}

export function skirmishSetup(onStart: (setup: MatchSetup, scenario?: string) => void, onBack: () => void): HTMLDivElement {
  const prefs = loadPrefs();
  let seedText = randomSeed();
  /** the recording-session preset in use, until the player changes a setting */
  let scenario: Scenario | null = null;

  const m = el(`
    <div class="screen modal">
      <div class="card setup">
        <h2>Skirmish</h2>
        ${recordingEnabled() ? `<div class="field">
          <label>Recording session <small>fixed matchups on fixed seeds, so games compare</small></label>
          <select data-a="scenario"><option value="">Custom</option>${SCENARIOS.map((s, i) => `<option value="${i}">${s.name}</option>`).join('')}</select>
        </div>` : ''}
        <div class="field">
          <label>Your color</label>
          <div class="swatches"></div>
        </div>
        <div class="field">
          <label>Match type <small class="mode-blurb"></small></label>
          <div class="seg wrap" data-a="matchmode">
            ${MATCH_MODES.map((t) => `<button data-v="${t}">${MATCH_MODE_LABEL[t]}</button>`).join('')}
          </div>
        </div>
        <div class="field">
          <label>Rules</label>
          <div class="rules-seg"></div>
        </div>
        <div class="field waves">
          <label>Waves <small>how big and how often; harder holds longer</small></label>
          <div class="seg" data-a="waves">
            ${WAVE_NAMES.map((t, i) => `<button data-v="${i}">${t}</button>`).join('')}
          </div>
        </div>
        <div class="field opponents">
          <label>Opponents <small>bots</small></label>
          <div class="bots"></div>
          <div class="row">
            <button class="small" data-a="add">+ Add bot</button>
            <label class="check"><input type="checkbox" data-a="teams"> Teams (you are team A)</label>
          </div>
        </div>
        <div class="mapfields"></div>
        <div class="field">
          <label>Game speed</label>
          <div class="speed"></div>
        </div>
        <div class="field">
          <label>Map seed</label>
          <div class="row"><input class="seed" spellcheck="false"><button class="small icon" data-a="dice" title="Random seed">⟳</button></div>
        </div>
        <p class="problem" hidden></p>
        <div class="row end">
          <button data-a="back">Back</button>
          <button class="primary" data-a="start">Start match</button>
        </div>
      </div>
    </div>`);

  const fields = mapFields((patch) => {
    Object.assign(prefs, patch);
    render();
  });
  m.querySelector('.mapfields')!.replaceWith(fields.el);
  m.querySelector('.speed')!.replaceWith(speedSeg());
  m.querySelector('.rules-seg')!.replaceWith(rulesSeg(prefs.rules, (r) => (prefs.rules = r)).el);
  const swatches = m.querySelector('.swatches') as HTMLDivElement;
  const bots = m.querySelector('.bots') as HTMLDivElement;
  const seedInput = m.querySelector('.seed') as HTMLInputElement;
  const teamsBox = m.querySelector('[data-a=teams]') as HTMLInputElement;
  seedInput.value = seedText;
  teamsBox.checked = prefs.teams;

  const used = () => new Set([prefs.color, ...prefs.bots.map((b) => b.faction)]);
  const freeColor = () => PLAYER_COLORS.find((c) => !used().has(c)) ?? -1;

  const scenarioSel = m.querySelector('[data-a=scenario]') as HTMLSelectElement | null;
  scenarioSel?.addEventListener('change', () => {
    scenario = SCENARIOS[Number(scenarioSel.value)] ?? null;
    if (!scenario) return render();
    const difficulty = prefs.bots[0]?.difficulty ?? 1;
    const free = PLAYER_COLORS.filter((c) => c !== prefs.color);
    prefs.size = scenario.size;
    prefs.terrain = 'standard';
    prefs.caves = scenario.caves;
    prefs.layout = 'random';
    prefs.events = 'normal';
    prefs.teams = false;
    prefs.mode = 'conquest';
    teamsBox.checked = false;
    prefs.bots = scenario.bots.map((personality, i) => ({ faction: free[i], difficulty, personality, team: i + 1 }));
    seedInput.value = scenario.seed;
    render();
  });
  // Any manual change leaves the preset.
  m.addEventListener(
    'click',
    (e) => {
      const t = e.target as HTMLElement;
      if (scenario && t.tagName !== 'SELECT' && t.closest('.seg:not([data-a=speed]), .swatches, .bots, [data-a=add], [data-a=dice]')) scenario = null;
    },
    { capture: true },
  );
  // Bot difficulty is part of the recorded setup, so changing it keeps the preset.
  m.addEventListener('change', (e) => {
    const t = e.target as HTMLElement;
    if (scenario && t !== scenarioSel && t.dataset.a !== 'diff') {
      scenario = null;
      render();
    }
  });
  seedInput.addEventListener('input', () => (scenario = null));

  const render = () => {
    if (scenarioSel && !scenario) scenarioSel.value = '';
    swatches.innerHTML = FACTION_HEX.slice(0, NEUTRAL)
      .map((c, i) => `<button class="sw${i === prefs.color ? ' on' : ''}" data-c="${i}" style="--c:${c}" title="${FACTION_NAMES[i]}"></button>`)
      .join('');
    bots.innerHTML = prefs.bots
      .map(
        (b, i) => `
        <div class="bot" data-i="${i}">
          <button class="sw small on" data-a="color" style="--c:${FACTION_HEX[b.faction]}" title="Change color"></button>
          <select data-a="diff" title="${DIFFICULTY_BLURBS[b.difficulty] ?? ''}">${difficultyOptions(b.difficulty)}</select>
          <select data-a="pers">${(['random', ...PERSONALITIES] as const).map((p) => `<option value="${p}"${p === b.personality ? ' selected' : ''}>${PERSONALITY_LABEL[p]}</option>`).join('')}</select>
          <select data-a="team" ${prefs.teams ? '' : 'hidden'}>${PLAYER_COLORS.map((t) => `<option value="${t}"${t === b.team ? ' selected' : ''}>Team ${teamLetter(t)}${t === 0 ? ' (ally)' : ''}</option>`).join('')}</select>
          ${prefs.mode === 'stronghold' ? `<button class="small icon crown${i === prefs.holder ? ' on' : ''}" data-a="holder" title="${i === prefs.holder ? 'Holds the stronghold' : 'Hold the stronghold'}">♛</button>` : ''}
          <button class="small icon" data-a="del" title="Remove" ${prefs.bots.length <= 1 ? 'disabled' : ''}>✕</button>
        </div>`,
      )
      .join('');
    (m.querySelector('[data-a=add]') as HTMLButtonElement).disabled = prefs.bots.length >= MAX_PLAYERS - 1;
    // The match type (#222): Hold the line has no bots; fortresses have no cave rock (it could seal the gates).
    if (prefs.holder >= prefs.bots.length) prefs.holder = 0;
    m.querySelectorAll<HTMLButtonElement>('[data-a=matchmode] button').forEach((b) => b.classList.toggle('on', b.dataset.v === prefs.mode));
    m.querySelectorAll<HTMLButtonElement>('[data-a=waves] button').forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === prefs.waves));
    (m.querySelector('.mode-blurb') as HTMLElement).textContent = MATCH_MODE_BLURB[prefs.mode];
    (m.querySelector('.waves') as HTMLElement).hidden = prefs.mode !== 'hold';
    (m.querySelector('.opponents') as HTMLElement).hidden = prefs.mode === 'hold';
    const fort = prefs.mode === 'hold' || prefs.mode === 'stronghold';
    // Hold the line's waves come from the swarm spawns: events can be anything but off (Calm, if they were)
    if (prefs.mode === 'hold' && prefs.events === 'off') prefs.events = 'calm';
    fields.render(prefs, false, fort ? { caves: 'off' } : {});
    const noEvents = fields.el.querySelector<HTMLButtonElement>('[data-a=events] button[data-v=off]')!;
    if (prefs.mode === 'hold') noEvents.disabled = true;
    const problem = prefsProblem(prefs);
    const sized = prefsSizeProblem(prefs);
    const p = m.querySelector('.problem') as HTMLElement;
    p.hidden = !problem;
    p.textContent = sized ? `${sized}, or remove a bot.` : problem ? `${problem}: change the teams, or pick another match type.` : '';
    (m.querySelector('[data-a=start]') as HTMLButtonElement).disabled = !!problem;
  };

  m.querySelector('[data-a=matchmode]')!.addEventListener('click', (e) => {
    const v = (e.target as HTMLElement).dataset.v as MatchMode | undefined;
    if (!v) return;
    prefs.mode = v;
    render();
  });
  m.querySelector('[data-a=waves]')!.addEventListener('click', (e) => {
    const v = (e.target as HTMLElement).dataset.v;
    if (v === undefined) return;
    prefs.waves = Number(v);
    render();
  });

  swatches.addEventListener('click', (e) => {
    const c = Number((e.target as HTMLElement).dataset.c);
    if (Number.isNaN(c)) return;
    // swap with a bot that had this color
    const other = prefs.bots.find((b) => b.faction === c);
    if (other) other.faction = prefs.color;
    prefs.color = c;
    render();
  });

  bots.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const row = t.closest('.bot') as HTMLElement | null;
    if (!row) return;
    const b = prefs.bots[Number(row.dataset.i)];
    if (t.dataset.a === 'del' && prefs.bots.length > 1) {
      const i = Number(row.dataset.i);
      prefs.bots.splice(i, 1);
      if (prefs.holder > i) prefs.holder--;
      render();
    } else if (t.dataset.a === 'holder') {
      prefs.holder = Number(row.dataset.i);
      render();
    } else if (t.dataset.a === 'color') {
      const u = used();
      for (let k = 1; k <= PLAYER_COLORS.length; k++) {
        const c = (b.faction + k) % PLAYER_COLORS.length;
        if (!u.has(c)) {
          b.faction = c;
          break;
        }
      }
      render();
    }
  });

  bots.addEventListener('change', (e) => {
    const t = e.target as HTMLSelectElement;
    const row = t.closest('.bot') as HTMLElement;
    const b = prefs.bots[Number(row.dataset.i)];
    if (t.dataset.a === 'diff') (b.difficulty = Number(t.value)), (t.title = DIFFICULTY_BLURBS[b.difficulty] ?? '');
    if (t.dataset.a === 'pers') b.personality = t.value as Personality | 'random';
    if (t.dataset.a === 'team') {
      b.team = Number(t.value);
      // a colour from the new team's family (#410)
      dealSkirmishColors(prefs, (i) => i === Number(row.dataset.i));
      render();
    }
  });

  m.querySelector('[data-a=add]')!.addEventListener('click', () => {
    const c = freeColor();
    if (c < 0 || prefs.bots.length >= MAX_PLAYERS - 1) return;
    const last = prefs.bots[prefs.bots.length - 1];
    prefs.bots.push({ faction: c, difficulty: last?.difficulty ?? 1, personality: 'random', team: prefs.bots.length + 1 });
    dealSkirmishColors(prefs, (i) => i === prefs.bots.length - 1);
    render();
  });
  teamsBox.addEventListener('change', () => {
    prefs.teams = teamsBox.checked;
    // Default split: alternate bots between your team (A) and team B.
    if (prefs.teams) prefs.bots.forEach((b, i) => (b.team = i % 2 === 0 ? 1 : 0));
    // each team into its colour family (#410); yours stays
    dealSkirmishColors(prefs, () => true);
    render();
  });
  m.querySelector('[data-a=dice]')!.addEventListener('click', () => {
    seedText = randomSeed();
    seedInput.value = seedText;
  });
  m.querySelector('[data-a=back]')!.addEventListener('click', onBack);
  m.querySelector('[data-a=start]')!.addEventListener('click', () => {
    settleTeams(prefs);
    // checked as it will start (#222): a match type it can't be stays unstarted, rather than quietly Conquest
    if (prefsProblem(prefs)) return render();
    savePrefs(prefs);
    const setup = buildSetup(prefs, seedInput.value);
    if (scenario?.domShare) setup.domShare = scenario.domShare;
    onStart(setup, scenario?.name);
  });

  render();
  return m;
}
