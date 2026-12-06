import { MISSIONS, missionUnlocked, type Mission, type TutorialProgress } from '../../game/tutorial';
import { isMobile } from '../common/mobile';
import { el } from '../common/dom';

// ---- tutorial (#17) --------------------------------------------------------

export function tutorialMenu(p: TutorialProgress, h: { play: (i: number) => void; back: () => void }): HTMLDivElement {
  const m = el(`
    <div class="screen modal">
      <div class="card tutorial">
        <h2>Tutorial <small>about 10 minutes</small></h2>
        <ol class="missions">${MISSIONS.map(
          (ms, i) => {
            // Cards you can tap (#115): done ones replay, the next one plays, later ones wait.
            const done = p.done.includes(ms.id);
            const open = missionUnlocked(p, i);
            const tag = !open ? `🔒 Finish mission ${i} first` : done ? 'Replay ↻' : 'Play ▶';
            return `<li class="${done ? 'done' : ''}${open ? '' : ' locked'}"><button data-i="${i}" ${open ? '' : 'disabled'}><span class="num">${done ? '✓' : i + 1}</span><b>${ms.title}</b><span class="what">${ms.teaches}</span><span class="play">${tag}</span></button></li>`;
          },
        ).join('')}</ol>
        <p class="hint">The last mission is a real 1v1 against a Normal bot.</p>
        <div class="row end"><button data-a="back">Back</button></div>
      </div>
    </div>`);
  m.querySelectorAll<HTMLButtonElement>('[data-i]').forEach((b) => b.addEventListener('click', () => h.play(Number(b.dataset.i))));
  m.querySelector('[data-a=back]')!.addEventListener('click', h.back);
  return m;
}

/**
 * Sped-up missions say so, and so does the first one back at match speed (#207), so the change of pace isn't a surprise.
 * Shown on a mission's briefing, and (`next`) on the debrief before it, since 'Next mission' skips the briefing.
 */
function paceNote(i: number, next = false): string {
  const ms = MISSIONS[i];
  if (ms.brisk) return `<p class="pace">⏩ To save you time, your dots move, capture and spawn faster ${next ? 'there' : 'here'} than in a real match.</p>`;
  if (i > 0 && MISSIONS[i - 1].brisk) return `<p class="pace">${next ? 'It' : 'This mission'} plays at <b>real match speed</b>, slower than the first missions.</p>`;
  return '';
}

export function missionBriefing(ms: Mission, i: number, h: { start: () => void; back: () => void }): HTMLDivElement {
  const m = el(`
    <div class="screen modal">
      <div class="card brief">
        <small class="eyebrow">Mission ${i + 1} of ${MISSIONS.length}</small>
        <h2>${ms.title}</h2>
        <p>${ms.teaches}</p>
        ${paceNote(i)}
        <p class="hint">Follow the instructions at the top of the screen. ${isMobile() ? 'Pause' : 'Esc pauses'} any time.</p>
        <div class="row end"><button data-a="back">Back</button><button class="primary" data-a="start">Start</button></div>
      </div>
    </div>`);
  m.querySelector('[data-a=start]')!.addEventListener('click', h.start);
  m.querySelector('[data-a=back]')!.addEventListener('click', h.back);
  return m;
}

/** After a mission: what was learned, then onward (or, after the graduation 1v1, back to the menu). */
export function missionDebrief(
  ms: Mission,
  i: number,
  won: boolean,
  h: { next: () => void; retry: () => void; menu: () => void; warmUp?: () => void },
): HTMLDivElement {
  const last = i === MISSIONS.length - 1;
  // The graduation 1v1 (#147): no skipping it, but a warm-up against a Beginner bot (#117) when it's lost.
  const real = !!ms.real;
  const body = won
    ? `<ul class="steps">${ms.learned.map((l) => `<li>${l}</li>`).join('')}</ul>${real ? '<p><b>Tutorial complete!</b> You’re ready for anything: try a free-for-all next.</p>' : ''}`
    : real
      ? '<p>The Normal bot won this time. Try again on a new map, or warm up against a Beginner bot first.</p>'
      : '<p>Your nests and dots are gone. Try again: grow first, and bring more dots than the enemy.</p>';
  // The primary way on: the next mission, the menu after graduating, a warm-up (only if the
  // caller offers one) after losing the real match, else skipping this one.
  const warmUp = real && !won ? h.warmUp : undefined;
  const go = won ? (real ? { label: 'Main menu', on: h.menu } : { label: 'Next mission', on: h.next }) : warmUp ? { label: 'Warm up vs Beginner', on: warmUp } : real ? null : { label: 'Skip mission', on: h.next };
  const m = el(`
    <div class="screen modal dim">
      <div class="card brief ${won ? 'win' : 'lose'}">
        <small class="eyebrow">Mission ${i + 1} of ${MISSIONS.length}</small>
        <h2>${won ? (real ? 'Graduated' : 'Mission complete') : 'Defeated'}</h2>
        ${body}
        ${!last ? `<p class="hint">Next: ${MISSIONS[i + 1].title}. ${MISSIONS[i + 1].teaches}</p>` : ''}
        ${!last ? paceNote(i + 1, true) : ''}
        <div class="row end">
          ${won && real ? '' : '<button data-a="menu">Main menu</button>'}
          ${won ? '' : `<button data-a="retry"${real ? ' class="primary"' : ''}>Retry</button>`}
          ${go ? `<button${real && !won ? '' : ' class="primary"'} data-a="next">${go.label}</button>` : ''}
        </div>
      </div>
    </div>`);
  if (go) m.querySelector('[data-a=next]')!.addEventListener('click', go.on);
  m.querySelector('[data-a=menu]')?.addEventListener('click', h.menu);
  m.querySelector('[data-a=retry]')?.addEventListener('click', h.retry);
  return m;
}
