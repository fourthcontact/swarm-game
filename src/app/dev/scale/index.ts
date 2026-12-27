/**
 * `?scale` (#456): trials of the sense of scale, switched live in a running
 * match from a small panel. Drawing and camera only: the sim, its hashes and
 * the other players in a room see none of it. `?scale=e,close` starts with a
 * look and the Close camera on. The looks have letters, not names, so the one
 * playing judges what they see. A chunk of its own, loaded only with the flag.
 */
import './scale.css';
import { DRAW } from '../../../render/drawSize';
import { sceneHooks } from '../../../render/scene';
import { MATCH_RGB } from '../../../render/palette';
import { TEX_SCALE } from '../../../render/terrainTex';
import type { Renderer } from '../../../render/renderer';
import type { SceneOpts } from '../../../render/scene';
import type { World } from '../../../sim/world';
import { clamp } from '../../../sim/mathx';
import { el } from '../../../ui/common/dom';
import { isMobile } from '../../../ui/common/mobile';
import type { AppContext } from '../../context';
import { Ground } from './ground';
import { CLOSE, Peek } from './peek';

export interface Look {
  /** drawn size of dots, and of a nest's building, against the sim's */
  dot: number;
  nest: number;
  ground: boolean;
}

/** Now, then the trials. */
export const LOOKS: Record<string, Look> = {
  now: { dot: 1, nest: 1, ground: false },
  a: { dot: 0.7, nest: 0.55, ground: false },
  b: { dot: 1, nest: 0.55, ground: false },
  c: { dot: 1.35, nest: 1, ground: false },
  d: { dot: 1, nest: 1, ground: true },
  e: { dot: 1, nest: 0.55, ground: true },
};
const DOTS = [0.7, 1, 1.35], NESTS = [0.55, 1];

/** What `?scale=` asks for: a look and the camera, in any order. */
export function parseScale(flag: string): { look: string; close: boolean } {
  const parts = flag.toLowerCase().split(',');
  return { look: parts.find((p) => p in LOOKS) ?? 'now', close: parts.includes('close') };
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
  let ground: Ground | null = null;
  let seen: World | null = null;

  // The flag alone lets you zoom in to the same closest view on every map: a phone couldn't get near enough to judge a look.
  const plain = (fit: number) => ({ min: fit * 0.7, max: Math.max(fit * 5, CLOSE.max * r.dpr), open: clamp(0.75 * r.dpr, fit * 1.3, fit * 1.8) });

  const row = (name: string, label: string, opts: [string, string][]) =>
    `<div class="sc-row" data-row="${name}"><span>${label}</span>${opts.map(([v, t]) => `<button data-v="${v}">${t}</button>`).join('')}</div>`;
  const panel = el(`<div class="scale-panel">
    <div class="sc-top"><button data-a="fold"></button><button data-a="back">Back</button></div>
    ${row('look', 'Look', Object.keys(LOOKS).map((k) => [k, k === 'now' ? 'Now' : k.toUpperCase()]))}
    ${row('close', 'Camera', [['0', 'Now'], ['1', 'Close']])}
    <div class="sc-mix">
      ${row('dot', 'Dots', [['0.7', 'S'], ['1', 'M'], ['1.35', 'L']])}
      ${row('nest', 'Nests', [['0.55', 'S'], ['1', 'M']])}
      ${row('ground', 'Ground', [['0', 'Off'], ['1', 'On']])}
    </div>
    <div class="sc-row"><button data-a="mix">Mix</button><button data-a="freeze">Freeze</button></div>
  </div>`);
  document.body.appendChild(panel);
  // a phone has no room for it: one button until it's wanted
  panel.classList.toggle('fold', isMobile());

  const paint = () => {
    const same = Object.keys(LOOKS).find((k) => LOOKS[k].dot === look.dot && LOOKS[k].nest === look.nest && LOOKS[k].ground === look.ground);
    const now: Record<string, string> = { look: same ?? '', close: peek.on ? '1' : '0', dot: String(look.dot), nest: String(look.nest), ground: look.ground ? '1' : '0' };
    for (const b of panel.querySelectorAll<HTMLElement>('[data-v]')) b.classList.toggle('on', now[b.parentElement!.dataset.row!] === b.dataset.v);
    panel.querySelector('[data-a=fold]')!.textContent = `${same ? (same === 'now' ? 'Now' : same.toUpperCase()) : 'Mix'}${peek.on ? ' · Close' : ''}`;
    panel.querySelector('[data-a=freeze]')!.classList.toggle('on', !!app.state.game?.session.held);
  };
  const apply = () => {
    DRAW.dot = look.dot;
    DRAW.nest = look.nest;
    if (look.ground) ground ??= new Ground(r);
    if (ground) ground.on = look.ground;
    paint();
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
    else if (v === undefined) return;
    else if (name === 'close') setClose(v === '1', true);
    else {
      if (name === 'look') Object.assign(look, LOOKS[v]);
      else if (name === 'dot') look.dot = DOTS.find((d) => String(d) === v) ?? 1;
      else if (name === 'nest') look.nest = NESTS.find((d) => String(d) === v) ?? 1;
      else look.ground = v === '1';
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
    if (look.ground) ground!.update(w, TEX_SCALE);
    if (look.nest < 1) yardRings(rr, w, o);
  };
  setClose(start.close, false);
  apply();
}
