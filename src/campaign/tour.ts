/**
 * The run map's tour (#217): a first-run walk through the procedural
 * campaign. Each step looks at part of the map, rings what it's about and
 * explains it. Plain data over the run, so it can be tested without a page.
 * The glossary below is the same words, for the campaign's How to play.
 */

import { COST, MAX_FIELDED, MAX_ROSTER, UNLOCKS, VETERAN_WINS } from './broods';
import { REROLL } from './rewards';
import { MAP_H, MAP_W, frontShape, living, moves, revealed, unlockCost, unlocked, type RunState } from './run';
import type { Warlord } from './warlords';

/** Where a step looks: a point in map space and about how much of the map's width to show (null: all of it). */
export interface TourFocus {
  x: number;
  y: number;
  span: number | null;
}

/** A ring drawn around something on the map: its centre in map units, its radius in screen pixels (node icons don't scale with zoom). */
export interface TourMark {
  x: number;
  y: number;
  r: number;
}

export type TourCamp = 'broods' | 'unlocks' | 'rewards';

export interface TourStep {
  id: string;
  title: string;
  /** a function for steps that quote the run's live numbers (#251) */
  text: string | ((run: RunState) => string);
  focus: (run: RunState) => TourFocus;
  marks?: (run: RunState) => TourMark[];
  /** nodes shown through the fog for this step (at the start, you know only your neighbours) */
  peek?: (run: RunState) => number[];
  /** a header element (selector inside the run map) to pulse */
  dom?: string;
  /** a node whose card opens for this step */
  select?: (run: RunState) => number | null;
  /** the camp opens on this tab */
  camp?: TourCamp;
  /** skipped when it has nothing to show on this run (no warlords, say) */
  when?: (run: RunState) => boolean;
}

const WHOLE: TourFocus = { x: MAP_W / 2, y: MAP_H / 2, span: null };
const NODE_R = 22;

const at = (run: RunState, id: number, span: number | null = 420): TourFocus => ({ x: run.nodes[id].x, y: run.nodes[id].y, span });
const ring = (run: RunState, id: number, k = 1): TourMark => ({ x: run.nodes[id].x, y: run.nodes[id].y, r: NODE_R * k });

/** The standing warlord nearest your swarm, preferring one whose stronghold you've seen. */
export function tourWarlord(run: RunState): Warlord | null {
  const here = run.nodes[run.at];
  const known = revealed(run);
  const lords = (run.warlords ?? []).filter((w) => living(run, w));
  const d = (w: Warlord) => {
    const s = run.nodes[w.stronghold];
    return Math.hypot(s.x - here.x, s.y - here.y) + (known.has(w.stronghold) ? 0 : 10000);
  };
  return lords.sort((a, b) => d(a) - d(b))[0] ?? null;
}

/** The nearest unswallowed node of a kind, or null. */
function nearestOf(run: RunState, kind: RunState['nodes'][number]['kind']): number | null {
  const here = run.nodes[run.at];
  let best: number | null = null, bestD = Infinity;
  for (const n of run.nodes) {
    if (n.kind !== kind || run.swallowed.includes(n.id) || run.visited.includes(n.id)) continue;
    const d = Math.hypot(n.x - here.x, n.y - here.y);
    if (d < bestD) {
      bestD = d;
      best = n.id;
    }
  }
  return best;
}

/** The battle the 'Kinds of battle' step shows: the nearest Hold the line, else Domination. */
const battleNode = (run: RunState): number | null => nearestOf(run, 'hold') ?? nearestOf(run, 'domination');

/** Where the Bloom's band is, level with your swarm (its edge, kept on the map). */
export function bloomEdge(run: RunState): { x: number; y: number } {
  const y = run.nodes[run.at].y;
  const x = run.bloom.front + frontShape(run.bloom, y);
  return { x: Math.max(0, Math.min(MAP_W, x)), y };
}

export const TOUR: TourStep[] = [
  {
    id: 'swarm',
    title: 'Your swarm',
    text: 'This is your swarm, and the tent beside it is your camp. Each turn you move one territory, and each move is a battle.',
    focus: (run) => at(run, run.at, 360),
    marks: (run) => [ring(run, run.at, 1.6)],
  },
  {
    id: 'heart',
    title: 'The goal',
    text: "The star on the far side is the Bloom's heart. Reach it and destroy it in the final battle to win the run.",
    focus: () => WHOLE,
    marks: (run) => [ring(run, run.heart, 1.8), ring(run, run.at, 1.4)],
  },
  {
    id: 'moves',
    title: 'Moving',
    text: "Each turn, pick a highlighted territory next to yours. Its card shows the battle and what it pays. Territories you've taken, you march through freely.",
    focus: (run) => at(run, run.at, 460),
    marks: (run) => moves(run).map((id) => ring(run, id, 1.3)),
    select: (run) => moves(run)[0] ?? null,
  },
  {
    id: 'bloom',
    title: 'The Bloom',
    text: 'The Bloom spreads from the left edge every turn. What it swallows is lost, and each territory it takes makes its waves stronger. Keep moving.',
    focus: (run) => {
      const e = bloomEdge(run);
      return { x: e.x + 80, y: e.y, span: 520 };
    },
    marks: (run) => {
      // On the band, a little above or below your swarm (toward the middle), so it rings the Bloom and not you.
      const y0 = run.nodes[run.at].y;
      const y = y0 < MAP_H / 2 ? y0 + 120 : y0 - 120;
      const x = Math.max(0, Math.min(MAP_W, run.bloom.front + frontShape(run.bloom, y)));
      return [{ x, y, r: 46 }];
    },
  },
  {
    id: 'warlord',
    title: 'Warlords',
    text: 'Warlords rule domains, washed in their colour. Each has a trait that changes its battles. The Bloom weakens a domain as it eats in.',
    when: (run) => !!tourWarlord(run),
    focus: (run) => {
      const w = tourWarlord(run)!;
      const pts = w.nodes.map((id) => run.nodes[id]);
      const x = pts.reduce((s, n) => s + n.x, 0) / pts.length, y = pts.reduce((s, n) => s + n.y, 0) / pts.length;
      return { x, y, span: 520 };
    },
    marks: (run) => tourWarlord(run)!.nodes.map((id) => ring(run, id, 1.2)),
    peek: (run) => tourWarlord(run)!.nodes,
  },
  {
    id: 'stronghold',
    title: 'Strongholds',
    text: "The crowned, walled territory is the warlord's stronghold. It's a hard battle, but it pays double, breaks the domain and wins the warlord's trophy.",
    when: (run) => !!tourWarlord(run),
    focus: (run) => at(run, tourWarlord(run)!.stronghold, 360),
    marks: (run) => [ring(run, tourWarlord(run)!.stronghold, 2)],
    peek: (run) => tourWarlord(run)!.nodes,
  },
  {
    id: 'battles',
    title: 'Kinds of battle',
    text: "Conquest: beat every enemy or hold most nests. Domination: score on the gold key nests. Hold the line: outlast the Bloom's waves.",
    focus: (run) => {
      const id = battleNode(run);
      return id === null ? WHOLE : at(run, id, 520);
    },
    marks: (run) => {
      const id = battleNode(run);
      return id === null ? [] : [ring(run, id, 1.6)];
    },
    peek: (run) => {
      const id = battleNode(run);
      return id === null ? [] : [id];
    },
  },
  {
    id: 'broods',
    title: 'Broods and strains',
    // The counts come from the rules (#298: the text said three when the roster holds four).
    text: `Broods carry over between battles: keep up to ${MAX_ROSTER}, field up to ${MAX_FIELDED}. Winners grow; losers come back wounded. Strains change one brood for good.`,
    focus: (run) => at(run, run.at, 360),
    camp: 'broods',
  },
  {
    id: 'camp',
    title: 'The camp',
    text: 'Battles pay biomass (top right). Spend it at the camp, with ⛺ or by tapping your swarm, to heal and grow broods and unlock nest types.',
    focus: (run) => at(run, run.at, 360),
    camp: 'unlocks',
    dom: '.run-stats',
  },
];

/** The steps for this run, minus any it has nothing to show for. */
export const tourFor = (run: RunState): TourStep[] => TOUR.filter((s) => !s.when || s.when(run));

/** Which tour a map opens with: the full map tour (#217) or the camp reminder (#251). */
export type TourKind = 'map' | 'camp';

export const stepsFor = (kind: TourKind, run: RunState): TourStep[] => (kind === 'map' ? tourFor(run) : CAMP_HINT);

export const stepText = (s: TourStep, run: RunState): string => (typeof s.text === 'string' ? s.text : s.text(run));

/** The cheapest nest type still locked, or null when all are unlocked. */
const nextNest = (run: RunState): number | null => {
  const left = UNLOCKS.filter((u) => u !== 'nova' && !unlocked(run, u));
  return left.length ? unlockCost(run, left[0]) : null;
};

/**
 * The camp reminder (#251): the main tour explains biomass on turn 0, before
 * you've earned any. This comes back to it the first time you return to the
 * map with some, quoting what you hold and what things cost now.
 */
export const CAMP_HINT: TourStep[] = [
  {
    id: 'earned',
    title: 'Biomass',
    text: (run) => `You have ${run.biomass} biomass (top). Battles pay it, even a loss, and it carries over. Spend it at the camp: tap ⛺ or your swarm.`,
    focus: (run) => at(run, run.at, 360),
    marks: (run) => [ring(run, run.at, 1.6)],
    dom: '.run-stats',
  },
  {
    id: 'heal-grow',
    title: 'Heal and grow',
    text: (run) => {
      // Short (#296): the cards preview what Heal and Cap +4 buy, so the tour needn't explain it.
      const hurt = run.broods.filter((b) => b.wounded > 0).length;
      const heal = hurt
        ? `${hurt === 1 ? 'One brood is' : `${hurt} broods are`} wounded (✚) and ${hurt === 1 ? 'sits' : 'sit'} out battles until healed.`
        : 'A brood that loses comes back wounded (✚) and sits out until healed.';
      return `${heal} The card shows what Heal and Cap +${COST.growBy} buy.`;
    },
    focus: (run) => at(run, run.at, 360),
    camp: 'broods',
  },
  {
    id: 'unlocks',
    title: 'Unlocks',
    text: (run) => {
      const nest = nextNest(run);
      const nests = nest === null ? 'Every nest type is unlocked.' : `A nest type costs ${nest} now, more for each after. Until then, its nests make only Swarmers.`;
      const nova = run.unlocks.nova ? '' : ` Nova costs ${COST.nova}.`;
      return `${nests}${nova} A reward reroll costs ${REROLL.base}.`;
    },
    focus: (run) => at(run, run.at, 360),
    camp: 'unlocks',
  },
];

/** The campaign's terms, for How to play. */
export const GLOSSARY: { term: string; text: string }[] = [
  { term: 'The goal', text: "Cross the map one territory a turn and destroy the Bloom's heart, the star on the far side." },
  { term: 'The Bloom', text: 'It spreads from the left edge, a turn behind you. What it swallows is lost, and each territory it takes makes its waves stronger.' },
  { term: 'Warlords', text: 'They rule domains, washed in their colour. Each has a trait that shapes its battles. The Bloom eating a domain weakens it.' },
  { term: 'Strongholds', text: "A warlord's walled, crowned territory. Take it for double biomass, better rewards, a broken domain and the warlord's trophy." },
  { term: 'Broods', text: `Your broods carry over between battles: up to ${MAX_ROSTER}, ${MAX_FIELDED} fielded per battle. Winners grow and turn veteran after ${VETERAN_WINS} wins; losers are wounded.` },
  { term: 'Strains', text: 'Rewards that attach to one brood of the right kind, two slots each.' },
  { term: 'The camp', text: 'Tap ⛺ or your swarm to open it. Spend biomass to heal and grow broods and unlock nest types and Nova.' },
  { term: 'Rewards', text: 'After each win, pick one: a strain, a power variant, a perk or a pact.' },
  { term: 'Battles', text: "Conquest (beat every enemy or hold most nests), Domination (score on key nests), Hold the line (outlast the Bloom's waves), strongholds, and the heart." },
];

// ---- seen ----------------------------------------------------------------

const KEY = 'swarm.runGuide';

export interface RunGuide {
  /** the map tour was finished or skipped */
  toured: boolean;
  /** the camp reminder (#251) was finished or skipped */
  campHinted: boolean;
}

export function loadGuide(): RunGuide {
  try {
    const raw = localStorage.getItem(KEY);
    const g = raw ? (JSON.parse(raw) as Partial<RunGuide>) : {};
    return { toured: !!g.toured, campHinted: !!g.campHinted };
  } catch {
    return { toured: false, campHinted: false };
  }
}

export function saveGuide(g: RunGuide): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(g));
  } catch {
    /* storage full or unavailable */
  }
}

/** Should this run open with the tour? Its first turn, and only until the tour's been seen once. */
export const wantsTour = (run: RunState, g = loadGuide()): boolean => !g.toured && run.turn === 0 && run.status === 'active';

/**
 * Should the map open with the camp reminder (#251)? Back on the map after a
 * battle with biomass to spend, once per profile. Players who skipped the main
 * tour see it too.
 */
export const wantsCampHint = (run: RunState, g = loadGuide()): boolean =>
  !g.campHinted && run.turn >= 1 && run.biomass > 0 && run.status === 'active' && run.broods.length > 0;
