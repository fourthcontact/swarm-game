/** The camp (#76): broods, unlocks and the run's rewards, in a tabbed modal over the run map. */

import { growPreview, healable, unlockFor, waitsOn, woundedCount } from '../campcosts';
import type { AudioEngine } from '../../audio/engine';
import { mountCreatures } from '../../art/creature';
import { trophyOf } from '../../campaign/warlords';
import { REWARDS_EMPTY, campWarning } from '../../campaign/text';
import { broodCreature, broodTemper } from '../../campaign/character';
import {
  grow,
  heal,
  wayOn,
  unlock,
  unlockCost,
  unlocked,
  type RunState,
} from '../../campaign/run';
import { REWARD, STRAIN_SLOTS, rewardText } from '../../campaign/rewards';
import {
  COST,
  KIND_NAME,
  MAX_ROSTER,
  UNLOCKS,
  veteran,
  type Brood,
  type Unlock,
} from '../../campaign/broods';
import { NestType } from '../../sim/constants';
import { el, esc } from '../common/dom';
import { countUp } from '../common/countUp';
import { isMobile } from '../common/mobile';
import { KIND_GLYPH } from './text';

const UNLOCK_CARD: Record<string, { name: string; gives: string; power: string }> = {
  [NestType.Forge]: { name: 'Forge', gives: 'Spawns Shields', power: 'Fortify' },
  [NestType.Spire]: { name: 'Spire', gives: 'Spawns Spears', power: 'Barrage' },
  [NestType.Swift]: { name: 'Den', gives: 'Spawns Raiders', power: 'Blink' },
  [NestType.Bastion]: { name: 'Bastion', gives: 'A turret nest', power: 'Lockdown' },
  nova: { name: 'Nova', gives: 'A power, not a nest', power: 'Nova shockwave' },
};

/** Inline symbols for the unlock cards: nest shapes, and a burst for Nova. */
function unlockIcon(u: Unlock): string {
  const path =
    u === NestType.Forge
      ? '<rect x="7" y="7" width="18" height="18" rx="2"/>'
      : u === NestType.Spire
        ? '<path d="M16 5 L27 26 L5 26 Z"/>'
        : u === NestType.Swift
          ? '<path d="M16 4 L28 16 L16 28 L4 16 Z"/>'
          : u === NestType.Bastion
            ? '<path d="M16 4 L27 10 L27 22 L16 28 L5 22 L5 10 Z"/><path d="M16 11 L16 21 M11 16 L21 16"/>'
            : '<circle cx="16" cy="16" r="4"/><path d="M16 3 V8 M16 24 V29 M3 16 H8 M24 16 H29 M7 7 L10.5 10.5 M21.5 21.5 L25 25 M25 7 L21.5 10.5 M10.5 21.5 L7 25"/>';
  return `<svg viewBox="0 0 32 32" width="34" height="34" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${path}</svg>`;
}

/**
 * A camp size bar that can preview Cap +COST.growBy (#296): the fill shrinks against the new
 * cap and the added room shows as a ghost segment.
 */
function sizeBar(b: Brood): string {
  const g = growPreview(b);
  const fill = Math.min(100, (100 * b.size) / b.cap);
  return `<div class="size-bar grow" title="${b.size} of ${b.cap} dots" style="--fill:${fill.toFixed(1)}%;--pfill:${g.sizePct.toFixed(1)}%;--pcap:${g.capPct.toFixed(1)}%">
    <i></i><em class="room"></em><span class="now">${b.size}/${b.cap}</span><span class="peek">${b.size}/${b.cap} → ${g.next}</span></div>`;
}

/** ✚n wounded broods, lit when you can afford to heal one (#296). Empty when none are wounded. */
export function woundBadge(run: RunState): string {
  const n = woundedCount(run);
  if (!n) return '';
  const can = healable(run) > 0;
  return `<i class="wound-badge${can ? ' can' : ''}" title="${n} wounded${can ? ': you can heal at the camp' : ''}">✚${n}</i>`;
}

export type CampTab = 'broods' | 'unlocks' | 'rewards';
const CAMP_TABS: { id: CampTab; label: string; icon: string }[] = [
  { id: 'broods', label: 'Broods', icon: '●' },
  { id: 'unlocks', label: 'Unlocks', icon: '⬡' },
  { id: 'rewards', label: 'Rewards', icon: '✦' },
];

/**
 * The camp: a tabbed modal of brood character cards (portraits from #72),
 * unlock cards and the run's rewards. Buying goes through run.ts and saves.
 */
/** The camp's element, and a way to switch its tab from outside (the tour) without rebuilding it. */
export type CampEl = HTMLDivElement & { show: (t: CampTab) => void };

export function campModal(run: RunState, sfx: AudioEngine, h: { save: () => void; close: () => void; changed: () => void }, first: CampTab = 'broods'): CampEl {
  let tab: CampTab = first;
  const m = el(`
    <div class="camp" role="dialog" aria-label="Camp">
      <div class="card camp-card">
        <header>
          <h3>Camp</h3>
          <span class="camp-biomass"><b>${run.biomass}</b> biomass</span>
          <button class="icon close" data-a="close" aria-label="Close">✕</button>
          <p class="camp-warn" hidden></p>
        </header>
        <nav class="camp-tabs" role="tablist"></nav>
        <div class="camp-body"></div>
      </div>
    </div>`);
  const nav = m.querySelector('.camp-tabs') as HTMLElement;
  const body = m.querySelector('.camp-body') as HTMLElement;
  const shown = m.querySelector('.camp-biomass b') as HTMLElement;
  // Cornered (#253): a retry is the only way on, so spending its price ends the run.
  const warn = m.querySelector('.camp-warn') as HTMLElement;
  const warnReserve = () => {
    const keep = wayOn(run).reserve;
    warn.hidden = keep === 0;
    warn.innerHTML = keep ? campWarning(keep) : '';
  };
  warnReserve();
  m.querySelector('[data-a=close]')!.addEventListener('click', h.close);
  // Tapping off the card closes it.
  m.addEventListener('pointerdown', (e) => {
    if (e.target === m) h.close();
  });

  let pulsed = false;
  /** The touch purchase waiting for its second tap (#296). */
  let armed: string | null = null;
  const disarm = () => {
    armed = null;
    body.querySelectorAll('.armed').forEach((b) => b.classList.remove('armed'));
    body.querySelectorAll('.peek-grow, .peek-heal').forEach((c) => c.classList.remove('peek-grow', 'peek-heal'));
  };
  // A tap anywhere but the armed button drops the preview.
  body.addEventListener('pointerdown', (e) => {
    if (armed && !(e.target as Element).closest?.(`[data-act="${armed}"]`)) disarm();
  });

  let tween = () => {};
  const spent = (from: number) => {
    const to = run.biomass;
    warnReserve();
    const float = el(`<span class="spent">−${from - to}</span>`);
    shown.parentElement!.append(float);
    float.addEventListener('animationend', () => float.remove());
    // A second purchase mid-count starts from where the first one ends.
    tween();
    tween = countUp(shown, from, to);
  };

  const price = (cost: number, label: string, act: string) =>
    `<button data-act="${act}" ${run.biomass >= cost ? '' : 'disabled'}>${label} <span class="cost">${cost}</span></button>`;

  /**
   * A brood whose nest type isn't unlocked (#134): your nests make Swarmers for it. A chip
   * that opens the Unlocks tab, instead of a sentence (#296).
   */
  const lockChip = (b: Brood) => {
    const u = waitsOn(run, b);
    if (u === null) return '';
    const name = UNLOCK_CARD[u].name;
    return `<button class="chip lock" data-goto="unlocks" title="Your nests make Swarmers until you unlock ${name}s">🔒 ${name}</button>`;
  };

  const broodsTab = () => {
    const card = (b: Brood, i: number) => {
      const { word } = broodTemper(run, b);
      const slots = Array.from({ length: STRAIN_SLOTS }, (_, k) => {
        const r = REWARD[b.strains[k]];
        return r ? `<li class="strain-slot on" title="${esc(r.text)}"><b>✦ ${esc(r.name)}</b><small>${esc(r.text)}</small></li>` : '<li class="strain-slot">✦ empty strain slot</li>';
      }).join('');
      return `<article class="brood-card${b.wounded ? ' hurt' : ''}${veteran(b) ? ' vet' : ''}" data-card="${b.id}">
        <div class="portrait" data-creature="${i}"></div>
        ${veteran(b) ? '<span class="badge vet" title="Veteran: its dots start tougher">★</span>' : ''}
        <span class="temper">${word}</span>
        <h4>${esc(b.name)}</h4>
        <p class="kind"><span class="glyph">${KIND_GLYPH[b.kind]}</span> ${KIND_NAME[b.kind]} · ${b.wins} win${b.wins === 1 ? '' : 's'}</p>
        ${sizeBar(b)}
        <p class="state">${b.wounded ? `<span class="now">✚ sits out ${b.wounded} battle${b.wounded > 1 ? 's' : ''}</span><span class="peek">Ready to fight</span>` : 'Ready to fight'}</p>
        ${lockChip(b)}
        <ul class="strains">${slots}</ul>
        <div class="actions">
          ${b.wounded ? price(COST.heal, 'Heal', `heal:${b.id}`) : ''}
          ${price(COST.grow(b), `Cap +${COST.growBy}`, `grow:${b.id}`)}
        </div>
      </article>`;
    };
    body.innerHTML = `<div class="brood-cards">${run.broods.map(card).join('')}</div>
      <p class="roster">${run.broods.length} / ${MAX_ROSTER} broods</p>`;
    mountCreatures(body, run.broods.map((b) => broodCreature(run, b)), 112);
    const row = body.querySelector('.brood-cards') as HTMLElement;
    // A mouse wheel scrolls the row sideways.
    row.addEventListener(
      'wheel',
      (e) => {
        if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
        e.preventDefault();
        row.scrollLeft += e.deltaY;
      },
      { passive: false },
    );
  };

  const unlocksTab = () => {
    const card = (u: Unlock) => {
      const d = UNLOCK_CARD[u];
      const own = unlocked(run, u);
      // Which of your broods it's for (#296): until it's unlocked, your nests make Swarmers for them.
      const mine = unlockFor(run, u);
      const powers = mine.length
        ? `<span class="powers">${mine.map((b) => `<i title="${own ? '' : 'Spawns Swarmers until unlocked'}">${KIND_GLYPH[b.kind]} ${esc(b.name)}</i>`).join('')}</span>`
        : '';
      return `<article class="unlock-card${own ? ' on' : ''}${mine.length && !own ? ' wanted' : ''}">
        <span class="icon-art">${unlockIcon(u)}</span>
        <div class="who"><b>${d.name}</b><small>${d.gives}</small><small>⚡ ${d.power}</small>${powers}</div>
        ${own ? '<span class="state">Unlocked</span>' : price(unlockCost(run, u), 'Unlock', `unlock:${u}`)}
      </article>`;
    };
    body.innerHTML = `<div class="unlock-cards">${UNLOCKS.map(card).join('')}</div>`;
  };

  const rewardsTab = () => {
    body.innerHTML = run.perks.length
      ? `<div class="unlock-cards">${run.perks
          .map((p) => {
            const r = REWARD[p] ?? trophyOf(p);
            return `<article class="unlock-card on"><span class="icon-art reward">✦</span><div class="who"><b>${esc(r?.name ?? p)}</b><small>${esc(r ? rewardText(r) : '')}</small></div></article>`;
          })
          .join('')}</div>`
      : `<p class="hint">${REWARDS_EMPTY}</p>`;
  };

  const draw = () => {
    // A redraw replaces the buttons, so a touch preview from before it no longer counts as the first tap.
    armed = null;
    nav.innerHTML = CAMP_TABS.map(
      (t) => `<button role="tab" aria-selected="${t.id === tab}" class="${t.id === tab ? 'on' : ''}" data-tab="${t.id}"><span>${t.icon}</span> ${t.label}${t.id === 'broods' ? woundBadge(run) : ''}</button>`,
    ).join('');
    nav.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) =>
      b.addEventListener('click', () => {
        if (b.dataset.tab === tab) return;
        tab = b.dataset.tab as CampTab;
        sfx.mapHover();
        draw();
      }),
    );
    const keep = (body.querySelector('.brood-cards') as HTMLElement | null)?.scrollLeft ?? 0;
    if (tab === 'broods') broodsTab();
    else if (tab === 'unlocks') unlocksTab();
    else rewardsTab();
    const row = body.querySelector('.brood-cards') as HTMLElement | null;
    if (row) row.scrollLeft = keep;
    body.querySelectorAll<HTMLButtonElement>('[data-goto]').forEach((b) =>
      b.addEventListener('click', () => {
        tab = b.dataset.goto as CampTab;
        sfx.mapHover();
        draw();
      }),
    );
    // Heal pulses once when the camp opens with a heal you can afford (#296).
    if (!pulsed && tab === 'broods') {
      pulsed = true;
      if (healable(run) > 0) body.querySelectorAll('[data-act^="heal:"]:not(:disabled)').forEach((b) => b.classList.add('pulse'));
    }
    body.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((btn) => {
      const [kind] = btn.dataset.act!.split(':');
      const peek = kind === 'grow' ? 'peek-grow' : kind === 'heal' ? 'peek-heal' : '';
      const card = btn.closest('.brood-card');
      // What the button buys, shown on the card while you point at it (#296).
      if (peek && card) {
        const on = () => card.classList.add(peek);
        const off = () => armed !== btn.dataset.act && card.classList.remove(peek);
        btn.addEventListener('pointerenter', on);
        btn.addEventListener('focus', on);
        btn.addEventListener('pointerleave', off);
        btn.addEventListener('blur', off);
      }
      btn.addEventListener('click', () => {
        // On touch there's no hover: the first tap previews, the second buys.
        if (peek && card && isMobile() && armed !== btn.dataset.act) {
          disarm();
          armed = btn.dataset.act!;
          btn.classList.add('armed');
          card.classList.add(peek);
          sfx.mapHover();
          return;
        }
        disarm();
        const [act, arg] = btn.dataset.act!.split(':');
        const from = run.biomass;
        const done =
          act === 'heal' ? heal(run, Number(arg)) : act === 'grow' ? grow(run, Number(arg)) : unlock(run, arg === 'nova' ? 'nova' : Number(arg));
        if (!done) return;
        if (act === 'heal') sfx.broodHealed();
        else if (act === 'grow') sfx.broodGrown();
        else sfx.biomassSpent();
        h.save();
        h.changed();
        spent(from);
        draw();
        if (act !== 'unlock') body.querySelector(`[data-card="${arg}"]`)?.classList.add(act === 'heal' ? 'healed' : 'grown');
      });
    });
  };
  draw();
  return Object.assign(m, {
    show: (t: CampTab) => {
      if (t === tab) return;
      tab = t;
      draw();
    },
  });
}
