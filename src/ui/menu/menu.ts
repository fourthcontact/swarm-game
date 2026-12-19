import { FACTION_HEX } from '../../content/factions';
import { DIFFICULTY_BLURBS, DIFFICULTY_NAMES, DIFFICULTY_ORDER, validDifficulty } from '../../sim/ai/bot/config';
import type { MatchSetup } from '../../sim/setup';
import { buildSetup, loadPrefs, PLAYER_COLORS, randomMap, randomSeed, savePrefs } from '../../game/matchSetup';
import { rulesSeg } from '../common/rulesSeg';
import { MISSION_LIST as MISSIONS } from '../../game/tutorial/catalog';
import type { NextStep, TutorialProgress } from '../../game/tutorial/progress';
import { el } from '../common/dom';
import { readKey, writeKey } from '../../common/storage';

export function mainMenu(handlers: { skirmish: () => void; multiplayer: () => void; campaign: () => void; howto: () => void; settings: () => void }): HTMLDivElement {
  const m = el(`
    <div class="screen menu">
      <button class="menu-corner" data-a="howto" title="How to play"><span aria-hidden="true">?</span> How to play</button>
      <div class="menu-inner">
        <h1 class="logo">${'SWARM'.split('').map((c, i) => `<span style="--c:${FACTION_HEX[i]}">${c}</span>`).join('')}</h1>
        <p class="tag">a tiny war of colors</p>
        <div class="menu-buttons">
          <button class="primary" data-a="skirmish">Skirmish</button>
          <button data-a="multiplayer">Multiplayer</button>
          <button data-a="campaign">Campaign</button>
          <button data-a="settings">Settings</button>
        </div>
      </div>
      <footer>v0.1 · fight for the nests</footer>
    </div>`);
  m.querySelector('[data-a=skirmish]')!.addEventListener('click', handlers.skirmish);
  m.querySelector('[data-a=multiplayer]')!.addEventListener('click', handlers.multiplayer);
  m.querySelector('[data-a=campaign]')!.addEventListener('click', handlers.campaign);
  m.querySelector('[data-a=howto]')!.addEventListener('click', handlers.howto);
  m.querySelector('[data-a=settings]')!.addEventListener('click', handlers.settings);
  return m;
}

// ---- tutorial (#17) --------------------------------------------------------

/** A card on the main menu: tutorial offer, continue, or the suggested next step. */
export function menuCard(text: string, buttons: { label: string; primary?: boolean; on: () => void }[]): HTMLDivElement {
  const m = el(`<div class="notice"><p>${text}</p><div class="row"></div></div>`);
  const row = m.querySelector('.row')!;
  for (const b of buttons) {
    const btn = document.createElement('button');
    btn.className = `small${b.primary ? ' primary' : ''}`;
    btn.textContent = b.label;
    btn.addEventListener('click', b.on);
    row.appendChild(btn);
  }
  return m;
}

/** What the menu suggests after the tutorial's graduation match. */
export const NEXT_STEP_TEXT: Record<NextStep, string> = {
  graduate: '<b>Next step:</b> your first real match. A 1v1 against a Normal bot on a small map.',
  ffa: '<b>Next step:</b> you beat a Normal bot. Try a 4-player free-for-all, where rivals fight each other too.',
  rematch: '<b>Next step:</b> take on the Normal bot again, or warm up first against a Beginner or Easy bot.',
};
// ---- skirmish sub-menu (#43) --------------------------------------------------

const QUICK_KEY = 'swarm.quickDifficulty';

function quickDifficulty(): number {
  const raw = readKey(QUICK_KEY);
  const v = Number(raw);
  return raw !== null && validDifficulty(v) ? v : 1;
}

/** Pick from weighted options with Math.random (menus only; the match itself is seeded). */
function weighted<T>(opts: [T, number][]): T {
  let r = Math.random() * opts.reduce((s, o) => s + o[1], 0);
  for (const [v, wt] of opts) if ((r -= wt) < 0) return v;
  return opts[opts.length - 1][0];
}

/** A random match: only the difficulty is chosen, for every bot. */
export function randomSetup(difficulty: number): MatchSetup {
  const p = loadPrefs();
  const bots = weighted<number>([[1, 3], [2, 2], [3, 4], [4, 2], [5, 2]]);
  const others = PLAYER_COLORS.filter((c) => c !== p.color);
  return buildSetup(
    {
      ...p,
      ...randomMap(bots + 1),
      teams: false,
      mode: 'conquest',
      bots: others.slice(0, bots).map((faction, i) => ({ faction, difficulty, personality: 'random', team: i + 1 })),
    },
    randomSeed(),
  );
}

export function skirmishMenu(h: { quick: (difficulty: number) => void; custom: () => void; back: () => void }): HTMLDivElement {
  let difficulty = quickDifficulty();
  const m = el(`
    <div class="screen modal">
      <div class="card campaign">
        <h2>Skirmish</h2>
        <div class="menu-buttons">
          <div class="quick">
            <b>Quick match</b>
            <span>Random map and opponents</span>
            <label>Bot difficulty</label>
            <div class="seg" data-a="diff">${DIFFICULTY_ORDER.map((k) => `<button data-v="${k}" title="${DIFFICULTY_BLURBS[k]}">${DIFFICULTY_NAMES[k]}</button>`).join('')}</div>
            <p class="hint" data-a="diff-hint"></p>
            <label>Rules</label>
            <div class="rules-seg"></div>
            <button class="primary" data-a="quick">Play quick match</button>
          </div>
          <button data-a="custom"><b>Custom skirmish</b><span>choose map, opponents and teams</span></button>
        </div>
        <div class="row end"><button data-a="back">Back</button></div>
      </div>
    </div>`);
  const segs = [...m.querySelectorAll<HTMLButtonElement>('[data-a=diff] button')];
  const hint = m.querySelector<HTMLElement>('[data-a=diff-hint]')!;
  const mark = () => {
    segs.forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === difficulty));
    hint.textContent = DIFFICULTY_BLURBS[difficulty] ?? '';
  };
  segs.forEach((b) =>
    b.addEventListener('click', () => {
      difficulty = Number(b.dataset.v);
      writeKey(QUICK_KEY, String(difficulty));
      mark();
    }),
  );
  mark();
  // The ruleset (#520) is the skirmish one: custom and quick matches share it.
  m.querySelector('.rules-seg')!.replaceWith(rulesSeg(loadPrefs().rules, (rules) => savePrefs({ ...loadPrefs(), rules })).el);
  m.querySelector('[data-a=quick]')!.addEventListener('click', () => h.quick(difficulty));
  m.querySelector('[data-a=custom]')!.addEventListener('click', h.custom);
  m.querySelector('[data-a=back]')!.addEventListener('click', h.back);
  return m;
}

/** Single-player modes beyond skirmish, so the main menu stays short as they grow. */
export function campaignMenu(p: TutorialProgress, active: number, h: { tutorial: () => void; run: () => void; back: () => void }): HTMLDivElement {
  const done = MISSIONS.filter((ms) => p.done.includes(ms.id)).length;
  const m = el(`
    <div class="screen modal">
      <div class="card campaign">
        <h2>Campaign</h2>
        <div class="menu-buttons">
          <button class="primary" data-a="tutorial"><b>Tutorial</b><span>${done === MISSIONS.length ? 'Complete ✓ · replay any mission' : `${done} of ${MISSIONS.length} missions · about 10 minutes`}</span></button>
          <button data-a="run"><b>Procedural campaign</b><span>${active ? `${active} run${active > 1 ? 's' : ''} in progress` : 'Cross the map before the Bloom takes it · preview'}</span></button>
        </div>
        <div class="row end"><button data-a="back">Back</button></div>
      </div>
    </div>`);
  m.querySelector('[data-a=tutorial]')!.addEventListener('click', h.tutorial);
  m.querySelector('[data-a=run]')!.addEventListener('click', h.run);
  m.querySelector('[data-a=back]')!.addEventListener('click', h.back);
  return m;
}

/** One-time heads-up when mobile mode switched itself on. */
export function mobileNotice(h: { ok: () => void; desktop: () => void }): HTMLDivElement {
  const m = el(`
    <div class="notice">
      <p><b>Looks like you're on a touch device</b>, so mobile mode is on: bigger buttons and touch instructions. You can change this any time in Settings.</p>
      <div class="row"><button class="primary small" data-a="ok">Got it</button><button class="small" data-a="desktop">Use desktop layout</button></div>
    </div>`);
  m.querySelector('[data-a=ok]')!.addEventListener('click', h.ok);
  m.querySelector('[data-a=desktop]')!.addEventListener('click', h.desktop);
  return m;
}
