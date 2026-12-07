/**
 * The HUD's selection and nest cards: what's selected, the type chips, the
 * counter wheel, and the card for a hovered (or, on touch, selected) nest.
 * Split out of hud.ts in #336.
 */
import { hex, type GameView } from '../../game/view';
import { MAX_LEVEL, NEST_BLURB, NEST_NAMES, UPGRADE_COST } from '../../sim/index';
import type { Nest, World } from '../../sim/world';
import { esc } from '../common/dom';
import { setHtml, setStyle, setText } from '../common/patch';
import { ALLY_MARK, sideOf } from './teams';

/** Small icons matching the in-game unit shapes, for the type chips. */
export const KIND_ICON = [
  '<svg viewBox="-9 -9 18 18"><rect x="-7" y="-6" width="6" height="6"/><rect x="1" y="-7" width="6" height="6"/><rect x="-3" y="1" width="6" height="6"/></svg>',
  '<svg viewBox="-9 -9 18 18"><rect x="-6" y="-6" width="12" height="12" class="hollow"/></svg>',
  '<svg viewBox="-9 -9 18 18"><polygon points="0,-8 3,0 0,8 -3,0"/></svg>',
  '<svg viewBox="-9 -9 18 18"><polygon points="7,0 -6,-6 -3,0 -6,6"/></svg>',
];

/** What each level adds (index = level). */
const LEVEL_PERKS = ['', '', '×1.5 spawns, a turret, faster recovery', '×2 spawns, veteran units (+35% HP), stronger nest power'];

// What beats what, phrased for your own group and for an enemy group.
const OWN_TIPS = [
  'Swarmers overrun Spears · Shields stop them',
  'Shields stop Swarmers · Spears pierce them',
  'Spears pierce Shields · keep away from Swarmers',
  'Raiders steal nests · avoid fights',
];
const ENEMY_TIPS = [
  'Enemy Swarmers: answer with Shields',
  'Enemy Shields: answer with Spears',
  'Enemy Spears: answer with Swarmers',
  'Enemy Raiders: guard your nests',
];
/** The wheel's caption with nothing to light. */
export const WHEEL_CAPTION = 'Spear › Shield › Swarm';

/** The selection line: how many dots and nests, and what a right-click does. */
export function selectionHtml(nUnits: number, nNests: number): string {
  const parts: string[] = [];
  if (nUnits) parts.push(`<b>${nUnits}</b> dots`);
  if (nNests) parts.push(`<b>${nNests}</b> nest${nNests > 1 ? 's' : ''}`);
  return parts.length ? parts.join(' · ') + `<small>${nUnits ? 'right-click to send' : 'right-click to set rally'}</small>` : '<small>Drag to select your dots</small>';
}

/**
 * The counter wheel for a group's mix: the kinds that make up a fifth of it
 * or more light up, and the caption speaks to the largest (the first on a tie).
 */
export function counterFocus(mix: { counts: readonly number[]; enemy: boolean } | null): { on: Set<number>; caption: string } {
  const total = mix ? mix.counts.reduce((a, b) => a + b, 0) : 0;
  const on = new Set<number>();
  if (mix && total > 0) mix.counts.forEach((c, k) => c / total >= 0.2 && on.add(k));
  if (!mix || on.size === 0) return { on, caption: WHEEL_CAPTION };
  let k = 0;
  mix.counts.forEach((c, i) => c > mix.counts[k] && (k = i));
  return { on, caption: (mix.enemy ? ENEMY_TIPS : OWN_TIPS)[k] };
}

/** A card for a faction's dots, for a spectator who taps them (#183). */
export function ownerCardHtml(w: World, owner: number, count: number, name: string): string {
  return `<b style="color:${hex(owner)}">${esc(name)}</b><br><small>${count} dots here · ${w.unitCount[owner]} in all · ⬡${w.nests.filter((n) => n.owner === owner).length}</small>`;
}

/**
 * A nest's card. Touch gets the compact one (no hover, so it shows for the
 * selected nest); the desktop one says what the nest does and what its next
 * level adds. In a team match (#74) the owner reads as ally or enemy.
 */
export function nestCardHtml(w: World, human: number, hn: Nest, mobile: boolean, team: boolean, names: (f: number) => string): string {
  const color = hn.owner >= 0 ? hex(hn.owner) : '#8a90a6';
  if (mobile) {
    const next = hn.owner === human && hn.level < MAX_LEVEL ? `<br><small>Upgrade: ${UPGRADE_COST[hn.level]} dots → ${LEVEL_PERKS[hn.level + 1]}</small>` : '';
    const s = team ? sideOf(w, human, hn.owner) : null;
    const side = s === 'ally' ? ` · ${ALLY_MARK} Ally` : s === 'enemy' ? ' · Enemy' : '';
    return `<b style="color:${color}">${hn.capital ? 'Capital ' : ''}${NEST_NAMES[hn.type]}</b> Lv${hn.level}/${MAX_LEVEL}${side}${next}`;
  }
  const s = sideOf(w, human, hn.owner);
  const owner =
    hn.owner < 0
      ? 'Unclaimed'
      : s === null
        ? 'Neutral'
        : s === 'you'
          ? 'Yours'
          : !team
            ? esc(names(hn.owner))
            : s === 'ally'
              ? `${ALLY_MARK} Ally: ${esc(names(hn.owner))}`
              : `Enemy: ${esc(names(hn.owner))}`;
  const next = hn.level < MAX_LEVEL ? `<br>Next: <b>Lv${hn.level + 1}</b> for ${UPGRADE_COST[hn.level]} dots (U): ${LEVEL_PERKS[hn.level + 1]}` : '';
  const has = hn.level > 1 ? `<br>Lv${hn.level}: ${LEVEL_PERKS.slice(2, hn.level + 1).join('; ')}` : '';
  return `<b style="color:${color}">${hn.capital ? 'Capital ' : ''}${NEST_NAMES[hn.type]}</b> Lv${hn.level}/${MAX_LEVEL} — ${owner}<br><small>${NEST_BLURB[hn.type]}${hn.capital ? ' Has a built-in turret and armors its defenders.' : ''}${has}${hn.owner === human ? next : ''}</small>`;
}

/** The selection line, type chips, counter wheel and nest card, inside the HUD's root. */
export class SelectionCards {
  /** the counter wheel: the HUD hides it while spectating and measures it for the side rails */
  readonly counters: HTMLElement;
  private readonly sel: HTMLElement;
  private readonly nestCard: HTMLElement;
  private readonly counterCap: HTMLElement;
  private readonly kindChips: HTMLButtonElement[];
  /** the counter wheel's nodes and arrows, and each type chip's count (#312) */
  private readonly wheelNodes: SVGGElement[];
  private readonly wheelArrows: SVGPathElement[];
  private readonly kindCounts: HTMLElement[];

  constructor(root: HTMLElement, game: () => GameView | null) {
    const q = (s: string) => root.querySelector<HTMLElement>(s)!;
    this.counters = q('.counters');
    this.kindChips = [...root.querySelectorAll<HTMLButtonElement>('.kchip')];
    for (const b of this.kindChips) {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        game()?.filterSelection(Number(b.dataset.k), e.shiftKey);
        b.blur();
      });
    }
    // Wheel icons work like chips: narrow the selection, or grab that type on screen.
    this.counters.querySelectorAll<SVGGElement>('.node').forEach((n) => {
      n.addEventListener('click', (e) => {
        e.stopPropagation();
        const g = game();
        if (!g) return;
        const k = Number(n.dataset.k);
        if (g.selectionMix()[k] > 0) g.filterSelection(k, e.shiftKey);
        else g.selectKindOnScreen(k);
      });
    });
    this.counterCap = q('.counter-cap');
    this.sel = q('.selinfo');
    this.nestCard = q('.nestcard');
    this.wheelNodes = [...this.counters.querySelectorAll<SVGGElement>('.node')];
    this.wheelArrows = [...this.counters.querySelectorAll<SVGPathElement>('.arrow')];
    this.kindCounts = this.kindChips.map((b) => b.querySelector('b')!);
  }

  update(g: GameView, mobile: boolean, team: boolean, names: (f: number) => string): void {
    const nUnits = g.selection.units.size;
    setHtml(this.sel, selectionHtml(nUnits, g.selection.nests.size));

    this.updateCounters(g);

    // Type chips for the current selection.
    const mix = g.selectionMix();
    const kinds = mix.filter((c) => c > 0).length;
    this.kindChips.forEach((b, k) => {
      setStyle(b, 'display', mix[k] > 0 ? '' : 'none');
      b.classList.toggle('solo', kinds === 1);
      setText(this.kindCounts[k], String(mix[k]));
    });

    this.updateNestCard(g, mobile, nUnits, team, names);
  }

  /** Hover card for nests. */
  private updateNestCard(g: GameView, mobile: boolean, nUnits: number, team: boolean, names: (f: number) => string): void {
    const w = g.world;
    // Touch has no hover, so mobile shows a compact card
    // for the selected nest, only while no dots are selected with it.
    let hn = w.nests[g.hoverNest];
    if (!hn && mobile && nUnits === 0) for (const id of g.selection.nests) hn = hn ?? w.nests[id];
    // A spectator taps to see whose things are whose (#183).
    const ins = g.spectating ? g.inspect : null;
    if (!hn && ins && 'nest' in ins) hn = w.nests[ins.nest];
    if (!hn && ins && 'owner' in ins) {
      setHtml(this.nestCard, ownerCardHtml(w, ins.owner, ins.count, names(ins.owner)));
      setStyle(this.nestCard, 'display', 'block');
      return;
    }
    if (hn) {
      setHtml(this.nestCard, nestCardHtml(w, g.human, hn, mobile, team, names));
      setStyle(this.nestCard, 'display', 'block');
    } else {
      setStyle(this.nestCard, 'display', 'none');
    }
  }

  /** Light up the counter wheel for the selection or a hovered enemy group. */
  private updateCounters(g: GameView): void {
    const mix = g.focusMix(18 / Math.max(0.01, g.zoomForPick));
    const { on, caption } = counterFocus(mix);
    this.counters.classList.toggle('active', on.size > 0);
    this.counters.classList.toggle('enemy', !!mix?.enemy);
    for (const n of this.wheelNodes) n.classList.toggle('on', on.has(Number(n.dataset.k)));
    this.wheelArrows.forEach((a) => {
      const from = Number(a.dataset.from), to = Number(a.dataset.to);
      a.classList.toggle('good', on.has(from));
      a.classList.toggle('bad', on.has(to) && !on.has(from));
    });
    setText(this.counterCap, caption);
  }
}
