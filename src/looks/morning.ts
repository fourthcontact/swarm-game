/**
 * Someone Else's Morning (#456), from the visual review. On the ground it is dusk
 * and the only light is what the colors make. Rise, and it has been morning all
 * along: a stone in a garden, a leaf's shadow passing, mist over the empty ground.
 */
import type { AppContext } from '../app/context';
import { DRAW } from '../render/drawSize';
import { MATCH_RGB } from '../render/palette';
import { bakeTerrain } from '../render/terrainTex';
import { NEUTRAL } from '../sim/index';
import type { World } from '../sim/world';
import { stillMotion } from '../ui/common/motion';
import { Ear } from './ear';
import { Finale } from './finale';
import { Ground, MapTex, type Patch } from './ground';
import { bodySize, Hooks } from './hooks';
import { drawLayered, Screen, SCREEN_HEAD, Stamps } from './kit';
import { Lives } from './lives';
import type { Level, Look, MakeLook } from './look';
import { CELL, type Memory } from './memory';
import { Spill } from './spill';

const HEAD = `
uniform sampler2D u_spill, u_shade, u_scar;
uniform vec2 u_span, u_cells, u_sun; // u_sun: which way shadows fall
uniform float u_rise, u_full;
// how deep in the shadow of a leaf, blurred: 0..1
float leaf(vec2 p, vec2 c, float a, float len){
  p -= c;
  p = vec2(cos(a) * p.x + sin(a) * p.y, -sin(a) * p.x + cos(a) * p.y);
  float d = len * 0.52, r = sqrt(len * len * 0.25 + d * d);
  float edge = length(vec2(p.x, abs(p.y) + d)) - r;
  return 1.0 - smoothstep(-len * 0.08, len * 0.09, edge);
}
float twig(vec2 w){
  float s = sin(u_time * 0.23) + 0.5 * sin(u_time * 0.41 + 1.0);
  vec2 m = u_map * vec2(0.42 + 0.20 * sin(u_time * 0.031), 0.40 + 0.16 * cos(u_time * 0.026)) + vec2(16.0, 9.0) * s;
  float L = max(u_map.x, u_map.y) * 0.62;
  return max(leaf(w, m, 0.55 + 0.03 * s, L), max(leaf(w, m + vec2(0.62, -0.16) * L, -0.35 + 0.05 * s, L * 0.72), leaf(w, m + vec2(-0.50, 0.44) * L, 1.35 - 0.04 * s, L * 0.6)));
}
float box(vec2 p, vec2 b){ vec2 q = abs(p) - b; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0); }
`;

const FLOOR = 'base = vec3(0.112, 0.118, 0.138);';
/** Nebula is the one thick mist: it has a rule, so it has an edge. */
const NEBULA = 'col = mix(col, vec3(0.215, 0.225, 0.265) * (0.8 + 0.35 * n1 + 0.2 * n2), 0.55 * smoothstep(0.28, 0.80, neb + 0.50 * (n2 - 0.5) + 0.25 * (vnoise(w * 0.07) - 0.5)));';

const END = `
  vec3 sunny = vec3(1.34, 1.08, 0.74), dusk = vec3(0.70, 0.78, 1.0);
  float day = mix(0.34, 1.0, u_rise);
  float leafy = u_full * twig(w);
  if (inside > 0.5) {
    float shade = texture(u_shade, (w + 2.0) / u_cells).r;
    float sun = (1.0 - 0.90 * shade * (1.0 - g_rock)) * (1.0 - 0.46 * leafy * u_rise);
    vec3 light = dusk * mix(0.40, 0.44, u_rise) + sunny * day * sun * 0.74;
    vec4 spill = texture(u_spill, (w + 8.0) / u_span);
    vec4 scar = texture(u_scar, (w + 2.0) / u_cells);
    // the dead leave their color in the floor: flat, dull, darker than the ground
    float stain = smoothstep(0.02, 0.55, scar.a * (0.55 + 0.9 * vnoise(w * 0.24))) * (1.0 - g_rock);
    col = mix(col, mix(vec3(dot(scar.rgb, vec3(0.33))), scar.rgb, 0.6) * 0.15 + 0.012, stain * 0.42);
    vec3 thing = col * mix(vec3(1.0), vec3(2.25, 2.05, 1.72), g_rock);
    col = thing * light;
    // their light: on the floor round them, and on the ledges that face them
    float glow = mix(1.05, 0.72, u_rise);
    float reach = mix(1.0, smoothstep(-30.0, -1.0, g_wd) * 1.7, g_rock);
    col += (thing * 1.5 + 0.022) * spill.rgb * glow * reach;
    // the stone's own edge
    float chip = 3.0 + 3.5 * vnoise(w * 0.09) + 2.0 * vnoise(w * 0.33);
    col += vec3(0.16, 0.15, 0.125) * day * (1.0 - smoothstep(0.0, 2.0, abs(db - chip))) * 0.8;
    col = mix(col, vec3(0.055, 0.060, 0.075) * (0.6 + day), 1.0 - smoothstep(chip - 1.5, chip, db));
  } else {
    // beyond: a garden, never sharp enough to name
    vec2 mid = u_map * 0.5, g = w * 0.0016;
    float a = vnoise(g + 3.0), b = vnoise(g * 2.3 + vec2(9.0, 1.0)), c = vnoise(g * 4.1 + vec2(2.0, 7.0));
    vec3 far = mix(vec3(0.075, 0.105, 0.085), vec3(0.175, 0.185, 0.115), a * 0.7 + 0.3 * b);
    far = mix(far, vec3(0.265, 0.235, 0.150), smoothstep(0.55, 0.95, b) * 0.6);
    far *= 0.72 + 0.5 * c;
    far *= mix(0.42, 1.0, u_rise) * (1.0 - 0.25 * leafy);
    // the slab's side and its shadow on whatever it lies on
    float drop = box(w - mid - u_sun * 60.0, mid);
    far *= 1.0 - 0.72 * (1.0 - smoothstep(-40.0, 95.0, drop));
    float side = box(w - mid - u_sun * 17.0, mid);
    vec3 cut = vec3(0.060, 0.064, 0.078) * (0.55 + 0.75 * day) * (0.75 + 0.5 * vnoise(vec2((w.x + w.y) * 0.16, (w.x - w.y) * 0.02)));
    col = mix(cut, far, smoothstep(-1.0, 1.0, side));
  }
  // dark, slow gradients would band
  col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
`;

/** Mist between you and the slab: thin, high, and it parts over the living. */
const MIST = SCREEN_HEAD + `
uniform sampler2D u_spill;
uniform vec2 u_span;
uniform float u_rise, u_move;
void main(){
  vec2 w = toWorld(v_uv);
  float t = u_move;
  float f = fbm(w * 0.0021 + vec2(t * 0.012, t * 0.005) + 0.5 * vnoise(w * 0.0012 - t * 0.008));
  vec2 e = min(w, u_map - w);
  float on = smoothstep(-160.0, 120.0, min(e.x, e.y));
  float live = texture(u_spill, clamp((w + 8.0) / u_span, 0.0, 1.0)).a * on;
  float a = smoothstep(0.50, 0.74, f) * 0.30 * u_rise * u_rise * (1.0 - 0.9 * smoothstep(0.02, 0.55, live));
  o = vec4(vec3(0.60, 0.64, 0.70) * a, a);
}`;

export const MORNING_GROUND: Patch = {
  head: HEAD, floor: FLOOR, grid: '0.0', nebula: NEBULA, end: END,
  // the neon rim round rock goes: light draws its edge now
  swaps: [['vec3(0.28, 0.40, 0.72) * exp', 'vec3(0.045, 0.048, 0.055) * exp']],
};

const make: MakeLook = (app: AppContext, mem: Memory, level: Level, sound: boolean): Look => {
  const r = app.renderer, cam = app.camera, gl = r.gl;
  const ground = new Ground(r, MORNING_GROUND);
  const mist = new Screen(r).make(MIST);
  const stamps = new Stamps(r), spill = new Spill(gl), shade = new MapTex(gl), scar = new MapTex(gl), lives = new Lives();
  const hooks = new Hooks(r, () => (app.state.game ? { w: app.state.game.world, alpha: app.state.game.session.alpha } : null), null, (_s, _t, b) => {
    if (sink <= 0) return true;
    // from higher up a shot is only the glint where it lands
    const keep = 1 - 0.86 * sink;
    b.x1 = b.x2 + (b.x1 - b.x2) * keep;
    b.y1 = b.y2 + (b.y1 - b.y2) * keep;
    b.a *= 1 - 0.35 * sink;
    hooks.unit(b.x2, b.y2, (1.6 + 1.2 * sink) / css, 255, 236, 205, 130 * sink, 0, 0);
    return true;
  });
  const ear = new Ear(app, { species: 0.75, shells: 0.8, feet: 0.8, garden: 1, step: 10 });
  const finale = new Finale(app);
  ear.setOn(sound);
  ear.setLevel(level);
  let css = 1, sink = 0, drift = 0, shown = -1;
  let rockFor: World['terrain'] | null = null, rock = new Float32Array(1), cols = 1, rows = 1;
  let mask = new Uint8Array(4), sunAt = -1e9, row = -1, sun: [number, number] = [0.7, 0.7], sunT = 0;
  let pixels = new Uint8Array(4);

  /** How long the rocks' shadows are, worked out a few rows a frame. */
  function shadows(w: World): void {
    if (rockFor !== w.terrain) {
      rockFor = w.terrain;
      const { data, tw, th } = bakeTerrain(w.terrain.spec, w.width, w.height);
      cols = tw;
      rows = th;
      rock = new Float32Array(tw * th);
      for (let k = 0; k < rock.length; k++) rock[k] = (data[k * 4] / 255) * 64 - 24;
      mask = new Uint8Array(tw * th * 4);
      sunAt = -1e9;
      row = 0;
      while (row < rows) line();
      shade.put(mask, cols, rows);
      row = -1;
      sunAt = sunT;
      return;
    }
    if (level === 'low') return;
    if (row < 0 && sunT - sunAt > 12) {
      sunAt = sunT;
      row = 0;
    }
    for (let k = 0; row >= 0 && k < 6; k++) {
      line();
      if (row >= rows) {
        shade.put(mask, cols, rows);
        row = -1;
      }
    }
  }
  function line(): void {
    const y = row++;
    for (let x = 0; x < cols; x++) {
      let dark = 0;
      if (rock[y * cols + x] > -2) for (let s = 1; s <= 15; s++) {
        const gx = Math.round(x - sun[0] * s * 1.4), gy = Math.round(y - sun[1] * s * 1.4);
        if (gx < 0 || gy < 0 || gx >= cols || gy >= rows) break;
        // the deeper into the rock, the taller it stands there
        const tall = -rock[gy * cols + gx] * 2.6 + 6;
        if (tall > 6) dark = Math.max(dark, Math.min(1, (tall + 12 - s * 5.6) / 22));
      }
      mask[(y * cols + x) * 4] = Math.max(0, dark) * 255;
    }
  }

  /** The dead's colors, greying once theirs is out. */
  function scars(): void {
    if (shown === mem.version) return;
    shown = mem.version;
    const n = mem.dead.length, c = [0, 0, 0], pal = MATCH_RGB.map((_, f) => [...lives.rgb(f, [120, 118, 114], c)]);
    if (pixels.length !== n * 4) pixels = new Uint8Array(n * 4);
    for (let k = 0, o = 0; k < n; k++, o += 4) {
      const p = pal[mem.whose[k]] ?? c;
      pixels[o] = p[0];
      pixels[o + 1] = p[1];
      pixels[o + 2] = p[2];
      pixels[o + 3] = mem.dead[k];
    }
    scar.put(pixels, mem.cols, mem.rows);
  }

  /** Shadows of nests and dots; a nest is a low mound with a lit hollow. */
  function under(w: World, al: number): void {
    const night = [6, 8, 14];
    for (const n of w.nests) {
      const R = n.r * (1 + 0.1 * (n.level - 1)) * DRAW.nest;
      stamps.add(n.x + sun[0] * R * 0.55, n.y + sun[1] * R * 0.55, R * 1.45, R * 1.12, 0, Math.atan2(sun[1], sun[0]), night, 0.75);
      stamps.add(n.x, n.y, R * 1.02, R * 1.02, 2, 0, [21, 25, 36], 0.94);
      if (n.owner >= 0 && n.owner !== NEUTRAL) stamps.add(n.x, n.y, R * 0.95, R * 0.95, 0, 0, MATCH_RGB[n.owner], 0.42 * Math.max(0.15, n.control));
    }
    const s = bodySize();
    if (s * css > 2.4 && level === 'full') {
      const a = Math.atan2(sun[1], sun[0]), k = Math.min(1, (s * css - 2.4) / 3);
      for (let i = 0; i < w.n; i++) {
        if (!w.alive[i]) continue;
        const x = w.px[i] + (w.x[i] - w.px[i]) * al, y = w.py[i] + (w.y[i] - w.py[i]) * al, z = s * (w.kind[i] === 1 ? 1.5 : 1);
        stamps.add(x + sun[0] * z * 0.55, y + sun[1] * z * 0.55, z * 1.05, z * 0.6, 0, a, night, 0.8 * k);
      }
    }
    stamps.toView(cam);
  }

  return {
    id: 'morning',
    name: "Someone Else's Morning",
    blurb: 'On the ground it is dusk, lit only by the colors. Rise, and it has been morning all along: a stone in a garden, mist, a leaf passing over.',
    reset() {
      shown = -1;
      ear.reset();
      finale.reset();
    },
    tap: (w) => ear.tap(w),
    draw(base, time, dt) {
      const g = app.state.game!, w = g.world, still = stillMotion();
      css = cam.zoom / r.dpr;
      // Tactical's normal play stops at 1.0, so the day has to have come by then; Rush plays further out
      const k = Math.log(css / 3.4) / Math.log(0.72 / 3.4), rise = Math.max(0, Math.min(1, k)) ** 1.15;
      sink = Math.max(0, Math.min(1, (2.4 - css) / 1.5));
      if (!still) drift += dt;
      sunT += dt;
      // the sun comes from the screen's top left, as rock is lit, and swings a little as the match goes
      const a = Math.PI / 4 + 0.35 * Math.sin(sunT * 0.006), rot = cam.rot(r['rotU']);
      const sx = Math.cos(a), sy = Math.sin(a);
      if (row < 0) sun = [rot[0] * sx + rot[1] * sy, -rot[1] * sx + rot[0] * sy];
      lives.update(w, dt);
      const won = finale.update(time);
      spill.update(w, dt, level === 'low' ? 0.2 : 0.08);
      shadows(w);
      scars();
      const cells = [cols * CELL, rows * CELL] as const;
      ground.with(cam, { u_spill: spill.map.tex, u_shade: shade.tex, u_scar: scar.tex }, { u_span: spill.span, u_cells: cells, u_sun: sun, u_rise: rise, u_full: level === 'full' ? 1 : 0 }, () =>
        drawLayered(r, base, {
          shapes: () => under(w, g.session.alpha),
          overlay: () => {
            if (level === 'low' || rise < 0.05) return;
            gl.enable(gl.BLEND);
            gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
            mist.draw(cam, time, r.width, r.height, { u_spill: spill.map.tex }, { u_span: spill.span, u_rise: rise, u_move: drift });
          },
        }),
      );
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
      ground.free();
      for (const t of [spill.map, shade, scar]) t.free();
    },
  };
};
export default make;
