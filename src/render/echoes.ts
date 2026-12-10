import { WHITE } from '../content/factions';
import { MATCH_RGB } from './palette';
import { echoMarks, MARK_LIFE } from '../game/view/echoFeedback';
import { NEUTRAL, TICK_HZ } from '../sim/constants';
import { barredSpot, ECHO, echoOf, spotOf } from '../sim/echoes';
import { queryRadius } from '../sim/spatial';
import type { World } from '../sim/world';
import type { Renderer } from './renderer';
import { SOCKET_RGB, type SceneOpts } from './scene';

const near: number[] = [];
/** at most this many of a living player's dots shimmer under one wisp */
const HAUNT_MAX = 24;
const HAUNT_R = 70;

/**
 * Echoes (#443): each defeated player's wisp, and once there are any, the
 * drop spots they can vote on (sockets). Everyone sees all of it. A wisp on a
 * socket hangs a pip of its colour on its ring, so the vote reads at a
 * glance, and each socket's arc fills toward the next drop (faster when
 * Gleaning brings it sooner). Your own wisp shows faint chevrons toward the
 * sockets. Loaded with the room chunk, which hands it to the scene (sceneHooks).
 */
export function drawEchoes(r: Renderer, w: World, o: SceneOpts): void {
  const st = w.echoes;
  if (!st || !st.echoes.length) return;
  const { alpha, time } = o;
  const ev = w.events!;
  const spots = ev.spec.dropSpots;
  const bar = barredSpot(w);
  const R = ECHO.voteRadius;
  const open = w.tick >= ECHO.from;
  const every = (ev.spec.params.drop?.every ?? 1) * TICK_HZ;
  const fill = Math.min(1, Math.max(0, 1 - (ev.nextDrop - w.tick - alpha) / every));
  const pips = spots.map(() => 0);
  for (const e of st.echoes) {
    const j = spotOf(w, e);
    if (j < 0) continue;
    const a = time * 0.8 + pips[j]++ * 0.9;
    r.shape(true, spots[j][0] + Math.cos(a) * (R + 10), spots[j][1] + Math.sin(a) * (R + 10), 5, 7, 1, 0, 0, MATCH_RGB[e.p] ?? WHITE, 235);
  }
  // before ECHO.from the sockets show, dim, so Echoes can pick a spot early
  const dim = open ? 1 : 0.45;
  spots.forEach(([x, y], j) => {
    if (j === bar) return;
    const beat = 0.5 + 0.5 * Math.sin(time * 2.2 + j * 2.1);
    const lit = pips[j] > 0 ? 1 : 0;
    r.shape(false, x, y, R, 7, 1, 0, 0, SOCKET_RGB, Math.round((18 + 12 * beat + 22 * lit) * dim));
    r.shape(true, x, y, R, 0, 1, time * 0.25, 0.035, SOCKET_RGB, Math.round((110 + 50 * beat + 80 * lit) * dim));
    if (open) r.shape(true, x, y, R + 6, 0, fill, -Math.PI / 2, 0.05, SOCKET_RGB, lit ? 230 : 150);
    r.shape(true, x, y, 11, 4, 1, time * (st.spent ? 2.4 : 0.6) + j, 0.4, SOCKET_RGB, Math.round(230 * dim));
  });

  for (const e of st.echoes) {
    const c = MATCH_RGB[e.p] ?? WHITE;
    const x = e.px + (e.x - e.px) * alpha, y = e.py + (e.y - e.py) * alpha;
    haunt(r, w, e.p, x, y, c, time);
    const bob = Math.sin(time * 2.6 + e.p * 1.7);
    const hx = x, hy = y + bob * 2.5;
    // a faint trail behind it while it drifts
    const dx = e.x - e.px, dy = e.y - e.py;
    if (dx || dy) r.beam(hx, hy, hx - dx * 14, hy - dy * 14, c[0], c[1], c[2], 70, 3);
    r.shape(true, hx, hy, 24 + 3 * bob, 7, 1, 0, 0, c, 55);
    r.shape(true, hx, hy, 14, 0, 0.7, time * 1.8 + e.p, 0.14, c, 190);
    r.shape(true, hx, hy, 6.5, 7, 1, 0, 0, WHITE, 240, c, 240);
    // your own wisp, off every socket: chevrons toward the nearest few
    if (e.p === o.human && spotOf(w, e) < 0) compass(r, w, hx, hy, bar, c, time);
  }
  drawMarks(r, w, time);
}

/** Chevrons round your wisp pointing at the three nearest sockets: where a vote can go. */
function compass(r: Renderer, w: World, x: number, y: number, bar: number, c: readonly number[], time: number): void {
  const spots = w.events!.spec.dropSpots;
  const by = spots.map((s, j) => [j, (s[0] - x) ** 2 + (s[1] - y) ** 2] as const).filter(([j, d]) => j !== bar && d > (ECHO.voteRadius * 2) ** 2);
  by.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const pulse = 0.6 + 0.4 * Math.sin(time * 3);
  for (const [j] of by.slice(0, 3)) {
    const a = Math.atan2(spots[j][1] - y, spots[j][0] - x);
    const d = 44 + 4 * pulse;
    // a triangle's point is up: turn it to face the socket
    r.shape(true, x + Math.cos(a) * d, y + Math.sin(a) * d, 7, 3, 1, a + Math.PI / 2, 0, SOCKET_RGB, Math.round(150 * pulse), c, 0);
  }
}

/** Haunt: a living player's dots under a wisp shimmer faintly in its colour. Drawing only. */
function haunt(r: Renderer, w: World, p: number, x: number, y: number, c: readonly number[], time: number): void {
  const n = queryRadius(w, x, y, HAUNT_R, near);
  let shown = 0;
  for (let k = 0; k < n && shown < HAUNT_MAX; k++) {
    const i = near[k];
    const f = w.owner[i];
    if (f === p || f >= NEUTRAL || w.factions[f]?.eliminated) continue;
    const tw = 0.5 + 0.5 * Math.sin(time * 6 + i * 1.3);
    r.shape(true, w.x[i], w.y[i], 7 + 2 * tw, 0, 1, 0, 0.18, c, Math.round(40 + 70 * tw));
    shown++;
  }
}

/** Motes into wisps, and beams from voters to an incoming drop. */
function drawMarks(r: Renderer, w: World, time: number): void {
  let k = 0;
  for (const m of echoMarks) {
    const age = time - m.t;
    if (age < 0 || age > MARK_LIFE[m.kind]) continue;
    echoMarks[k++] = m;
    const e = echoOf(w, m.p);
    if (!e) continue;
    const c = MATCH_RGB[m.p] ?? WHITE;
    const u = age / MARK_LIFE[m.kind];
    if (m.kind === 'mote') {
      // eases in, so it gathers speed toward the wisp
      const s = u * u;
      r.shape(true, m.x + (e.x - m.x) * s, m.y + (e.y - m.y) * s, 3.2, 7, 1, 0, 0, WHITE, Math.round(220 * (1 - u * 0.5)), c, 200);
    } else {
      const a = Math.round(200 * (1 - u));
      r.beam(e.x, e.y, m.x, m.y, c[0], c[1], c[2], a, 4);
      r.shape(true, m.x, m.y, ECHO.voteRadius * (0.6 + 0.4 * u), 0, 1, 0, 0.04, c, a);
    }
  }
  echoMarks.length = k;
}
