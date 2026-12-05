/** A new run's starter pick: the starting broods and the run's difficulty. */

import { STARTER_HINT, STARTER_TITLE } from '../../campaign/text';
import { DIFFICULTIES, RUN_DIFFICULTY, type RunDifficulty } from '../../campaign/run';
import { KIND_NAME, PACKS, type PackId } from '../../campaign/broods';
import { el, esc } from '../common/dom';
import { startDifficulty } from '../../campaign/defeat';
import { readKey, writeKey } from '../../common/storage';
import { KIND_GLYPH } from './text';

const LAST_DIFFICULTY = 'swarm.runDifficulty';

/** `preset`: start on this difficulty, not the last one picked (a new run from the defeat screen, #271). */
export function starterPick(seed: string, h: { pick: (p: PackId, d: RunDifficulty) => void; back: () => void }, preset?: RunDifficulty): HTMLDivElement {
  const ids = Object.keys(PACKS) as PackId[];
  // Storage unavailable reads as nothing stored: Standard.
  let difficulty = startDifficulty(preset, readKey(LAST_DIFFICULTY));
  const m = el(`
    <div class="screen modal">
      <div class="card hub">
        <div class="eyebrow">${esc(seed)}</div>
        <h2>${STARTER_TITLE}</h2>
        <div class="field run-difficulty">
          <div class="seg wrap">${DIFFICULTIES.map((d) => `<button data-d="${d}">${RUN_DIFFICULTY[d].name}</button>`).join('')}</div>
          <p class="hint" data-a="blurb"></p>
        </div>
        <p class="hint">${STARTER_HINT}</p>
        <div class="packs">
          ${ids
            .map(
              (id) => `<button class="pack" data-p="${id}">
                <b>${PACKS[id].name}</b>
                <span class="glyphs">${PACKS[id].kinds.map((k) => `${KIND_GLYPH[k]} ${KIND_NAME[k]}`).join(' + ')}</span>
                <small>${PACKS[id].blurb}</small>
              </button>`,
            )
            .join('')}
        </div>
        <div class="row end"><button data-a="back">Back</button></div>
      </div>
    </div>`);
  const blurb = m.querySelector('[data-a=blurb]') as HTMLElement;
  const showDifficulty = () => {
    m.querySelectorAll<HTMLButtonElement>('[data-d]').forEach((b) => b.classList.toggle('on', b.dataset.d === difficulty));
    blurb.textContent = RUN_DIFFICULTY[difficulty].blurb;
  };
  m.querySelectorAll<HTMLButtonElement>('[data-d]').forEach((b) =>
    b.addEventListener('click', () => {
      difficulty = b.dataset.d as RunDifficulty;
      showDifficulty();
    }),
  );
  showDifficulty();
  m.querySelectorAll<HTMLButtonElement>('[data-p]').forEach((b) =>
    b.addEventListener('click', () => {
      writeKey(LAST_DIFFICULTY, difficulty);
      h.pick(b.dataset.p as PackId, difficulty);
    }),
  );
  m.querySelector('[data-a=back]')!.addEventListener('click', h.back);
  return m;
}
