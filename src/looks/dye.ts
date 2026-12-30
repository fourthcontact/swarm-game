/**
 * Dye (#456), from the readability review. Nothing glows for free: every color on
 * the board was carried there by something that walked, and fades if nobody comes
 * back. Up close a scuffle in the dark; from above, a map being argued over.
 */
import type { AppContext } from '../app/context';
import { MATCH_RGB } from '../render/palette';
import { SHAPE_FS, SHAPE_VS } from '../render/shaders';
import { NEUTRAL } from '../sim/index';
import type { World } from '../sim/world';
import { Ear } from './ear';
import { Finale } from './finale';
import { Ground, MapTex, type Patch } from './ground';
import { Hooks, swapShader } from './hooks';
import { drawLayered, makeProgram } from './kit';
import { Lives } from './lives';
import type { Level, Look, MakeLook } from './look';
import { CELL, type Memory } from './memory';

const HEAD = `
uniform sampler2D u_dye, u_who, u_seam;
uniform vec2 u_cells, u_seamSpan;
uniform float u_won;
uniform vec3 u_winner;
// three weaves, seen only from high up: ownership that does not rest on color
float weave(vec2 w, float kind){
  float step = exp2(floor(log2(7.0 / u_css) + 0.5));
  vec2 p = w / step;
  float on = smoothstep(1.05, 0.72, u_css);
  float d = kind < 0.5 ? 1.0 : kind < 1.5 ? smoothstep(0.18, 0.32, abs(fract((p.x + p.y) * 0.5) - 0.5)) : smoothstep(0.20, 0.34, length(fract(p) - 0.5));
  return mix(1.0, 0.60 + 0.40 * d, on);
}
`;

const FLOOR = 'base = mix(vec3(0.002, 0.002, 0.004), vec3(0.021, 0.023, 0.034), inside);';
const NEBULA = 'col += vec3(0.055, 0.060, 0.085) * neb * (0.45 + 0.6 * n1 + 0.35 * n2);';

const END = `
  if (inside > 0.5) {
    // the slide: rising, rock and grid sink and the colors take the board
    col *= mix(1.0, 0.62, u_high * g_rock);
    // soaks out unevenly, so the map's cells don't show in its edge
    vec2 at = (w + 2.0 + 9.0 * (vec2(vnoise(w * 0.075), vnoise(w * 0.075 + 40.0)) - 0.5) + 5.0 * (vec2(vnoise(w * 0.19 + 8.0), vnoise(w * 0.19 + 71.0)) - 0.5)) / u_cells;
    vec4 d = texture(u_dye, at);
    float free = 1.0 - 0.72 * g_rock;
    vec3 own = d.rgb / max(d.a, 0.02);
    // soaked in, uneven at its edge, never glossy: slime can be the shiny one
    float soak = d.a * (0.80 + 0.40 * vnoise(w * 0.075));
    float body = smoothstep(0.05, 0.26, soak) * (0.52 + 0.48 * smoothstep(0.1, 0.75, d.a));
    float rim = smoothstep(0.045, 0.10, soak) * (1.0 - smoothstep(0.10, 0.26, soak));
    float kind = floor(texture(u_who, at).r * 255.0 + 0.5);
    float deep = mix(0.095, 0.42, u_high * u_high * u_high);
    vec3 paint = own * weave(w, kind);
    // the last color standing floods what is left
    float flood = u_won * smoothstep(1.0, 0.0, length((w - u_map * 0.5) / u_map) - u_won * 1.15 + 0.55);
    paint = mix(paint, u_winner, flood);
    body = mix(body, 0.85, flood);
    col = mix(col, col * 0.5 + paint * deep, body * free);
    col += paint * rim * deep * 0.55 * free * (1.0 - flood);
    // the seam: bone white where two colors are killing each other
    float s = texture(u_seam, (at * u_cells + 2.0) / u_seamSpan).r;
    float hot = smoothstep(0.10, 0.62, s * mix(0.72 + 0.56 * vnoise(w * 0.3), 1.0, u_high));
    col = mix(col, vec3(0.96, 0.93, 0.85), hot * mix(0.13, 0.80, smoothstep(0.35, 0.95, u_high)));
  }
`;

/** Nests and rings a little quieter: the ground carries the color now. */
const QUIET_FS = SHAPE_FS.replace('* 0.28 * step(0.0, d);', () => '* 0.12 * step(0.0, d);');

const SEAM = 8;
/** which weave a color wears: no two that look alike to color-blind eyes, or in grey, share one */
const WEAVE = [0, 1, 2, 0, 2, 1, 1, 1, 2, 2, 1, 0];
const GREY = [96, 94, 90];

export const DYE_GROUND: Patch = { head: HEAD, floor: FLOOR, grid: 'mix(0.7, 0.35, u_high)', nebula: NEBULA, end: END, border: false };

const make: MakeLook = (app: AppContext, mem: Memory, level: Level, sound: boolean): Look => {
  const r = app.renderer, cam = app.camera, gl = r.gl;
  const ground = new Ground(r, DYE_GROUND);
  const dye = new MapTex(gl), who = new MapTex(gl, false), seam = new MapTex(gl), lives = new Lives();
  const undo = swapShader(r, 'shapePass', makeProgram(gl, SHAPE_VS, QUIET_FS));
  let css = 1;
  const hooks = new Hooks(r, () => (app.state.game ? { w: app.state.game.world, alpha: app.state.game.session.alpha } : null), null, (_s, _t, b) => {
    // from high up the seam says it
    b.a *= Math.max(0.3, Math.min(1, css / 1.4));
    return true;
  });
  const ear = new Ear(app, { shells: 0.9, feet: 0.4, rustle: 1, census: 0.35, step: 5 });
  const finale = new Finale(app);
  ear.setOn(sound);
  ear.setLevel(level);

  let pixels = new Uint8Array(4), whose = new Uint8Array(4), shown = -1, shownAt = -9;
  let heat = new Float32Array(1), heatOut = new Uint8Array(4), cols = 1, rows = 1, since = 1;
  const winner = [0, 0, 0];
  let fresh = true;

  function soak(time: number): void {
    if (shown === mem.version || time - shownAt < (level === 'low' ? 0.4 : 0.12)) return;
    shown = mem.version;
    shownAt = time;
    const n = mem.dye.length;
    if (pixels.length !== n * 4) {
      pixels = new Uint8Array(n * 4);
      whose = new Uint8Array(n * 4);
    }
    const c = [0, 0, 0], pal = MATCH_RGB.map((_, f) => [...lives.rgb(f, GREY, c), 0.25 + 0.75 * (lives.life[f] ?? 1)]);
    for (let k = 0, o = 0; k < n; k++, o += 4) {
      const f = mem.owner[k], p = pal[f] ?? pal[0], a = (mem.dye[k] / 255) * p[3];
      pixels[o] = p[0] * a;
      pixels[o + 1] = p[1] * a;
      pixels[o + 2] = p[2] * a;
      pixels[o + 3] = a * 255;
      whose[o] = WEAVE[f] ?? 0;
    }
    dye.put(pixels, mem.cols, mem.rows);
    who.put(whose, mem.cols, mem.rows);
  }

  /** Where the killing is: a coarse grid that rises fast and cools over a second or two. */
  function killing(w: World, dt: number): void {
    since += dt;
    const c = Math.ceil(w.width / SEAM) + 1, q = Math.ceil(w.height / SEAM) + 1;
    if (c !== cols || q !== rows) {
      cols = c;
      rows = q;
      heat = new Float32Array(c * q);
      heatOut = new Uint8Array(c * q * 4);
    } else if (since < 0.1) return;
    const cool = Math.exp(-since / 1.3);
    for (let k = 0; k < heat.length; k++) heat[k] *= cool;
    for (let k = 0; k < w.beamCount; k++) {
      const s = w.beams[k * 2], t = w.beams[k * 2 + 1];
      const ax = s < 0 ? w.nests[-s - 1].x : w.x[s], ay = s < 0 ? w.nests[-s - 1].y : w.y[s];
      // between the two of them, nearer the one being hit
      const x = ax + (w.x[t] - ax) * 0.72, y = ay + (w.y[t] - ay) * 0.72, cx = Math.round(x / SEAM), cy = Math.round(y / SEAM);
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
        const gx = cx + i, gy = cy + j;
        if (gx < 0 || gy < 0 || gx >= cols || gy >= rows) continue;
        heat[gy * cols + gx] = Math.min(1.4, heat[gy * cols + gx] + since * 1.1 * Math.exp(-(i * i + j * j) * 0.6));
      }
    }
    since = 0;
    for (let k = 0; k < heat.length; k++) heatOut[k * 4] = Math.min(255, heat[k] * 200);
    seam.put(heatOut, cols, rows);
  }

  return {
    id: 'dye',
    name: 'Dye',
    blurb: 'Dots dye the ground they walk, and it fades if nobody comes back. Up close a scuffle in the dark; from above, countries with a white-hot seam.',
    reset() {
      shown = -1;
      heat.fill(0);
      ear.reset();
      finale.reset();
    },
    tap: (w) => ear.tap(w),
    draw(base, time, dt) {
      const g = app.state.game!, w = g.world;
      css = cam.zoom / r.dpr;
      lives.update(w, dt);
      const won = finale.update(time);
      if (won) for (const f of w.factions) if (f.active && f.id < NEUTRAL && w.teamOf[f.id] === w.winnerTeam) MATCH_RGB[f.id].forEach((v, k) => (winner[k] = v / 255));
      if (!g.session.paused || fresh) killing(w, fresh ? 0.35 : dt);
      fresh = false;
      soak(time);
      ground.with(cam, { u_dye: dye.tex, u_who: who.tex, u_seam: seam.tex }, { u_cells: [mem.cols * CELL, mem.rows * CELL], u_seamSpan: [cols * SEAM, rows * SEAM], u_won: won, u_winner: winner }, () => drawLayered(r, base, {}));
      ear.update(w, dt, time, won);
    },
    setLevel(l) {
      level = l;
      ear.setLevel(l);
    },
    setSound: (on) => ear.setOn(on),
    stop() {
      hooks.stop();
      ear.stop();
      undo();
      ground.free();
      for (const t of [dye, who, seam]) t.free();
    },
  };
};
export default make;
