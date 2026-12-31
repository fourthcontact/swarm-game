/**
 * Dye (#456), from the readability review. Nothing glows for free: every color on
 * the board was carried there by something that walked, and fades if nobody comes
 * back. Up close a scuffle in the dark; from above, a map being argued over.
 */
import type { AppContext } from '../app/context';
import { groundColors } from '../render/groundColors';
import { SHAPE_FS, SHAPE_VS } from '../render/shaders';
import { Ear } from './ear';
import { Finale } from './finale';
import { Front } from './front';
import { Ground, type Patch } from './ground';
import { Hooks, swapShader } from './hooks';
import { PAIR_FULL, PAIR_LOW } from './cheap';
import { drawLayered, makeProgram } from './kit';
import { Lives } from './lives';
import type { Level, Look, MakeLook } from './look';
import { CELL, type Memory } from './memory';
import { Stain } from './stain';

export const dyeHead = (low = false) => `${low ? PAIR_LOW : PAIR_FULL}
uniform sampler2D u_dye, u_who, u_seam;
uniform vec2 u_cells, u_seamSpan;
uniform float u_won;
uniform vec3 u_winner;
// six weaves, a setting: whose ground it is, not resting on color. As big on the
// screen at any height, so they show at play zoom and on small maps too, and gone
// from close up. 0 is no weave; src/ui/menu/colorsPage.ts draws the same six.
float weave(vec2 w, float kind){
  if (kind < 1.5) return 1.0;
  vec2 p = w / exp2(floor(log2(9.0 / u_css) + 0.5)), q = abs(fract(p) - 0.5);
  float d = kind < 2.5 ? smoothstep(0.18, 0.32, abs(fract((p.x + p.y) * 0.5) - 0.5))
    : kind < 3.5 ? smoothstep(0.20, 0.34, length(q))
    : kind < 4.5 ? smoothstep(0.18, 0.32, abs(fract((p.x - p.y) * 0.36) - 0.5))
    : kind < 5.5 ? smoothstep(0.08, 0.20, min(q.x, q.y))
    : smoothstep(-0.06, 0.06, (fract(p.x * 0.5) - 0.5) * (fract(p.y * 0.5) - 0.5) * 8.0);
  return mix(1.0, 0.40 + 0.60 * d, smoothstep(2.8, 2.0, u_css));
}
`;

const FLOOR = 'base = mix(vec3(0.002, 0.002, 0.004), vec3(0.021, 0.023, 0.034), inside);';
const NEBULA = 'col += vec3(0.055, 0.060, 0.085) * neb * (0.45 + 0.6 * n1 + 0.35 * n2);';

/** The colors on the ground. Inside the map's braces; `front` is the fighting there now. */
export const PAINT = (white = 0.13, deep = 0.42, high = 0.8) => `
    // the slide: rising, rock and grid sink and the colors take the board
    col *= mix(1.0, 0.62, u_high * g_rock);
    // soaks out unevenly, so the map's cells don't show in its edge
    vec2 wa = pair(w * 0.075, 40.0), wb = pair(w * 0.19 + 8.0, 63.0);
    vec2 at = (w + 2.0 + 9.0 * (wa - 0.5) + 5.0 * (wb - 0.5)) / u_cells;
    vec4 d = texture(u_dye, at);
    // never over a rift, and thin over nebula: both have rules, so both must show
    float free = (1.0 - 0.72 * g_rock) * (1.0 - g_rift) * (1.0 - 0.45 * smoothstep(0.1, 0.6, g_neb));
    vec3 own = d.rgb / max(d.a, 0.02);
    // soaked in, uneven at its edge, never glossy: slime can be the shiny one
    float soak = d.a * (0.80 + 0.40 * wa.x);
    float body = smoothstep(0.05, 0.26, soak) * (0.52 + 0.48 * smoothstep(0.1, 0.75, d.a));
    float rim = smoothstep(0.045, 0.10, soak) * (1.0 - smoothstep(0.10, 0.26, soak));
    float kind = floor(texture(u_who, at).r * 255.0 + 0.5);
    float deep = mix(0.095, ${deep.toFixed(3)}, u_high * u_high * u_high);
    // (a weave needs more color under it to show at play zoom)
    if (kind > 0.5) deep = max(deep, 0.20 * smoothstep(2.8, 2.0, u_css));
    vec3 paint = own * weave(w, kind);
    // the last color standing floods what is left
    float flood = u_won * smoothstep(1.0, 0.0, length((w - u_map * 0.5) / u_map) - u_won * 1.15 + 0.55);
    paint = mix(paint, u_winner, flood);
    body = mix(body, 0.85, flood);
    col = mix(col, col * 0.5 + paint * deep, body * free);
    col += paint * rim * deep * 0.55 * free * (1.0 - flood);
    // the seam: bone white where two colors are killing each other
    vec4 front = texture(u_seam, (at * u_cells + 2.0) / u_seamSpan);
    float s = front.r;
    float hot = smoothstep(0.10, 0.62, s * mix(0.72 + 0.56 * vnoise(w * 0.3), 1.0, u_high));
    col = mix(col, vec3(0.96, 0.93, 0.85), hot * mix(${white.toFixed(3)}, ${high.toFixed(3)}, smoothstep(0.35, 0.95, u_high)));
`;
const END = `
  if (inside > 0.5) {` + PAINT() + `  }
`;

/** Nests and rings a little quieter: the ground carries the color now. */
export const QUIET_FS = SHAPE_FS.replace('* 0.28 * step(0.0, d);', () => '* 0.12 * step(0.0, d);');

export const DYE_GROUND: Patch = { head: dyeHead(), floor: FLOOR, grid: 'mix(0.7, 0.35, u_high)', nebula: NEBULA, end: END, border: false };

const make: MakeLook = (app: AppContext, mem: Memory, level: Level, sound: boolean): Look => {
  const r = app.renderer, cam = app.camera, gl = r.gl;
  const ground = new Ground(r, DYE_GROUND);
  const lives = new Lives(), stain = new Stain(gl, mem, lives), front = new Front(gl);
  const undo = swapShader(r, 'shapePass', makeProgram(gl, SHAPE_VS, QUIET_FS));
  let css = 1;
  const hooks = new Hooks(r, () => (app.state.game ? { w: app.state.game.world, alpha: app.state.game.session.alpha } : null), null, (_s, _t, b) => {
    // from high up the seam says it
    b.a *= Math.max(0.3, Math.min(1, css / 1.4));
    return true;
  });
  const ear = new Ear(app, { shells: 0.9, feet: 0.4, rustle: 1, step: 5 });
  const finale = new Finale(app);
  ear.setOn(sound);
  ear.setLevel(level);

  return {
    id: 'dye',
    name: 'Dye',
    blurb: 'Dots dye the ground they walk, and it fades if nobody comes back. Up close a scuffle in the dark; from above, countries with a white-hot seam.',
    reset() {
      stain.reset();
      front.reset();
      ear.reset();
      finale.reset();
    },
    tap(w) {
      front.tap(w);
      ear.tap(w);
    },
    draw(base, time, dt) {
      const g = app.state.game!, w = g.world;
      css = cam.zoom / r.dpr;
      lives.update(w, dt);
      const won = finale.update(time);
      front.update(w, dt, g.session.paused);
      stain.update(w, time, level === 'low' ? 0.4 : 0.12);
      ground.with(cam, { u_dye: stain.dye.tex, u_who: stain.who.tex, u_seam: front.map.tex }, { u_cells: [mem.cols * CELL, mem.rows * CELL], u_seamSpan: front.span, u_won: groundColors() ? won : 0, u_winner: stain.winner }, () => drawLayered(r, base, {}));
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
      stain.free();
      front.map.free();
    },
  };
};
export default make;
