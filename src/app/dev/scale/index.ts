/**
 * `?scale` (#456): trials of the sense of scale, switched live in a running
 * match from a small panel. The looks and the camera only change drawing: the
 * sim, its hashes and the other players in a room see none of it. Varied rocks
 * and rifts are another map, and spacing, range, zones and paths are rules of
 * the match, so those come with the next match, and never in a room.
 * Rush takes only the varied shapes and finer paths: it keeps its own sizes and
 * camera. The campaign and the tutorial take nothing.
 * `?scale=all` starts with the picks so far. The looks have letters, not names, so the one playing judges what they
 * see. A chunk of its own, loaded only with the flag.
 */
import './scale.css';
import { DRAW } from '../../../render/drawSize';
import { sceneHooks } from '../../../render/scene';
import { MATCH_RGB } from '../../../render/palette';
import type { Renderer } from '../../../render/renderer';
import type { SceneOpts } from '../../../render/scene';
import type { World } from '../../../sim/world';
import { generateMap, teamSectors, type MapSpec } from '../../../sim/mapgen';
import { bigMap } from '../../../sim/mapgen/params';
import { START_PICK, TICK_HZ } from '../../../sim/constants';
import { clamp } from '../../../sim/mathx';
import { mapParamsOf, type MatchSetup } from '../../../sim/setup';
import { el } from '../../../ui/common/dom';
import { isMobile } from '../../../ui/common/mobile';
import type { AppContext } from '../../context';
import { art as warpArt } from '../../../game/view/warp';
import { variedRifts } from './rifts';
import { variedRocks } from './rocks';
import { CLOSE, Peek } from './peek';
import type { Rules } from '../../../sim/rules';

export interface Look {
  /** drawn size of dots, and of a nest's building, against the sim's */
  dot: number;
  nest: number;
  /** Spears and Raiders on top of `dot` */
  thin: number;
  /** added to a Spear's half-width, and the drawn size of crystals */
  wide: number;
  crystal: number;
}

/** Now, then round three's trials (A to H were earlier rounds'). */
export const LOOKS: Record<string, Look> = {
  now: { dot: 1, nest: 1, thin: 1, wide: 0, crystal: 1 },
  i: { dot: 0.38, nest: 0.55, thin: 1.4, wide: 0.12, crystal: 0.6 },
  j: { dot: 0.32, nest: 0.55, thin: 1.4, wide: 0.12, crystal: 0.45 },
};
/** Mix: each part on its own, its steps and their buttons */
const MIX: { key: keyof Look; label: string; steps: [number, string][] }[] = [
  { key: 'dot', label: 'Dots', steps: [[0.32, '3XS'], [0.38, '2XS'], [0.45, 'XS'], [0.55, 'S'], [1, 'Now']] },
  { key: 'thin', label: '◆ ▲', steps: [[1, 'Now'], [1.2, '+'], [1.4, '++'], [1.7, '+++']] },
  { key: 'wide', label: '◆ width', steps: [[0, 'Now'], [0.06, '+'], [0.12, '++'], [0.2, '+++']] },
  { key: 'nest', label: 'Nests', steps: [[0.55, 'S'], [0.7, 'M'], [1, 'Now']] },
  { key: 'crystal', label: 'Crystals', steps: [[0.45, 'S'], [0.6, 'M'], [1, 'Now']] },
];

/** What a match starts with, and keeps: varied rocks, the dots' spacing and firing range against today's, the finer path grid, and how small the zones and walls are. */
export interface Start {
  rocks: boolean;
  space: number;
  paths: boolean;
  range: number;
  sizes: '' | keyof typeof SIZES;
  /** walking speed, and how fast standing on a nest takes it, against Tactical's slower pace */
  speed: number;
  capture: number;
}
/** Turrets, crystals, drops, and drawn walls: their shares of today's size. */
export const SIZES = {
  m: { turret: 0.85, crystal: 0.8, drop: 0.8, clear: 0.75, wall: 0.8, home: 0.85, machine: 0.75, nova: 0.8, barrage: 0.8, warp: 0.8, gate: 0.7, launch: 0.64, blink: 0.9 },
  // (Blink loses the least: nests are a longer way apart at this scale)
  s: { turret: 0.7, crystal: 0.6, drop: 0.6, clear: 0.5, wall: 0.65, home: 0.7, machine: 0.5, nova: 0.6, barrage: 0.6, warp: 0.6, gate: 0.5, launch: 0.5625, blink: 0.8 },
} as const satisfies Record<string, Rules['sizes']>;
/** Spears keep this share of their range at any shorter Range: closer dots and equal cuts had Raiders beating them. */
const SPEAR = 0.85;
/** What is left of the 80 px a wall's guards reach, by Range: a bigger cut, as they stood out against dots in the open. */
const GUARD: Record<number, number> = { 0.5: 0.4, 0.65: 0.5, 0.8: 0.65 };
const RANGES: [number, string][] = [[0.5, 'S'], [0.65, 'M'], [0.8, 'L'], [1, 'Now']];
const SPEEDS: [number, string][] = [[0.45, 'S'], [0.6, 'M'], [0.75, 'L'], [1, 'Now']];
const CAPTURES: [number, string][] = [[0.4, 'S'], [0.6, 'M'], [0.8, 'L'], [1, 'Now']];
const SPACES: [number, string][] = [[0.45, 'S'], [0.6, 'M'], [0.75, 'L'], [1, 'Now']];

/** What `?scale=` asks for: a look, the camera and what matches start with, in any order. */
export function parseScale(flag: string): { look: string; close: boolean } & Start {
  const parts = flag.toLowerCase().split(','), all = parts.includes('all'), has = (p: string) => all || parts.includes(p);
  return {
    look: parts.find((p) => p in LOOKS) ?? (all ? 'i' : 'now'), close: has('close'),
    rocks: has('rocks'), space: has('tight') ? 0.45 : 1, paths: has('paths'), range: has('range') ? 0.65 : 1, sizes: has('small') ? 's' : '', speed: has('slow') ? 0.6 : 1, capture: has('capture') ? 0.6 : 1,
  };
}

/**
 * Which trials a match takes: all of them in a Tactical skirmish (Convert is only on in those), the varied
 * shapes and the paths in a Rush one, and none in the campaign, whose players bring armies, or the tutorial.
 */
export function scaleOf(setup: MatchSetup): 'tactical' | 'rush' | 'none' {
  const r = setup.rules;
  if (r?.convert) return 'tactical';
  return r && !r.positioning && !r.formation && !setup.players.some((p) => p.army || p.mods) ? 'rush' : 'none';
}
/** The trials of `t` that a match like `setup` takes. */
const taken = (setup: MatchSetup, t: Start): Start => {
  const kind = scaleOf(setup);
  return kind === 'tactical' ? t : kind === 'rush' ? { ...PLAIN, rocks: t.rocks, paths: t.paths } : PLAIN;
};

/** The same match with the trials it takes, or null where they change nothing. */
export function withTrials(setup: MatchSetup, picked: Start): MatchSetup | null {
  if (!setup.rules) return null;
  const t = taken(setup, picked);
  const s = (t.rocks && withVariedRocks(setup)) || setup;
  if (s === setup && alike(t, PLAIN)) return null;
  const sizes = { ...(t.sizes && SIZES[t.sizes]), ...(t.range !== 1 && { range: t.range, spear: SPEAR, guard: GUARD[t.range] }), ...(t.speed !== 1 && { speed: t.speed }), ...(t.capture !== 1 && { capture: t.capture }) };
  return { ...s, rules: { ...setup.rules, ...(t.space !== 1 && { spacing: t.space }), ...(t.paths && { gaps: true }), ...(Object.keys(sizes).length && { sizes }) } };
}
const PLAIN: Start = { rocks: false, space: 1, paths: false, range: 1, sizes: '', speed: 1, capture: 1 };
const alike = (a: Start, b: Start): boolean => (Object.keys(PLAIN) as (keyof Start)[]).every((k) => a[k] === b[k]);

/** Copies of each rock on a setup's map: one a player, or one a team where a layout puts teams together (#409). */
function copies(setup: MatchSetup, map: MapSpec): number {
  const teams = map.layout === 'sides' || map.layout === 'strip' ? teamSectors(setup.players.map((p) => p.team), setup.players.length) : null;
  return teams ? teams.length : Math.max(2, setup.players.length);
}

/** The same match on a map with varied rocks and rifts, or null where they don't go: the campaign and the tutorial, hand-made maps, and fortresses, whose walls are walls. */
export function withVariedRocks(setup: MatchSetup): MatchSetup | null {
  if (scaleOf(setup) === 'none' || setup.map || setup.siege || setup.stronghold) return null;
  const map = generateMap(mapParamsOf(setup));
  const { walls, fields } = map.terrain, P = copies(setup, map);
  if (!walls.length && !fields.some((f) => f.kind === 'rift')) return null;
  return { ...setup, map: variedRifts(variedRocks(map, setup.seed, P), setup.seed, P) };
}

/** A small building's ground circle, where dots capture: thin and dim, brighter while it matters. */
function yardRings(r: Renderer, w: World, o: SceneOpts): void {
  for (const n of w.nests) {
    const lit = o.selectedNests.has(n.id) || o.hoverNest === n.id;
    const who = n.owner >= 0 ? n.owner : n.controller;
    const c = MATCH_RGB[who] ?? [90, 98, 124];
    r.shape(false, n.x, n.y, n.r, 0, 1, 0, 0, c, lit ? 120 : 46);
    if (n.contested || (n.control > 0 && n.control < 1)) r.shape(false, n.x, n.y, n.r, 0, n.control, 0, 0.05, c, 170);
  }
}

export function startScale(app: AppContext, flag: string): void {
  const cam = app.camera, r = app.renderer;
  const start = parseScale(flag);
  const look: Look = { ...LOOKS[start.look] };
  /** the Close camera is picked, and the kind of match on screen: only a Tactical one is drawn, and seen, at the new scale */
  let close = start.close, kind: ReturnType<typeof scaleOf> = 'none';
  const peek = new Peek(cam, r, () => app.state.game);
  /** for matches from here on, and the setups as they were asked for with what they started with */
  const next: Start = { rocks: start.rocks, space: start.space, paths: start.paths, range: start.range, sizes: start.sizes, speed: start.speed, capture: start.capture };
  const tried = new WeakMap<MatchSetup, { asked: MatchSetup; with: Start }>();
  let seen: World | null = null;

  // The flag alone lets you zoom in to the same closest view on every map: a phone couldn't get near enough to judge a look.
  const plain = (fit: number) => ({ min: fit * 0.7, max: Math.max(fit * 5, CLOSE.max * r.dpr), open: clamp(0.75 * r.dpr, fit * 1.3, fit * 1.8) });

  const row = (name: string, label: string, opts: [string | number, string][]) =>
    `<div class="sc-row" data-row="${name}"><span>${label}</span>${opts.map(([v, t]) => `<button data-v="${v}">${t}</button>`).join('')}</div>`;
  const panel = el(`<div class="scale-panel">
    <div class="sc-top"><button data-a="fold"></button><button data-a="back">Back</button></div>
    ${row('look', 'Look', Object.keys(LOOKS).map((k) => [k, k === 'now' ? 'Now' : k.toUpperCase()]))}
    ${row('close', 'Camera', [[0, 'Now'], [1, 'Close']])}
    ${row('rocks', 'Shapes', [[0, 'Now'], [1, 'Varied']])}
    ${row('space', 'Spacing', SPACES)}
    ${row('range', 'Range', RANGES)}
    ${row('sizes', 'Zones', [['s', 'S'], ['m', 'M'], ['', 'Now']])}
    ${row('speed', 'Speed', SPEEDS)}
    ${row('capture', 'Capture', CAPTURES)}
    ${row('paths', 'Paths', [[0, 'Now'], [1, 'Fine']])}
    <div class="sc-mix">${MIX.map((m) => row(m.key, m.label, m.steps)).join('')}</div>
    <div class="sc-row"><button data-a="mix">Mix</button><button data-a="freeze">Freeze</button><button data-a="restart">Restart</button></div>
  </div>`);
  document.body.appendChild(panel);
  // a phone has no room for it: one button until it's wanted
  panel.classList.toggle('fold', isMobile());

  const paint = () => {
    const same = Object.keys(LOOKS).find((k) => MIX.every((m) => LOOKS[k][m.key] === look[m.key]));
    const now: Record<string, string> = { look: same ?? '', close: close ? '1' : '0', rocks: next.rocks ? '1' : '0', space: String(next.space), paths: next.paths ? '1' : '0', range: String(next.range), sizes: next.sizes, speed: String(next.speed), capture: String(next.capture) };
    for (const m of MIX) now[m.key] = String(look[m.key]);
    for (const b of panel.querySelectorAll<HTMLElement>('[data-v]')) b.classList.toggle('on', now[b.parentElement!.dataset.row!] === b.dataset.v);
    panel.dataset.kind = kind;
    const name = kind === 'rush' ? (next.rocks ? 'Varied' : 'Now') : same ? (same === 'now' ? 'Now' : same.toUpperCase()) : 'Mix';
    panel.querySelector('[data-a=fold]')!.textContent = name + (kind === 'rush' ? (next.paths ? ' · Fine' : '') : close ? ' · Close' : '');
    const g = app.state.game;
    panel.querySelector('[data-a=freeze]')!.classList.toggle('on', !!g?.session.held);
    // these are part of a match: a new choice waits for the next one, or for Restart
    const has = (g && tried.get(g.setup)?.with) ?? PLAIN;
    panel.classList.toggle('stale', !!g && !g.session.net && !alike(has, taken(g.setup, next)));
  };
  const apply = () => {
    Object.assign(DRAW, kind === 'tactical' ? look : LOOKS.now);
    peek.on = close && kind === 'tactical';
    cam.range = kind !== 'tactical' ? null : close ? peek.range : plain;
    paint();
  };

  // A match on this device alone starts with the trials. A room's never does: every player needs the same match.
  const begin = app.startGame.bind(app);
  app.startGame = (setup, opts = {}, prevEnd) => {
    const asked = tried.get(setup)?.asked ?? setup;
    const trial = opts.match ? null : withTrials(asked, next);
    if (trial) tried.set(trial, { asked, with: { ...taken(asked, next) } });
    // (before the match opens: it sets the opening view)
    kind = scaleOf(asked);
    peek.reset();
    apply();
    // (no recording: a replay would run without the two lines below)
    begin(trial ?? asked, trial ? { ...opts, record: false } : opts, prevEnd);
    const g = app.state.game;
    if (!trial?.map || g?.setup !== trial) return;
    // A setup with its own map has no start picker and no Warp (createWorld): this one is still a generated map.
    const w = g.world;
    if (w.rules.startPick) w.startUntil = w.opening + START_PICK.secs * TICK_HZ;
    w.warpOn = bigMap(trial.size) && !trial.heart;
    // (the view was made with Warp off, so it hasn't asked for this)
    if (w.warpOn) warpArt.prefetch();
  };

  const setClose = (on: boolean, move: boolean) => {
    peek.reset();
    close = on;
    apply();
    // keep the point you were looking at, at the zoom that camera opens with
    const g = app.state.game;
    if (move && g) {
      const [x, y] = cam.middle([0, 0]);
      if (cam.range) cam.focus(x, y, cam.range(cam.fitZoom).open);
    }
  };
  const freeze = () => {
    const s = app.state.game?.session;
    // (a room's match isn't ours to stop)
    if (s && !s.net) s.held = !s.held;
    paint();
  };

  panel.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    b.blur();
    const v = b.dataset.v, name = b.parentElement!.dataset.row;
    if (b.dataset.a === 'back') peek.leave();
    else if (b.dataset.a === 'fold') panel.classList.toggle('fold');
    else if (b.dataset.a === 'mix') panel.classList.toggle('mix');
    else if (b.dataset.a === 'freeze') freeze();
    else if (b.dataset.a === 'restart') {
      const g = app.state.game;
      if (g && !g.session.net) app.startGame(g.setup, { seat: g.human >= 0 ? g.human : undefined }, 'restart');
    }
    else if (v === undefined) return;
    else if (name === 'close') setClose(v === '1', true);
    else if (name! in next) {
      Object.assign(next, { [name!]: name === 'sizes' ? v : name === 'rocks' || name === 'paths' ? v === '1' : Number(v) });
      paint();
    } else {
      if (name === 'look') Object.assign(look, LOOKS[v]);
      else Object.assign(look, { [name!]: Number(v) });
      apply();
    }
  });

  sceneHooks.scale = (rr, w, o) => {
    if (app.state.game?.world === w) {
      if (seen !== w) {
        peek.reset();
        kind = scaleOf(app.state.game.setup);
        apply();
      }
      peek.update(o.time);
      panel.classList.toggle('peeking', peek.active);
    }
    else if (kind !== 'none') {
      // the menu's own battle
      kind = 'none';
      peek.reset();
      apply();
    }
    seen = w;
    if (DRAW.nest < 1) yardRings(rr, w, o);
  };
  setClose(start.close, false);
  apply();
}
