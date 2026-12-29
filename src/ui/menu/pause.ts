import type { AudioEngine } from '../../audio/engine';
import { el } from '../common/dom';
import { speedSeg } from './speed';
import { applySpeed } from '../../game/speed';
import type { Session } from '../../game/session';
import { formationOn } from '../../sim/formation';

type Settings = [typeof import('./settings'), typeof import('./controls') | null];
/** the modules of the settings and the controls list, once a pause menu has loaded them */
let settings: Settings | null = null;

/**
 * The pause menu. In a networked match (#162) there's no restart, the title
 * says whether the match is actually stopped, and `note` (a `.note` line the
 * caller may update) says for how long; `players` lists who's in it.
 */
export function pauseMenu(h: {
  resume: () => void;
  restart?: () => void;
  /** left out when the way out is in `hosting` (#292) */
  quit?: () => void;
  audio: AudioEngine;
  quitLabel?: string;
  teams?: string;
  title?: string;
  note?: string;
  resumeLabel?: string;
  players?: string;
  /** more buttons after Restart (a room host's End match, #183) */
  more?: { label: string; on: () => void }[];
  /** a room host's buttons (#292), in a group of their own below the playing ones */
  hosting?: { label: string; on: () => void }[];
  /** the match's session: the controls list follows its rules, and a single-player one gets the game speed buttons (#458), which change it now */
  session?: Session;
  /** a tutorial mission */
  tutorial?: boolean;
}): HTMLDivElement {
  const m = el(`
    <div class="screen modal dim">
      <div class="card">
        <h2>${h.title ?? 'Paused'}</h2>
        <p class="note hint"${h.note ? '' : ' hidden'}>${h.note ?? ''}</p>
        <div class="menu-buttons">
          <button class="primary" data-a="resume">${h.resumeLabel ?? 'Resume'}</button>
          ${h.restart ? '<button data-a="restart">Restart match</button>' : ''}
          ${(h.more ?? []).map((b, i) => `<button data-more="${i}">${b.label}</button>`).join('')}
          ${h.quit ? `<button data-a="quit">${h.quitLabel ?? 'Quit to menu'}</button>` : ''}
        </div>
        ${h.hosting?.length ? `<h3>Hosting</h3><div class="menu-buttons hosting">${h.hosting.map((b, i) => `<button data-host="${i}">${b.label}</button>`).join('')}</div>` : ''}
        ${h.players ? `<h3>Players</h3>${h.players}` : ''}
        ${h.teams ? `<h3>Teams</h3>${h.teams}` : ''}
        <div class="fields"></div>
      </div>
    </div>`);
  // Game speed is the setting a single-player match changes most (#458), so it stays out here.
  const fields = m.querySelector('.fields')!, sp = h.session;
  if (sp && !sp.net) fields.append(el('<h3>Game speed</h3>'), speedSeg((v) => applySpeed(sp, v)));
  // The settings and the controls list are pages behind tiles (#456), and chunks the menu prefetches (#493): once
  // loaded they are there at once; one that can't load (offline before the prefetch) has no tile, and is tried again next time.
  const show = ([s, c]: Settings) => fields.append(s.settingsTiles(m, h.audio, c && (() => c.controlsHtml(sp && formationOn(sp.world), sp?.world.rules, h.tutorial))));
  if (settings) show(settings);
  else
    Promise.all([import('./settings'), import('./controls').catch(() => null)]).then((s) => {
      if (s[1]) settings = s;
      show(s);
    }, () => {});
  m.querySelector('[data-a=resume]')!.addEventListener('click', h.resume);
  if (h.restart) m.querySelector('[data-a=restart]')!.addEventListener('click', h.restart);
  (h.more ?? []).forEach((b, i) => m.querySelector(`[data-more="${i}"]`)!.addEventListener('click', b.on));
  if (h.quit) m.querySelector('[data-a=quit]')!.addEventListener('click', h.quit);
  (h.hosting ?? []).forEach((b, i) => m.querySelector(`[data-host="${i}"]`)!.addEventListener('click', b.on));
  return m;
}
