import type { AudioEngine } from '../../audio/engine';
import { mountCreatures } from '../../art/creature';
import { rivals } from '../../campaign/battle';
import { fit, KIND_NAME, MILITIA, veteran, type Brood } from '../../campaign/broods';
import { broodCreature } from '../../campaign/character';
import { REWARD, STRAIN_SLOTS } from '../../campaign/rewards';
import { heal, maxFielded, type RunNode, type RunState } from '../../campaign/run';
import { onRival, rivalStrip, showRival } from './battlepeek';
import { KIND_GLYPH } from './text';
import { esc } from '../common/dom';
import { armyMeter, fieldRules, fightLabel, healHere, retryLine, tile, togglePick } from './fielding';

/**
 * The brood pick (#295): choose who fights. The stakes sit on the broods (what a loss
 * leaves, who'd die), and an army meter answers "why field more?" as you tap, so the
 * screen teaches by showing. The rules are one tap away, behind ⓘ.
 */
export function broodPick(
  panel: HTMLElement,
  run: RunState,
  n: RunNode,
  sfx: AudioEngine,
  h: { back: () => void; close: () => void; fight: (picked: number[]) => void; healed: () => void },
): void {
  const max = maxFielded(run);
  const lone = max === 1;
  // Last battle's pick by default, topped up with the rest of the fit broods.
  const isFit = (id: number) => run.broods.some((b) => b.id === id && fit(b));
  let picked = run.fielded.filter(isFit).slice(0, max);
  for (const b of run.broods) if (fit(b) && picked.length < max && !picked.includes(b.id)) picked.push(b.id);
  const foes = rivals(run, n.id);
  let rules = false;

  const pips = (b: Brood) =>
    b.strains.length
      ? `<span class="pips" title="${b.strains.map((s) => esc(REWARD[s]?.name ?? s)).join(', ')}">${Array.from({ length: STRAIN_SLOTS }, (_, k) => `<i class="${b.strains[k] ? 'on' : ''}"></i>`).join('')}</span>`
      : '';

  const fitTile = (b: Brood, i: number) => {
    const t = tile(run, b);
    const loss = `<span class="stake${t.loss === 'dies' ? ' dies' : ''}" title="${t.loss === 'dies' ? 'A loss would kill it' : 'Its size if you lose'}"><small>if lost</small><b>${t.loss === 'dies' ? '☠ dies' : t.loss}</b></span>`;
    return `<button class="bp-tile" data-b="${b.id}">
      <span class="check" aria-hidden="true"></span>
      <span class="portrait" data-creature="${i}"></span>
      <span class="who">
        <b>${esc(b.name)}${veteran(b) ? ' <span class="vet" title="Veteran">★</span>' : ''}</b>
        <span class="size-bar" title="${b.size} of ${b.cap} dots"><i style="width:${Math.min(100, (100 * b.size) / b.cap)}%"></i><span>${KIND_GLYPH[b.kind]} ${lone ? `${b.size} → ${t.fights}` : `${b.size}/${b.cap}`}</span></span>
        <small>${KIND_NAME[b.kind]}${pips(b)}${t.vetNext ? '<span class="soon">★ next win</span>' : ''}</small>
      </span>
      ${loss}
    </button>`;
  };

  const restRow = (b: Brood, i: number) => {
    const price = healHere(run, b, n.id);
    return `<div class="bp-rest">
      <span class="portrait" data-creature="${i}"></span>
      <span class="who"><b>${esc(b.name)}</b><small>✚ rests ${b.wounded === 1 ? '1 battle' : `${b.wounded} battles`}</small></span>
      ${price ? `<button class="small" data-heal="${b.id}">Heal <span class="cost">${price}</span></button>` : ''}
    </div>`;
  };

  const draw = () => {
    const fits = run.broods.filter(fit);
    const hurt = run.broods.filter((b) => !fit(b));
    const idx = (b: Brood) => run.broods.indexOf(b);
    const militia = `<div class="bp-tile on militia">
        <span class="check" aria-hidden="true"></span>
        <span class="portrait glyph">${KIND_GLYPH[MILITIA.kind]}</span>
        <span class="who"><b>Militia</b><small>${MILITIA.count} ${KIND_NAME[MILITIA.kind]} · no brood at risk</small></span>
      </div>`;
    panel.classList.remove('wide');
    panel.innerHTML = `
      <div class="nc-head">
        <button class="icon close" data-a="close" aria-label="Close">✕</button>
        <h3>${lone ? 'Pick your lone wolf' : 'Field your broods'}<button class="icon info" data-a="rules" aria-label="How fielding works" aria-expanded="false">ⓘ</button></h3>
      </div>
      <div class="nc-body">
        <div class="facing"><span class="hint">vs</span>${rivalStrip(foes, true, '', true)}</div>
        <ul class="field-rules" hidden>${fieldRules(run).map((l) => `<li>${l}</li>`).join('')}</ul>
        <div class="bp-army" aria-live="polite"></div>
        <div class="bp-tiles${lone ? ' lone' : ''}">${fits.length ? fits.map((b) => fitTile(b, idx(b))).join('') : militia}</div>
        ${hurt.length ? `<div class="bp-resting">${hurt.map((b) => restRow(b, idx(b))).join('')}</div>` : ''}
      </div>
      <div class="nc-foot bp-foot">
        <p class="bp-retry"></p>
        <div class="row">
          <button data-a="back">Back</button>
          <button class="primary grow1" data-a="fight"></button>
        </div>
      </div>`;
    mountCreatures(panel.querySelector('.facing')!, foes.map((r) => r.creature), 56);
    for (const sel of ['.bp-tiles', '.bp-resting']) {
      const root = panel.querySelector(sel);
      if (root) mountCreatures(root, run.broods.map((b) => broodCreature(run, b)), 44);
    }
    onRival(panel, (i) => showRival(panel, run, n, foes, i, { back: draw, close: h.close }));
    panel.querySelector('[data-a=close]')!.addEventListener('click', h.close);
    panel.querySelector('[data-a=back]')!.addEventListener('click', h.back);
    const rulesBtn = panel.querySelector<HTMLButtonElement>('[data-a=rules]')!;
    const rulesEl = panel.querySelector<HTMLElement>('.field-rules')!;
    const showRules = () => {
      rulesEl.hidden = !rules;
      rulesBtn.setAttribute('aria-expanded', String(rules));
      rulesBtn.classList.toggle('on', rules);
    };
    showRules();
    rulesBtn.addEventListener('click', () => {
      rules = !rules;
      showRules();
    });
    panel.querySelectorAll<HTMLButtonElement>('.bp-tile[data-b]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.b);
        const was = picked.length;
        picked = togglePick(run, picked, id);
        if (picked.length > was || picked.includes(id)) sfx.mapSelect();
        else sfx.mapHover();
        refresh();
      }),
    );
    panel.querySelectorAll<HTMLButtonElement>('[data-heal]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.heal);
        if (!heal(run, id)) return;
        sfx.broodHealed();
        // A healed brood joins the pick if there's room: you healed it to field it.
        if (picked.length < max) picked.push(id);
        h.healed();
        draw();
      }),
    );
    panel.querySelector('[data-a=fight]')!.addEventListener('click', () => h.fight([...picked]));
    refresh();
  };

  /** Selection, the army meter and the Fight button, without rebuilding the portraits. */
  const refresh = () => {
    panel.querySelectorAll<HTMLButtonElement>('.bp-tile[data-b]').forEach((btn) => {
      const on = picked.includes(Number(btn.dataset.b));
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    const a = armyMeter(run, picked);
    const army = panel.querySelector<HTMLElement>('.bp-army')!;
    army.classList.toggle('boost', a.bonus > 0);
    army.innerHTML = `
      <span class="lbl">Army <b>${a.dots}</b></span>
      <span class="bar"><i style="width:${(a.fill * 100).toFixed(1)}%"></i><em style="left:${(a.mark * 100).toFixed(1)}%"></em></span>
      <span class="spd">${a.bonus > 0 ? `+${a.bonus}%` : '+0%'} spawn</span>`;
    const f = fightLabel(run, n.id, picked.length);
    const fight = panel.querySelector<HTMLButtonElement>('[data-a=fight]')!;
    fight.textContent = f.label;
    fight.disabled = !f.enabled;
    const r = retryLine(run, n.id);
    const line = panel.querySelector<HTMLElement>('.bp-retry')!;
    line.textContent = r.text;
    line.classList.toggle('urgent', r.urgent);
  };

  draw();
}
