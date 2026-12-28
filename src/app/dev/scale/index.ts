/**
 * `?scale` (#456): trials of the sense of scale, switched live in a running
 * match from a small panel. The looks and the camera only change drawing: the
 * sim, its hashes and the other players in a room see none of it. Varied rocks
 * (rocks.ts) are another map, so they come with the next match, and never in a
 * room. `?scale=g,close,rocks` starts with a look, the Close camera and varied
 * rocks. The looks have letters, not names, so the one playing judges what they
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
import { Rock, type RockLook } from './rockLook';
import { variedRocks } from './rocks';
import { CLOSE, Peek } from './peek';

export interface Look {
  /** drawn size of dots, and of a nest's building, against the sim's */
  dot: number;
  nest: number;
  /** Spears and Raiders on top of `dot` */
  thin: number;
  /** how rock is drawn: the game's way, facets, or ledges */
  rock: 0 | RockLook;
}

/** Now, then round two's trials (A to E were round one's). */
export const LOOKS: Record<string, Look> = {
  now: { dot: 1, nest: 1, thin: 1, rock: 0 },
  f: { dot: 0.55, nest: 0.55, thin: 1.4, rock: 0 },
  g: { dot: 0.55, nest: 0.55, thin: 1.4, rock: 1 },
  h: { dot: 0.55, nest: 0.55, thin: 1.4, rock: 2 },
};
/** Mix: each part on its own, its steps and their buttons */
const MIX: { key: keyof Look; label: string; steps: [number, string][] }[] = [
  { key: 'dot', label: 'Dots', steps: [[0.45, 'XS'], [0.55, 'S'], [0.7, 'M'], [1, 'Now']] },
  { key: 'thin', label: '◆ ▲', steps: [[1, 'Now'], [1.2, '+'], [1.4, '++'], [1.7, '+++']] },
  { key: 'nest', label: 'Nests', steps: [[0.55, 'S'], [0.7, 'M'], [1, 'Now']] },
  { key: 'rock', label: 'Rock', steps: [[0, 'Now'], [1, '1'], [2, '2']] },
];

/** What `?scale=` asks for: a look, the camera and varied rocks, in any order. */
export function parseScale(flag: string): { look: string; close: boolean; rocks: boolean } {
  const parts = flag.toLowerCase().split(',');
  return { look: parts.find((p) => p in LOOKS) ?? 'now', close: parts.includes('close'), rocks: parts.includes('rocks') };
}

/** Copies of each rock on a setup's map: one a player, or one a team where a layout puts teams together (#409). */
function copies(setup: MatchSetup, map: MapSpec): number {
  const teams = map.layout === 'sides' || map.layout === 'strip' ? teamSectors(setup.players.map((p) => p.team), setup.players.length) : null;
  return teams ? teams.length : Math.max(2, setup.players.length);
}

/** The same match on a map with varied rocks, or null where they don't go: Rush, the campaign and the tutorial (none has Convert), hand-made maps, and fortresses, whose walls are walls. */
export function withVariedRocks(setup: MatchSetup): MatchSetup | null {
  if (!setup.rules?.convert || setup.map || setup.siege || setup.stronghold) return null;
  const map = generateMap(mapParamsOf(setup));
  return map.terrain.walls.length ? { ...setup, map: variedRocks(map, setup.seed, copies(setup, map)) } : null;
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
  const peek = new Peek(cam, r, () => app.state.game);
  let rock: Rock | null = null;
  /** varied rocks in matches from here on, and the setups as they were asked for */
  let rocks = start.rocks;
  const plainSetup = new WeakMap<MatchSetup, MatchSetup>();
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
    <div class="sc-mix">${MIX.map((m) => row(m.key, m.label, m.steps)).join('')}</div>
    <div class="sc-row"><button data-a="mix">Mix</button><button data-a="freeze">Freeze</button><button data-a="restart">Restart</button></div>
  </div>`);
  document.body.appendChild(panel);
  // a phone has no room for it: one button until it's wanted
  panel.classList.toggle('fold', isMobile());

  const paint = () => {
    const same = Object.keys(LOOKS).find((k) => MIX.every((m) => LOOKS[k][m.key] === look[m.key]));
    const now: Record<string, string> = { look: same ?? '', close: peek.on ? '1' : '0', rocks: rocks ? '1' : '0' };
    for (const m of MIX) now[m.key] = String(look[m.key]);
    for (const b of panel.querySelectorAll<HTMLElement>('[data-v]')) b.classList.toggle('on', now[b.parentElement!.dataset.row!] === b.dataset.v);
    panel.querySelector('[data-a=fold]')!.textContent = `${same ? (same === 'now' ? 'Now' : same.toUpperCase()) : 'Mix'}${peek.on ? ' · Close' : ''}`;
    const g = app.state.game;
    panel.querySelector('[data-a=freeze]')!.classList.toggle('on', !!g?.session.held);
    // the rocks are part of a match: a new choice waits for the next one, or for Restart
    panel.classList.toggle('stale', !!g && !g.session.net && plainSetup.has(g.setup) !== rocks && (rocks ? withVariedRocks(g.setup) !== null : true));
  };
  const apply = () => {
    DRAW.dot = look.dot;
    DRAW.nest = look.nest;
    DRAW.thin = look.thin;
    if (look.rock) rock ??= new Rock(r);
    if (rock) rock.look = look.rock;
    paint();
  };

  // A match on this device alone starts on its varied map. A room's never does: every player needs the same one.
  const begin = app.startGame.bind(app);
  app.startGame = (setup, opts = {}, prevEnd) => {
    const asked = plainSetup.get(setup) ?? setup;
    const varied = rocks && !opts.match ? withVariedRocks(asked) : null;
    if (varied) plainSetup.set(varied, asked);
    // (no recording: a replay would run without the two lines below)
    begin(varied ?? asked, varied ? { ...opts, record: false } : opts, prevEnd);
    const g = app.state.game;
    if (!varied || g?.setup !== varied) return;
    // A setup with its own map has no start picker and no Warp (createWorld): this one is still a generated map.
    const w = g.world;
    if (w.rules.startPick) w.startUntil = w.opening + START_PICK.secs * TICK_HZ;
    w.warpOn = bigMap(varied.size) && !varied.heart;
  };

  const setClose = (on: boolean, move: boolean) => {
    peek.reset();
    peek.on = on;
    cam.range = on ? peek.range : plain;
    // keep the point you were looking at, at the zoom that camera opens with
    const g = app.state.game;
    if (move && g) {
      const [x, y] = cam.middle([0, 0]);
      cam.focus(x, y, cam.range(cam.fitZoom).open);
    }
    paint();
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
    else if (name === 'rocks') {
      rocks = v === '1';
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
        paint();
      }
      peek.update(o.time);
      panel.classList.toggle('peeking', peek.active);
    }
    seen = w;
    rock?.update();
    if (look.nest < 1) yardRings(rr, w, o);
  };
  setClose(start.close, false);
  apply();
}
