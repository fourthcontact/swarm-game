/**
 * The view of the smaller scale (the `small` rule, #456): dots, nests and
 * crystals are drawn smaller and the camera comes closer (peek.ts). Drawing
 * only: what is smaller in the sim is SMALL (sim/small.ts). Rush, the campaign,
 * the tutorial and the menu keep the usual sizes. Loaded with Tactical's code.
 */
import './scale.css';
import type { AppContext } from '../../app/context';
import { DRAW } from '../../render/drawSize';
import { MATCH_RGB } from '../../render/palette';
import type { Renderer } from '../../render/renderer';
import { sceneHooks, type SceneOpts } from '../../render/scene';
import type { Rules } from '../../sim/rules';
import type { World } from '../../sim/world';
import { el } from '../../ui/common/dom';
import { Peek } from './peek';

const USUAL = { ...DRAW };
export const SMALL_DRAW: typeof DRAW = { dot: 0.38, nest: 0.55, thin: 1.4, wide: 0.12, crystal: 0.6 };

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

let peek: Peek | null = null;

/** Fit the view to the match about to open, before it does: it sets the opening view. No rules: the menu. */
export function fitScale(app: AppContext, rules?: Rules): void {
  const small = !!rules?.small, cam = app.camera;
  Object.assign(DRAW, small ? SMALL_DRAW : USUAL);
  if (!small && !peek) return;
  peek ??= new Peek(cam, app.renderer, () => app.state.game);
  peek.reset();
  peek.on = small;
  cam.range = small ? peek.range : null;
  const old = document.querySelector<HTMLElement>('.peek-back');
  if (!small) {
    sceneHooks.small = null;
    return old?.classList.remove('on');
  }
  const p = peek, back = old ?? document.body.appendChild(el('<button class="peek-back">Back</button>'));
  back.onclick = () => p.leave();
  sceneHooks.small = (r, w, o) => {
    p.update(o.time);
    back.classList.toggle('on', p.active);
    yardRings(r, w, o);
  };
}
