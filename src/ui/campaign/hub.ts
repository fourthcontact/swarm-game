/** The campaign hub (#62): runs in progress, past runs and a new run's seed. */

import type { AudioEngine } from '../../audio/engine';
import { BRIEFS_TITLE, HUB_INTRO, SEED_HINT } from '../../campaign/text';
import { RUN_DIFFICULTY, difficultyOf, runRules, type RunState } from '../../campaign/run';
import { RULESET_LABEL } from '../common/rulesSeg';
import type { PastRun } from '../../campaign/store';
import { el, esc } from '../common/dom';
import { broods } from './text';
import { drawMap } from './runmap/draw';

function ago(t: number): string {
  const s = (Date.now() - t) / 1000;
  if (s < 90) return 'just now';
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

/** A small static picture of a run, for the hub. */
function thumbnail(run: RunState): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.className = 'run-thumb';
  // Not laid out yet: a zero-size canvas gives a view with no scale (#304).
  requestAnimationFrame(() => c.clientWidth > 0 && c.clientHeight > 0 && drawMap(c, run, { bloomT: run.bloom.time, selected: null, hover: null, time: 0, fresh: new Set(), freshT: 1, thumb: true }));
  return c;
}

export function runHub(
  runs: RunState[],
  history: PastRun[],
  suggestion: string,
  sfx: AudioEngine,
  h: { resume: (run: RunState) => void; start: (seed: string) => void; remove: (run: RunState) => void; replayBriefs: () => void; back: () => void; howto: () => void },
): HTMLDivElement {
  const m = el(`
    <div class="screen modal">
      <div class="card hub">
        <h2>Procedural campaign</h2>
        <p class="hint">${HUB_INTRO}</p>
        <h3>Runs in progress</h3>
        <div class="runs"></div>
        <h3>New run</h3>
        <div class="row new-run">
          <input data-a="seed" type="text" spellcheck="false" placeholder="${esc(suggestion)}" aria-label="Run seed">
          <button class="primary" data-a="new">Start run</button>
        </div>
        <p class="hint">${SEED_HINT}</p>
        <div class="past-wrap"></div>
        <div class="row end"><button data-a="howto">How to play</button><button data-a="briefs" title="${BRIEFS_TITLE}">Replay battle briefings</button><button data-a="back">Back</button></div>
      </div>
    </div>`);
  m.querySelector('[data-a=howto]')!.addEventListener('click', h.howto);
  const briefs = m.querySelector('[data-a=briefs]') as HTMLButtonElement;
  briefs.addEventListener('click', () => {
    h.replayBriefs();
    briefs.textContent = 'Briefings on again';
    briefs.disabled = true;
  });
  const list = m.querySelector('.runs')!;
  if (!runs.length) list.appendChild(el(`<p class="hint">None yet.</p>`));
  for (const run of runs) {
    const row = el(`
      <div class="run-row">
        <div class="thumb-slot"></div>
        <div class="run-info">
          <b>${esc(run.seedText)}</b>
          <span>${RUN_DIFFICULTY[difficultyOf(run)].name} · ${RULESET_LABEL[runRules(run)]} · turn ${run.turn} · ${run.biomass} biomass</span>
          <span>${broods(run)}</span>
          <span class="hint">${ago(run.updated)}</span>
        </div>
        <div class="run-actions">
          <button class="primary small" data-a="resume">Continue</button>
          <button class="small" data-a="delete">Delete</button>
        </div>
      </div>`);
    row.querySelector('.thumb-slot')!.appendChild(thumbnail(run));
    row.querySelector('[data-a=resume]')!.addEventListener('click', () => h.resume(run));
    // Confirm in place: browser dialogs are silently blocked in some webviews.
    const del = row.querySelector('[data-a=delete]') as HTMLButtonElement;
    let armed = 0;
    del.addEventListener('click', () => {
      if (armed) {
        clearTimeout(armed);
        sfx.runDelete();
        h.remove(run);
        return;
      }
      del.textContent = 'Confirm delete';
      del.classList.add('danger');
      armed = window.setTimeout(() => {
        armed = 0;
        del.textContent = 'Delete';
        del.classList.remove('danger');
      }, 3000);
    });
    list.appendChild(row);
  }
  if (history.length) {
    const past = el(`<div><h3>Past runs</h3><div class="past"></div></div>`);
    for (const p of history) {
      const row = el(`
        <div class="past-row">
          <span class="${p.status}">${p.status === 'won' ? 'Won' : 'Lost'}</span>
          <b>${esc(p.seedText)}</b>
          <span class="hint">${p.turns} turns · ${p.biomass} biomass</span>
          <button class="small" data-a="replay">Replay seed</button>
        </div>`);
      row.querySelector('[data-a=replay]')!.addEventListener('click', () => h.start(p.seedText));
      past.querySelector('.past')!.appendChild(row);
    }
    m.querySelector('.past-wrap')!.appendChild(past);
  }
  const seed = m.querySelector('[data-a=seed]') as HTMLInputElement;
  const start = () => h.start(seed.value.trim() || suggestion);
  m.querySelector('[data-a=new]')!.addEventListener('click', start);
  seed.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') start();
  });
  m.querySelector('[data-a=back]')!.addEventListener('click', h.back);
  return m;
}
