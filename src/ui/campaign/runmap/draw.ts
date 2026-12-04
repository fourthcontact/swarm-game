/** The run map's drawing (#62): the Bloom, warlord domains, links, nodes and your swarm. */

import {
  RESCUE,
  SEALED_SHUT,
  drawNodeBase,
  drawNodeTop,
  nodeCtx,
  nodeLook,
  nodeState,
} from '../../nodelook';
import {
  BLOOM,
  BloomField,
  MapFx,
  bloomGapView,
  drawIcon,
  glyph,
  nodeRadius,
  tendrils,
  wobble,
} from '../../runmapfx';
import { renderScale } from '../../../render/resolution';
import { MAP_H, MAP_W, canStep, revealed, type RunState } from '../../../campaign/run';
import { VIEW_SPAN, camView, homePoint, type Cam, type View } from '../../mapcam';
import { FACTION_HEX } from '../../../content/factions';
import { KIND_GLYPH } from '../text';
import { FogLayer } from './fog';
import { DotBuckets } from '../../dotbuckets';

/** The Bloom edge's glow: [line width, alpha] from the outside in, a close match for `shadowBlur = 14`. */
const EDGE_GLOW: readonly (readonly [number, number])[] = [
  [32, 0.016],
  [24, 0.03],
  [17, 0.04],
  [10, 0.05],
];

/**
 * The map: Bloom, links, nodes. `front` may lag the run's while it animates.
 * `fade` (0..1) dims your swarm and camp out, on a lost run too (the defeat screen, #271).
 */
export function drawMap(
  c: HTMLCanvasElement,
  run: RunState,
  opts: { bloomT: number; selected: number | null; hover: number | null; time: number; fresh: Set<number>; freshT: number; thumb?: boolean; cam?: Cam; fx?: MapFx; ghost?: boolean; fog?: FogLayer; peek?: readonly number[]; known?: ReadonlySet<number>; fade?: number; pad?: number },
): View {
  // Thumbnails stay sharp; the live map follows the Resolution setting.
  const dpr = opts.thumb ? window.devicePixelRatio || 1 : renderScale();
  const cw = Math.round(c.clientWidth * dpr), ch = Math.round(c.clientHeight * dpr);
  if (c.width !== cw || c.height !== ch) {
    c.width = cw;
    c.height = ch;
  }
  const g = c.getContext('2d')!;
  const v = camView(cw, ch, opts.cam ?? { cx: MAP_W / 2, cy: MAP_H / 2, zoom: 1 }, opts.pad, homePoint(run));
  const X = (x: number) => v.ox + x * v.s, Y = (y: number) => v.oy + y * v.s;
  const u = opts.thumb ? dpr * 0.35 : dpr; // pixel unit
  // The live map passes its own set (#386); the tour (#217) lifts the fog off what it's talking about.
  const known = opts.known ?? withPeek(revealed(run), opts.peek);
  const live = 1 - Math.max(0, Math.min(1, opts.fade ?? 0));
  g.clearRect(0, 0, cw, ch);
  if (opts.fog) opts.fog.draw(g, run, known, v, cw, ch, opts.time, u);

  // The Bloom (#88): its band off the left edge and the circles growing from
  // where you've been, sampled over whatever is in view so it looks endless.
  const b = run.bloom;
  const fx = opts.fx;
  const mx0 = -v.ox / v.s, mx1 = (cw - v.ox) / v.s, my0 = -v.oy / v.s, my1 = (ch - v.oy) / v.s;
  const field = fx?.field ?? THUMB_FIELD;
  const wob = (x: number, y: number) => (fx ? wobble(x, y, opts.time) : 0);
  field.sample(mx0, my0, mx1, my1, (opts.thumb ? 6 : 9) * u / v.s, (x, y) => bloomGapView(b, x, y, opts.bloomT) + wob(x, y));
  field.fill(g, X, Y, v.s);
  if (!opts.thumb && fx) {
    field.trace();
    // Spores drifting inside the Bloom, tiled over the view: one path per step of alpha, not one per spore.
    const spores = BLOOM_SPORES;
    spores.clear();
    for (let tx = Math.floor(mx0 / 1000); tx <= Math.floor(mx1 / 1000); tx++)
      for (let ty = Math.floor(my0 / 620); ty <= Math.floor(my1 / 620); ty++)
        for (let k = 0; k < 140; k++) {
          const sx = ((k * 7919 + run.seed) % 1000) + tx * 1000;
          const sy = ((k * 104729 + run.seed * 3) % 620) + ty * 620;
          if (bloomGapView(b, sx, sy, opts.bloomT) > -8) continue;
          const sw = Math.sin(opts.time * 0.6 + k) * 4;
          const a = 0.15 + 0.15 * Math.sin(opts.time * 1.3 + k * 1.7);
          spores.add(a * 40, X(sx + sw), Y(sy), (1.5 + (k % 3)) * u);
        }
    g.fillStyle = 'rgb(230, 120, 200)';
    spores.fill(g);
    // The edge is alive: tendrils feel out, spores shed off and drift.
    tendrils(g, (x, y) => bloomGapView(b, x, y, opts.bloomT) + wob(x, y), field, { x0: mx0, y0: my0, x1: mx1, y1: my1 }, opts.time, X, Y, u);
    fx.spores.shed(fx.dt, Math.min(60, field.nseg * 0.25), field);
    fx.spores.step(fx.dt, opts.time);
    fx.spores.draw(g, X, Y, u);
    // The glowing edge, with pulses of light running along it. The glow is a
    // few wide faint strokes: close to a 14 px shadow blur, at a fraction of its cost (#130).
    const edge = field.path(X, Y);
    g.strokeStyle = BLOOM;
    g.lineCap = 'round';
    for (const [w, a] of EDGE_GLOW) {
      g.globalAlpha = a;
      g.lineWidth = w * u;
      g.stroke(edge);
    }
    g.globalAlpha = 1;
    g.lineWidth = 2.5 * u;
    g.stroke(edge);
    g.strokeStyle = 'rgba(255, 190, 240, 0.75)';
    g.lineWidth = 2 * u;
    field.stroke(g, X, Y, (x, y) => Math.sin(opts.time * 2.2 - x * 0.012 - y * 0.008) > 0.85);
    // Where it will reach next turn, if you don't outpace it.
    if (opts.ghost && run.status === 'active') {
      const ghost = fx.ghost;
      ghost.sample(mx0, my0, mx1, my1, (12 * u) / v.s, (x, y) => bloomGapView(b, x, y, b.time + 1));
      ghost.trace();
      g.strokeStyle = 'rgba(230, 120, 200, 0.45)';
      g.lineWidth = 1.5 * u;
      g.setLineDash([5 * u, 6 * u]);
      ghost.stroke(g, X, Y);
      g.setLineDash([]);
    }
  }

  const me = FACTION_HEX[run.color];
  const ctx = nodeCtx(run, opts);
  const { open, reach, swallowed: isSwallowed } = ctx;

  // Warlord domains (#66): a soft wash in the warlord's colour over its nodes
  // and the links between them; grey once broken. An eaten domain has none (#287):
  // a faint Bloom-pink wash read too much like the grey, and its nodes show the Bloom anyway.
  for (const w of run.warlords ?? []) {
    if (!w.nodes.some((id) => known.has(id))) continue;
    if (!w.broken && isSwallowed(w.stronghold)) continue;
    g.fillStyle = g.strokeStyle = w.broken ? SEALED_SHUT : FACTION_HEX[w.faction];
    g.globalAlpha = w.broken ? 0.12 : 0.16;
    g.lineCap = 'round';
    g.lineWidth = 34 * u;
    for (const a of w.nodes)
      for (const l of run.nodes[a].links) {
        if (l < a || !w.nodes.includes(l) || !known.has(a) || !known.has(l)) continue;
        g.beginPath();
        g.moveTo(X(run.nodes[a].x), Y(run.nodes[a].y));
        g.lineTo(X(run.nodes[l].x), Y(run.nodes[l].y));
        g.stroke();
      }
    for (const id of w.nodes) {
      if (!known.has(id)) continue;
      g.beginPath();
      g.arc(X(run.nodes[id].x), Y(run.nodes[id].y), (id === w.stronghold ? 30 : 24) * u, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
  }

  // Links.
  for (const n of run.nodes) {
    if (!known.has(n.id)) continue;
    for (const l of n.links) {
      if (l < n.id || !known.has(l)) continue;
      const fromHere = (n.id === run.at && open.has(l)) || (l === run.at && open.has(n.id));
      const dead = isSwallowed(n.id) || isSwallowed(l);
      // A sealed node you could pay to reopen (#253) keeps its link lit.
      const live = !reach || (reach.has(n.id) && canStep(run, n.id, l, true)) || (reach.has(l) && canStep(run, l, n.id, true));
      const gone = !fromHere && !dead && !live;
      g.strokeStyle = fromHere ? me : dead ? 'rgba(160, 70, 140, 0.25)' : gone ? 'rgba(110, 118, 150, 0.12)' : 'rgba(150, 170, 255, 0.28)';
      g.lineWidth = (fromHere ? 2.5 : gone ? 1 : 1.5) * u;
      g.setLineDash(fromHere && !opts.thumb ? [6 * u, 5 * u] : []);
      g.lineDashOffset = -opts.time * 18 * u;
      g.beginPath();
      g.moveTo(X(n.x), Y(n.y));
      g.lineTo(X(run.nodes[l].x), Y(run.nodes[l].y));
      g.stroke();
    }
  }
  g.setLineDash([]);

  // Nodes you know about. The heart shows through the fog as a beacon.
  for (const n of run.nodes) {
    if (!known.has(n.id) && n.id !== run.heart) continue;
    const x = X(n.x), y = Y(n.y);
    const r = nodeRadius(n, fx?.style ?? 'glyph') * u;
    const state = nodeState(run, n.id, ctx);
    const taken = run.visited.includes(n.id);
    const dead = state === 'swallowed';
    const here = state === 'here';
    const lost = state === 'missed';
    const pulse = 0.5 + 0.5 * Math.sin(opts.time * 4);
    const look = nodeLook(state, me, { taken, selected: n.id === opts.selected, hover: n.id === opts.hover, heart: n.kind === 'finale' });

    if (opts.fresh.has(n.id) && opts.freshT < 1 && opts.freshT > 0) {
      // Being swallowed: a ring collapsing in.
      g.strokeStyle = BLOOM;
      g.lineWidth = 3 * u;
      g.beginPath();
      g.arc(x, y, r * (2.6 - 1.6 * opts.freshT), 0, Math.PI * 2);
      g.stroke();
    }
    if (n.kind === 'finale' && !opts.thumb) {
      // The heart pulses through the fog: the goal is always in sight.
      // One gradient per canvas, placed by a transform and dimmed by alpha (#386).
      const R = r * 3.2;
      g.save();
      g.globalAlpha *= 0.35 + 0.2 * pulse;
      g.fillStyle = heartGlow(g);
      g.transform(R, 0, 0, R, x, y);
      g.fillRect(-1, -1, 2, 2);
      g.restore();
    }
    drawNodeBase(g, look, x, y, r, u, n.kind === 'finale', pulse);

    // The icon: the camp's roof, or the battle in the chosen style (?runicons=).
    if (opts.thumb) continue;
    // The heart has no icon, but a lost finale still wears its padlock, as the key shows.
    if (n.kind === 'finale') {
      drawNodeTop(g, look, x, y, r, u, pulse);
      continue;
    }
    if (n.kind === 'start') glyph(g, n.kind, x, y, r, u, look.ink);
    else drawIcon(g, run, n, fx?.style ?? 'glyph', x, y, r, u, { taken, dead, here, me, ink: look.ink });
    // The veil on a node you passed by, and the padlock on a lost battle's (#253, #287).
    drawNodeTop(g, look, x, y, r, u, pulse);
    // A flag on the checkpoint, while it can still save you.
    if (n.checkpoint && !dead && !run.checkpointUsed) {
      const fx = x + r * 0.7, fy = y - r * 0.7;
      g.strokeStyle = '#e6eaff';
      g.lineWidth = 1.5 * u;
      g.beginPath();
      g.moveTo(fx, fy);
      g.lineTo(fx, fy - 14 * u);
      g.stroke();
      g.fillStyle = run.checkpointSave ? me : '#2de2e6';
      g.beginPath();
      g.moveTo(fx, fy - 14 * u);
      g.lineTo(fx + 10 * u, fy - 10.5 * u);
      g.lineTo(fx, fy - 7 * u);
      g.closePath();
      g.fill();
    }
    // A living warlord's ground (#66): its domain ringed in its colour; its
    // stronghold walled, crowned and named, so you can read it at a glance.
    const lord = n.domain === undefined ? undefined : run.warlords?.[n.domain];
    if (lord && !lord.broken && !dead && !run.swallowed.includes(lord.stronghold)) {
      const col = FACTION_HEX[lord.faction];
      if (lord.stronghold === n.id) {
        walls(g, x, y, r * 1.6, u, col);
        crown(g, x, y - r * 1.6 - 6 * u, u * 1.5, col);
        g.font = `600 ${11 * u}px sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'top';
        g.lineWidth = 3 * u;
        g.strokeStyle = 'rgba(6, 7, 15, 0.85)';
        const label = `${lord.name.split(' ')[0]}'s stronghold`;
        g.strokeText(label, x, y + r * 1.6 + 8 * u);
        g.fillStyle = col;
        g.fillText(label, x, y + r * 1.6 + 8 * u);
      } else {
        g.strokeStyle = col;
        g.globalAlpha = 0.8;
        g.lineWidth = 2 * u;
        g.setLineDash([4 * u, 3 * u]);
        g.beginPath();
        g.arc(x, y, r * 1.45, 0, Math.PI * 2);
        g.stroke();
        g.setLineDash([]);
        g.globalAlpha = 1;
        crown(g, x, y - r * 1.45 - 3 * u, u * 0.8, col);
      }
    }
    // A small brood badge where one waits to be rescued.
    // The camp beside your swarm: tap it (or your node) to open the camp.
    if (here && !opts.thumb && live > 0) {
      g.globalAlpha = live;
      campSymbol(g, x + r * CAMP_AT, y - r * CAMP_AT, u, me, pulse);
      g.globalAlpha = 1;
    }
    if (n.rescue !== undefined && !taken && !dead && !lost) {
      const bx = x - r * 0.85, by = y - r * 0.85;
      g.fillStyle = '#06070f';
      g.beginPath();
      g.arc(bx, by, 6.5 * u, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = RESCUE;
      g.lineWidth = 1.5 * u;
      g.stroke();
      g.fillStyle = RESCUE;
      g.font = `${9 * u}px sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(KIND_GLYPH[n.rescue], bx, by + 0.5 * u);
    }
  }
  // Your swarm: its dots orbit your node, over the nodes' glow.
  // Unlike the node icons, the swarm lives in the map: it shrinks as you zoom out (1 at the default zoom).
  if (fx && (run.status === 'active' || opts.fade !== undefined) && live > 0) fx.swarm.draw(g, run.nodes[run.at], opts.time, X, Y, u, me, (v.s * VIEW_SPAN) / cw, live);
  return v;
}

/** The revealed nodes with the tour's peeks added. */
function withPeek(known: Set<number>, peek: readonly number[] | undefined): Set<number> {
  for (const id of peek ?? []) known.add(id);
  return known;
}

/** The Bloom-interior spores' buffers, reused every frame (#386). */
const BLOOM_SPORES = new DotBuckets(40);

const HEART_GLOW = new WeakMap<CanvasRenderingContext2D, CanvasGradient>();
/** The heart's glow at full strength, for unit radius. */
function heartGlow(g: CanvasRenderingContext2D): CanvasGradient {
  let grad = HEART_GLOW.get(g);
  if (!grad) {
    grad = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    grad.addColorStop(0, 'rgba(192, 74, 154, 1)');
    grad.addColorStop(1, 'rgba(192, 74, 154, 0)');
    HEART_GLOW.set(g, grad);
  }
  return grad;
}

/** A stronghold's wall: a crenellated ring in the warlord's colour. */
function walls(g: CanvasRenderingContext2D, x: number, y: number, R: number, u: number, color: string): void {
  const n = 12, h = 4 * u;
  g.beginPath();
  for (let k = 0; k < n * 2; k++) {
    // Each merlon and gap is half a step: out, across, in, across.
    const a0 = (k / (n * 2)) * Math.PI * 2, a1 = ((k + 1) / (n * 2)) * Math.PI * 2;
    const rr = k % 2 ? R : R + h;
    if (k === 0) g.moveTo(x + Math.cos(a0) * rr, y + Math.sin(a0) * rr);
    else g.lineTo(x + Math.cos(a0) * rr, y + Math.sin(a0) * rr);
    g.lineTo(x + Math.cos(a1) * rr, y + Math.sin(a1) * rr);
  }
  g.closePath();
  g.strokeStyle = color;
  g.lineWidth = 2.5 * u;
  g.stroke();
}

/** A warlord's crown: three points over a band. */
function crown(g: CanvasRenderingContext2D, x: number, y: number, u: number, color: string): void {
  const w = 9 * u, h = 7 * u;
  g.beginPath();
  g.moveTo(x - w, y + h * 0.5);
  g.lineTo(x - w, y - h * 0.5);
  g.lineTo(x - w * 0.45, y);
  g.lineTo(x, y - h * 0.8);
  g.lineTo(x + w * 0.45, y);
  g.lineTo(x + w, y - h * 0.5);
  g.lineTo(x + w, y + h * 0.5);
  g.closePath();
  g.fillStyle = color;
  g.fill();
  g.strokeStyle = '#06070f';
  g.lineWidth = 1.2 * u;
  g.stroke();
}

/** The field for hub thumbnails, which have no effects state. */
const THUMB_FIELD = new BloomField();

/** Where the camp symbol sits from the current node, in node radii (both axes). */
export const CAMP_AT = 1.75;

/** A small campfire badge: a dark disc, a ring in your colour and a flickering flame. */
function campSymbol(g: CanvasRenderingContext2D, x: number, y: number, u: number, me: string, pulse: number): void {
  const r = 10 * u;
  g.fillStyle = '#06070f';
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = me;
  g.lineWidth = 1.5 * u;
  g.stroke();
  const f = r * (0.55 + 0.08 * pulse);
  g.fillStyle = '#ffb627';
  g.beginPath();
  g.moveTo(x, y - f);
  g.quadraticCurveTo(x + f * 0.7, y, x, y + f * 0.55);
  g.quadraticCurveTo(x - f * 0.7, y, x, y - f);
  g.fill();
  g.strokeStyle = '#e6eaff';
  g.lineWidth = 1.2 * u;
  g.beginPath();
  g.moveTo(x - r * 0.5, y + r * 0.55);
  g.lineTo(x + r * 0.5, y + r * 0.35);
  g.moveTo(x + r * 0.5, y + r * 0.55);
  g.lineTo(x - r * 0.5, y + r * 0.35);
  g.stroke();
}
