/**
 * The reward and recruit picks (#297), shown after a won battle. Reward cards
 * read at a glance: gains and drawbacks as chips, where the reward goes as brood
 * or power chips, each in the same place on every card so three can be compared
 * side by side. A recruit swap takes two clicks, and the first shows what would
 * leave the run. Moved here from campaign.ts.
 */

import type { AudioEngine } from '../audio/engine';
import { mountCreatures } from '../art/creature';
import { KIND_NAME, KIND_ONE, MAX_ROSTER, type Brood } from '../campaign/broods';
import { broodCreature } from '../campaign/character';
import { FAMILY_LABEL, POWER_LABEL, REWARD, STRAIN_SLOTS, type Family, type Reward } from '../campaign/rewards';
import { rerollCost, rerollOffer, skipRecruit, skipReward, strainHomes, takeRecruit, takeReward, type RunState } from '../campaign/run';
import { KIND_GLYPH, strainText } from './campaign';
import { RUN_SCREEN } from './cover';
import { el, esc } from './dom';
import { effectParts, recruitLoss, rewardWhere, type EffectParts } from './rewardlook';

// ---- shared bits ------------------------------------------------------------

const TIER_LABEL = { common: 'Common', uncommon: 'Uncommon', rare: 'Rare' } as const;

/** Each family's mark in a reward card's corner (#109); a strain shows its unit kind. */
const FAMILY_MARK: Record<Family, string> = { strain: '✦', power: '⚡', perk: '◎', pact: '⛓' };

const still = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;
/**
 * Run `f` after `ms` (now with reduced motion), but only if `root` is still on screen: another
 * screen may have replaced the pick in the meantime (#297 review), and `f` would pull it back.
 */
const later = (root: Element, ms: number, f: () => void): void => {
  if (still()) f();
  else window.setTimeout(() => root.isConnected && f(), ms);
};

/** A reward's emblem: a strain's unit kind, a variant's power, else the family mark. */
function emblem(r: Reward): string {
  const mark = r.kind !== undefined ? `${KIND_GLYPH[r.kind]}<i>${KIND_NAME[r.kind]}</i>` : r.power ? `${FAMILY_MARK.power}<i>${POWER_LABEL[r.power]}</i>` : FAMILY_MARK[r.family];
  // The glyphs are decoration; the family and kind are read out from the hidden label.
  const say = `${FAMILY_LABEL[r.family]}${r.kind !== undefined ? ` for ${KIND_NAME[r.kind]}` : ''}`;
  return `<span class="emblem" aria-hidden="true">${mark}</span><span class="sr-only">${say}:</span>`;
}

function chips(p: EffectParts): string {
  const c = [...p.up.map((t) => `<span class="fx up">${esc(t)}</span>`), ...p.down.map((t) => `<span class="fx down">${esc(t)}</span>`)];
  return `${c.length ? `<span class="fxs">${c.join('')}</span>` : ''}${p.rest ? `<span class="rest">${esc(p.rest)}</span>` : ''}`;
}

const pips = (b: Brood) =>
  Array.from({ length: STRAIN_SLOTS }, (_, k) => `<i class="${b.strains[k] ? 'on' : ''}" title="${b.strains[k] ? esc(REWARD[b.strains[k]]?.name ?? '') : 'empty strain slot'}"></i>`).join('');

/** Where a reward goes, as chips. */
function whereChips(run: RunState, r: Reward): string {
  const w = rewardWhere(run, r);
  let inner: string;
  if (w.to === 'broods') {
    inner = w.homes.length
      ? w.homes
          .map(({ brood: b, full }) => `<span class="to${full ? ' full' : ''}" title="${full ? 'Full: replaces one of its strains' : `${b.strains.length}/${STRAIN_SLOTS} strains`}">${KIND_GLYPH[b.kind]} ${esc(b.name)} <span class="pips">${pips(b)}</span></span>`)
          .join('')
      : `<span class="to none">No ${KIND_ONE[r.kind!]} brood</span>`;
  } else if (w.to === 'power') {
    inner = `<span class="to">⚡ ${POWER_LABEL[w.power]}</span>${w.replaces ? `<span class="to gone" title="Replaces ${esc(REWARD[w.replaces].name)}">${esc(REWARD[w.replaces].name)}</span>` : ''}`;
  } else inner = `<span class="to">Whole run</span>`;
  return `<span class="where">${inner}</span>`;
}

/** A reward card: emblem, name and tier, then effect chips, then where it goes. A strain no brood can take is disabled. */
function rewardCard(run: RunState, r: Reward, i: number, deal: boolean): string {
  const homeless = r.family === 'strain' && !strainHomes(run, r.id).length;
  return `<button class="reward ${r.tier} fam-${r.family}${deal ? ' deal' : ''}" style="--i:${i}" data-r="${r.id}"${homeless ? ' disabled' : ''}>
    <span class="head">${emblem(r)}<span class="title"><span class="tier">${TIER_LABEL[r.tier]}</span><b>${r.name}</b></span></span>
    ${chips(effectParts(r))}
    ${whereChips(run, r)}
  </button>`;
}

const sizeBar = (b: Brood) =>
  `<span class="size-bar" title="${b.size} of ${b.cap} dots"><i style="width:${Math.min(100, (100 * b.size) / b.cap)}%"></i><span>${b.size}/${b.cap}</span></span>`;

// ---- recruit pick -----------------------------------------------------------

/** After a won rescue with the roster full (#134): swap the rescued brood for one of yours, or let it go. */
export function recruitPick(run: RunState, sfx: AudioEngine, h: { done: () => void; save: () => void }): HTMLDivElement {
  const m = el(`<div class="${RUN_SCREEN}"><div class="card hub reward-card recruit-card"></div></div>`);
  const card = m.firstElementChild as HTMLElement;
  const r = run.recruit!;
  let armed = -1;
  let busy = false;

  const lossChips = (b: Brood) => {
    const l = recruitLoss(run, b);
    const c = [
      ...l.strains.map((s) => `<span class="lost">✦ ${esc(s)}</span>`),
      l.wins ? `<span class="lost">${l.wins} win${l.wins === 1 ? '' : 's'}</span>` : '',
    ].join('');
    return c ? `<span class="loss">${c}</span>` : '';
  };
  const rows = run.broods
    .map(
      (b, i) => `<button class="brood-pick rich swap${lossChips(b) ? ' has-loss' : ''}" data-b="${b.id}">
        <span class="portrait" data-creature="${i + 1}"></span>
        <span class="who">
          <b>${KIND_GLYPH[b.kind]} ${esc(b.name)}</b>
          ${sizeBar(b)}
          <small><span class="pips">${pips(b)}</span>${strainText(b, '') || 'No strains'}</small>
          ${lossChips(b)}
        </span>
        <span class="flags">${run.fielded.includes(b.id) ? '<span class="flag">fielded</span>' : ''}${b.wounded ? '<span class="flag hurt">wounded</span>' : ''}<span class="act">Swap</span></span>
      </button>`,
    )
    .join('');
  card.innerHTML = `
    <div class="eyebrow">${esc(run.seedText)} · turn ${run.turn}</div>
    <h2>A brood wants to join</h2>
    <div class="recruit-new deal">
      <span class="portrait" data-creature="0"></span>
      <span class="who"><b>${KIND_GLYPH[r.kind]} ${esc(r.name)}</b>${sizeBar(r)}<small>${KIND_NAME[r.kind]}</small></span>
      <span class="flag full">Roster full · ${run.broods.length}/${MAX_ROSTER}</span>
    </div>
    <div class="brood-list">${rows}</div>
    <div class="row end"><button data-a="skip">Let it go</button></div>`;
  mountCreatures(card, [broodCreature(run, r), ...run.broods.map((b) => broodCreature(run, b))], 48);

  const arm = (id: number) => {
    armed = id;
    card.querySelectorAll<HTMLElement>('[data-b]').forEach((row) => {
      const on = Number(row.dataset.b) === id;
      row.classList.toggle('armed', on);
      row.querySelector('.act')!.textContent = on ? 'Confirm swap' : 'Swap';
    });
  };
  // The first click arms a row and shows what leaves with it; a second click on it swaps.
  // A click anywhere else clears it. In place, since browser dialogs are blocked in some webviews.
  card.addEventListener('click', (e) => {
    if (busy) return;
    const row = (e.target as Element).closest<HTMLElement>('[data-b]');
    if (!row) {
      if (armed >= 0 && !(e.target as Element).closest('[data-a]')) arm(-1);
      return;
    }
    const id = Number(row.dataset.b);
    if (armed !== id) {
      sfx.mapHover();
      return arm(id);
    }
    // Swap and save now; only the row fading out waits.
    if (!takeRecruit(run, id)) return arm(-1);
    busy = true;
    h.save();
    row.classList.add('leaving');
    sfx.mapSelect();
    later(m, 260, h.done);
  });
  card.querySelector('[data-a=skip]')!.addEventListener('click', () => {
    if (busy) return;
    skipRecruit(run);
    sfx.mapSelect();
    h.save();
    h.done();
  });
  sfx.recruitArrives();
  return m;
}

// ---- reward pick ------------------------------------------------------------

/** After a won battle: pick 1 of 3 rewards, reroll for biomass, or skip. */
export function rewardPick(run: RunState, sfx: AudioEngine, h: { done: () => void; save: () => void }): HTMLDivElement {
  const m = el(`<div class="${RUN_SCREEN}"><div class="card hub reward-card"></div></div>`);
  const card = m.firstElementChild as HTMLElement;
  let busy = false;
  /** A reward is taken: sound and save now, then back to the map after `hold` ms. */
  const finish = (r: Reward, hold = 0) => {
    busy = true;
    if (r.family === 'pact') sfx.pactTaken();
    else sfx.rewardPick(r.tier);
    h.save();
    if (hold) later(m, hold, h.done);
    else h.done();
  };

  /** The offer; dealt in with the card sound when it's new, still when you come Back to it. */
  const offer = (deal = true) => {
    busy = false;
    const ids = run.offer?.ids ?? [];
    const cost = rerollCost(run);
    card.classList.add('wide');
    card.innerHTML = `
      <div class="eyebrow">${esc(run.seedText)} · turn ${run.turn}<span class="bio">${run.biomass} biomass</span></div>
      <h2>Choose a reward</h2>
      <div class="rewards">${ids.map((id, i) => rewardCard(run, REWARD[id], i, deal)).join('')}</div>
      <div class="row">
        <button data-a="skip">Take nothing</button>
        <button class="grow1" data-a="reroll" ${run.biomass >= cost ? '' : 'disabled'}>Reroll · ${cost} biomass</button>
      </div>`;
    const list = card.querySelector<HTMLElement>('.rewards')!;
    card.querySelectorAll<HTMLButtonElement>('[data-r]').forEach((b) =>
      b.addEventListener('click', () => {
        if (busy) return;
        const r = REWARD[b.dataset.r!];
        // A strain with one possible brood needs no "which brood?" step: the card already names it.
        const homes = r.family === 'strain' ? strainHomes(run, r.id) : [];
        if (homes.length === 1 && homes[0].full) return pickBrood(r, homes[0].brood, true);
        if (r.family === 'strain' && homes.length !== 1) return pickBrood(r);
        if (!takeReward(run, r.id, homes[0]?.brood.id)) return;
        // The pick lifts and the others dim for a moment before the map comes back.
        b.classList.add('picked');
        list.classList.add('chosen');
        finish(r, 350);
      }),
    );
    card.querySelector('[data-a=skip]')!.addEventListener('click', () => {
      if (busy) return;
      skipReward(run);
      sfx.mapSelect();
      h.save();
      h.done();
    });
    card.querySelector('[data-a=reroll]')!.addEventListener('click', () => {
      if (busy || !rerollOffer(run)) return;
      busy = true;
      sfx.rerollOffer();
      h.save();
      list.classList.add('out');
      later(m, 160, () => {
        offer();
        sfx.cardsRevealed();
      });
    });
  };

  /**
   * A strain: which brood of its kind gets it (#109: portraits, pips, tags), and, if that brood is full, what it gives up.
   * `solo`: the full brood was the only home (#297), so Back returns to the offer.
   */
  const pickBrood = (r: Reward, full: Brood | null = null, solo = false) => {
    sfx.mapHover();
    card.classList.remove('wide');
    const kind = KIND_NAME[r.kind!];
    const one = KIND_ONE[r.kind!];
    const back = `<div class="row end"><button data-a="back">Back</button></div>`;
    if (full) {
      // Old and new side by side: the new strain, and the ones it could replace.
      const olds = full.strains
        .map(
          (s) => `<button class="brood-pick" data-replace="${s}">
            <span class="glyph">✦</span>
            <span class="who"><b>Give up ${esc(REWARD[s]?.name ?? s)}</b><small>${esc(REWARD[s]?.text ?? '')}</small></span>
          </button>`,
        )
        .join('');
      card.innerHTML = `
        <div class="eyebrow">${r.name} · ${one} strain</div>
        <h2>${esc(full.name)} has no room for ${r.name}</h2>
        <p class="hint">A brood carries ${STRAIN_SLOTS} strains. Give one up for ${r.name}.</p>
        <div class="strain-compare">
          <div class="reward ${r.tier} fam-strain new">
            <span class="head">${emblem(r)}<span class="title"><span class="tier">New</span><b>${r.name}</b></span></span>
            ${chips(effectParts(r))}
          </div>
          <div class="olds">${olds}</div>
        </div>
        ${back}`;
    } else {
      const homes = strainHomes(run, r.id);
      const rows = homes
        .map(
          ({ brood: b, full: f, fielded }, i) => `<button class="brood-pick rich${f ? ' full' : ''}" data-b="${b.id}">
            <span class="portrait" data-creature="${i}"></span>
            <span class="who">
              <b>${esc(b.name)}</b>
              ${sizeBar(b)}
              <small><span class="pips">${pips(b)}</span>${strainText(b, '') || 'No strains yet'}</small>
            </span>
            <span class="flags">${fielded ? '<span class="flag">fielded</span>' : ''}${b.wounded ? '<span class="flag hurt">wounded</span>' : ''}${f ? '<span class="flag full">full: you\'ll replace one</span>' : ''}</span>
          </button>`,
        )
        .join('');
      card.innerHTML = `
        <div class="eyebrow">${r.name} · ${one} strain</div>
        <h2>Give ${r.name} to which ${one} brood?</h2>
        <p class="hint">${r.text}. It changes all the ${kind} you spawn in battles that brood fights.</p>
        <div class="brood-list">${rows}</div>
        ${back}`;
      mountCreatures(card, homes.map((h) => broodCreature(run, h.brood)), 48);
    }
    card.querySelector('[data-a=back]')!.addEventListener('click', () => (full && !solo ? pickBrood(r) : offer(false)));
    card.querySelectorAll<HTMLButtonElement>('[data-b]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const b = run.broods.find((o) => o.id === Number(btn.dataset.b))!;
        if (b.strains.length >= STRAIN_SLOTS) return pickBrood(r, b);
        if (takeReward(run, r.id, b.id)) finish(r);
      }),
    );
    card.querySelectorAll<HTMLButtonElement>('[data-replace]').forEach((btn) =>
      btn.addEventListener('click', () => {
        if (takeReward(run, r.id, full!.id, btn.dataset.replace)) finish(r);
      }),
    );
  };

  offer();
  sfx.cardsRevealed();
  return m;
}
