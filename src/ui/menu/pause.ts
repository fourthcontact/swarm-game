import type { AudioEngine } from '../../audio/engine';
import { el } from '../common/dom';
import { speedSeg } from './speed';
import { applySpeed } from '../../game/speed';
import type { Session } from '../../game/session';
import { formationOn } from '../../sim/formation';

type Controls = typeof import('./controls');
/** the controls list's module, once a pause menu has loaded it */
let controls: Controls | null = null;
type Settings = typeof import('./settings');
/** the settings' module, the same way */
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
        <h3 class="ctl-title">Controls</h3>
        <div class="ctl"></div>
      </div>
    </div>`);
  const ctl = m.querySelector('.ctl')!;
  // The controls list is help text the menu doesn't need (#493): it loads with How to play's chunk, which the menu
  // prefetches. Once loaded it fills in at once; if it can't load (offline before the prefetch), the section hides.
  const fill = (c: Controls) => (ctl.innerHTML = c.controlsHtml(h.session ? formationOn(h.session.world) : undefined, h.session?.world.rules));
  const showControls = () => {
    if (controls) return void fill(controls);
    import('./controls').then(
      (c) => fill((controls = c)),
      () => m.querySelectorAll('.ctl, .ctl-title').forEach((e) => ((e as HTMLElement).hidden = true)),
    );
  };
  // The settings are a chunk too (#456). Game speed goes first among them, as the one a single-player match changes most (#458), and doesn't wait.
  const fields = m.querySelector('.fields')!, sp = h.session;
  const speed = sp && !sp.net ? [el('<h3>Game speed</h3>'), speedSeg((v) => applySpeed(sp, v))] : [];
  fields.append(...speed);
  const showSettings = (s: Settings) => {
    const f = s.settingsFields(h.audio, showControls);
    f.prepend(...speed);
    fields.replaceWith(f);
  };
  if (settings) showSettings(settings);
  else import('./settings').then((s) => showSettings((settings = s)), () => {});
  showControls();
  m.querySelector('[data-a=resume]')!.addEventListener('click', h.resume);
  if (h.restart) m.querySelector('[data-a=restart]')!.addEventListener('click', h.restart);
  (h.more ?? []).forEach((b, i) => m.querySelector(`[data-more="${i}"]`)!.addEventListener('click', b.on));
  if (h.quit) m.querySelector('[data-a=quit]')!.addEventListener('click', h.quit);
  (h.hosting ?? []).forEach((b, i) => m.querySelector(`[data-host="${i}"]`)!.addEventListener('click', b.on));
  return m;
}
