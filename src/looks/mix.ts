/**
 * Glow (#456): the parts of the first three looks the user kept, in one. Dye's
 * colors hold the ground, the dots' own light falls on floor and ledges, fights
 * raise a haze that light shows up in, and a far star rises and sets over it all.
 * Lasers for the quick kinds, beams for the reaching ones. No bodies, no roads:
 * only blasts and heavy fighting mark the ground.
 */
import type { AppContext } from '../app/context';
import { MATCH_RGB } from '../render/palette';
import { SHAPE_VS } from '../render/shaders';
import { groundColors } from '../render/groundColors';
import { Kind } from '../sim/constants';
import type { World } from '../sim/world';
import { stillMotion } from '../ui/common/motion';
import { Glare, Noise } from './cheap';
import { dyeHead, PAINT, QUIET_FS } from './dye';
import { cloudRise, Clouds } from './clouds';
import { shotClock } from './battle';
import { Ear } from './ear';
import { Finale } from './finale';
import { Front } from './front';
import { Ground, type Patch } from './ground';
import { bodySize, Hooks, swapShader, type Shot } from './hooks';
import { drawLayered, makeProgram, Stamps } from './kit';
import { Lives } from './lives';
import type { Level, Look, MakeLook } from './look';
import { CELL, type Memory } from './memory';
import { RockShade } from './shade';
import { lightAt } from './sky';
import { Spill } from './spill';
import { Stain } from './stain';

const head = (low: boolean) => dyeHead(low) + `
uniform sampler2D u_spill, u_shade, u_burnt, u_glare;
uniform vec2 u_span, u_shadeSpan, u_sun;
uniform vec3 u_star;
uniform float u_day, u_move;
`;

const CRATER = `
    // a blast: a low rim that takes the light on one side, a dark floor, dust thrown outward
    vec2 pit = (w + 2.0 + 2.5 * (wb - 0.5)) / u_cells;
    float c = texture(u_burnt, pit).g;
    if (c > 0.004) {
      vec2 e = 3.0 / u_cells;
      vec2 up = vec2(texture(u_burnt, pit + vec2(e.x, 0.0)).g - texture(u_burnt, pit - vec2(e.x, 0.0)).g, texture(u_burnt, pit + vec2(0.0, e.y)).g - texture(u_burnt, pit - vec2(0.0, e.y)).g);
      vec2 away = -up / max(length(up), 0.02);
      float on = (1.0 - g_rift) * (1.0 - 0.8 * g_rock);
      float outer = smoothstep(0.06, 0.18, c) * (1.0 - smoothstep(0.22, 0.27, c)), inner = smoothstep(0.23, 0.30, c) * (1.0 - smoothstep(0.38, 0.62, c));
      float lit = dot(away, u_sun) * (outer - inner), crest = smoothstep(0.15, 0.24, c) * (1.0 - smoothstep(0.25, 0.34, c));
      float rays = smoothstep(0.0, 0.10, c) * (1.0 - smoothstep(0.12, 0.24, c)) * smoothstep(0.50, 0.85, vnoise(away * 6.0 + 40.0));
      col *= 1.0 - on * (0.48 * smoothstep(0.24, 0.50, c) + 0.60 * max(-lit, 0.0));
      col += on * (vec3(0.085, 0.078, 0.074) + star * 0.05) * (1.9 * max(lit, 0.0) + 0.55 * crest + 1.0 * rays);
    }
`;

/** `low`: fewer, cheaper layers of noise, and the shots' light in the same pass. */
const end = (low: boolean) => `
  if (inside > 0.5) {
    // the star: rock stands up in it and throws a shadow; at night the floor is as dark as ever
    float shade = texture(u_shade, (w + 2.0) / u_shadeSpan).r * (1.0 - g_rock);
    float sun = u_day * (1.0 - 0.88 * shade);
    vec3 star = u_star * sun, raw = col;
    // (its brightness only: a blue floor would turn cyan light blue)
    vec3 thing = vec3(dot(col, vec3(0.3, 0.45, 0.25)));
    col *= vec3(0.66, 0.72, 0.92) + star * mix(0.75, 1.5, g_rock);
    col += star * vec3(0.042, 0.044, 0.053) * (1.0 - g_rock);
    // (a rift burns by itself, whatever the hour)
    col = mix(col, raw, g_rift);
    ` + PAINT(0.03, 0.36, 0.16) + `
    vec4 spill = texture(u_spill, (w + 8.0) / u_span);
    // burnt: a hole in the color, with a frayed pale lip
    float ash = texture(u_burnt, at).r * (0.62 + ${low ? '0.55 * wa.y + 0.25 * wb.y' : '0.55 * vnoise(w * 0.055) + 0.25 * vnoise(w * 0.16)'}) * (1.0 - g_rift);
    float hole = smoothstep(0.26, 0.60, ash) * (1.0 - g_rock);
    float lip = smoothstep(0.17, 0.28, ash) * (1.0 - smoothstep(0.30, 0.48, ash)) * (1.0 - g_rock);
    col = mix(col, vec3(0.012, 0.011, 0.013) + star * 0.016, hole * mix(0.50, 0.42, u_high));
    col += vec3(0.105, 0.088, 0.074) * lip * mix(0.40, 0.7, u_high);
` + CRATER + `    // the dots' light on the floor round them, and on the ledges that face them
    // in the thick of a crowd the floor stays darker than the dots on it
    spill.rgb *= 1.0 - 0.60 * spill.a * smoothstep(0.35, 1.0, max(spill.r, max(spill.g, spill.b)));
    float reach = mix(1.0, smoothstep(-30.0, -1.0, g_wd) * 1.7, g_rock);
    float dim = 1.0 - 0.95 * smoothstep(0.40, 1.0, u_high);
    col += (thing * 2.4 + 0.045) * spill.rgb * reach * dim * (1.0 - 0.35 * u_day);
    col += (thing * 1.5 + 0.035) * vec3(1.0, 0.86, 0.66) * front.r * 0.6 * reach * dim;
    // haze over a fight: dark by itself, bright with whatever burns in it
    // (and thin banks of it wander over the rest)
    float bank = 0.30 * smoothstep(0.52, 0.86, ${low ? '0.15 + 0.7 * pair(w * 0.0062 + u_move * vec2(-0.034, -0.016), 0.0).x' : 'vnoise(w * 0.0062 + u_move * vec2(-0.034, -0.016)) * 0.7 + 0.3 * vnoise(w * 0.017 + u_move * vec2(-0.06, 0.02))'});
    float dens = front.g * 1.35 + bank;
    if (dens > 0.01) {
      vec2 q = w * 0.017 + u_move * vec2(-0.150, -0.075);
      float n = ${low ? 'pair(q + 1.3 * pair(q * 0.7 + u_move * 0.09 + 11.0, 0.0).x, 0.0).x' : '0.55 * vnoise(q + 1.3 * vnoise(q * 0.7 + u_move * 0.09 + 11.0)) + 0.45 * vnoise(w * 0.052 + u_move * vec2(-0.13, 0.05))'};
      float a = smoothstep(0.05, 0.62, dens * (0.12 + 1.6 * n)) * mix(0.80, 0.30, u_high) * (1.0 - 0.6 * g_rift);
      vec3 lit = vec3(0.056, 0.060, 0.078) + star * 0.085 + spill.rgb * 0.52 + vec3(1.0, 0.84, 0.62) * front.r * 0.07;
      col = mix(col, lit, a);
    }
  }
${low ? '  vec3 shot = texture(u_glare, gl_FragCoord.xy / u_res).rgb;\n  col += col * shot + shot * 0.17;\n' : ''}  // dark, slow gradients would band
  col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
`;

export const mixGround = (low: boolean): Patch => ({ head: head(low), grid: 'mix(0.7, 0.35, u_high)', end: end(low), border: true });

/** One bolt in this many is a tracer: longer, white, and it lights the ground it flies over. */
const TRACER = 3;
/** lights drawn at once, at most: near the ground each covers a lot of screen */
const LIGHTS = { full: 90, low: 45 };

/** Bolts a second and how much of the way a bolt covers, by kind. A kind that is missing holds a beam. */
const BOLT: Partial<Record<number, { rate: number; len: number; wide: number }>> = {
  [Kind.Dot]: { rate: 3, len: 0.42, wide: 1.9 },
  [Kind.Swift]: { rate: 5, len: 0.34, wide: 1.4 },
};

const DARK = [4, 4, 9];

const make: MakeLook = (app: AppContext, mem: Memory, level: Level, sound: boolean): Look => {
  const r = app.renderer, cam = app.camera, gl = r.gl;
  let ground = new Ground(r, mixGround(level === 'low'));
  const undo = swapShader(r, 'shapePass', makeProgram(gl, SHAPE_VS, QUIET_FS));
  const lives = new Lives(), stain = new Stain(gl, mem, lives), front = new Front(gl), spill = new Spill(gl), stamps = new Stamps(r), shade = new RockShade(gl), noise = new Noise(gl), glare = new Glare(r);
  let clouds = new Clouds(r, level === 'low');
  const hooks = new Hooks(r, () => (app.state.game ? { w: app.state.game.world, alpha: app.state.game.session.alpha } : null), null, ray);
  const ear = new Ear(app, { shells: 0.5, bolts: 0.75, guns: { rate: (k) => BOLT[k]?.rate ?? 1.8, tracer: TRACER }, score: 0.75, step: 8 });
  const finale = new Finale(app);
  ear.setOn(sound);
  ear.setLevel(level);
  /** `high`: how far up into the clouds; `now`: the shots' clock */
  let css = 1, high = 0, now = 0, drift = 0, still = false;
  /** this frame's shots as lights: x, y, reach, strength, r, g, b */
  const lights: number[] = [], share: number[] = [];

  function light(x: number, y: number, reach: number, k: number, b: Shot): void {
    if (lights.length < LIGHTS[level] * 7 && (css > 0.6 || k > 0.3)) lights.push(x, y, reach * (1 + 0.9 * high), k, b.r, b.g, b.b);
  }

  /** What the shots light up: the ground and the haze, and again on the clouds over them. `once`: into Low's small target, which the ground reads. */
  function flash(k0: number, once = false): void {
    const n = lights.length / 7;
    // a crowd's shots share one spot's worth of light: stacked, they would burn it white
    share.length = 0;
    for (let k = 0; k < n; k++) {
      let sum = 0;
      for (let q = 0; q < n; q++) {
        const d = Math.hypot(lights[k * 7] - lights[q * 7], lights[k * 7 + 1] - lights[q * 7 + 1]);
        if (d < 34) sum += lights[q * 7 + 3] * (1 - d / 34);
      }
      share.push(1 / (1 + 0.95 * sum));
    }
    // twice: by the ground's own color, so haze and ledges catch it most, then a little of the shot's
    for (const own of once ? [false] : [false, true]) {
      for (let k = 0; k < n; k++) {
        const o = k * 7, x = lights[o], y = lights[o + 1], reach = lights[o + 2], full = lights[o + 3], cr = lights[o + 4], cg = lights[o + 5], cb = lights[o + 6], pale = own ? 0.1 : 0.3, a = full * share[k] * k0;
        stamps.add(x, y, reach, reach, 0, 0, [cr + (255 - cr) * pale, cg + (255 - cg) * pale, cb + (255 - cb) * pale], own ? a * 0.17 : a);
      }
      stamps.toView(cam, own || once, !own && !once);
    }
  }

  /** Over the clouds: each dot as a point of its own light. */
  function shine(w: World, al: number): void {
    const R = 4.2 / css;
    for (let i = 0; i < w.n; i++) {
      if (!w.alive[i] || w.wild[i]) continue;
      stamps.add(w.px[i] + (w.x[i] - w.px[i]) * al, w.py[i] + (w.y[i] - w.py[i]) * al, R, R, 4, 0, MATCH_RGB[w.owner[i]], 0.8 * high);
    }
    stamps.toView(cam, true);
  }

  /** On the bare ground: the flashes, then a thin dark edge under each dot. */
  function under(w: World, al: number): void {
    if (level === 'full') flash(1);
    // from higher up a dot could sink into its own color: an edge a pixel or two wide, not a shaded area
    const k = Math.min(1, Math.max(0, (2.2 - css) / 1.2));
    if (k <= 0) return;
    const s = bodySize() / 2, edge = 1.2 / css;
    for (let i = 0; i < w.n; i++) {
      if (!w.alive[i] || w.wild[i]) continue;
      const q = s * (w.kind[i] === Kind.Tank ? 1.5 : 1) + edge;
      stamps.add(w.px[i] + (w.x[i] - w.px[i]) * al, w.py[i] + (w.y[i] - w.py[i]) * al, q, q, 2, 0, DARK, 0.5 * k);
    }
    stamps.toView(cam);
  }

  function ray(s: number, _t: number, b: Shot, _k: number, w: World): boolean {
    // from high up the front says it
    const far = Math.max(0.35, Math.min(1, css / 1.4)), bolt = s >= 0 ? BOLT[w.kind[s]] : undefined;
    if (!bolt || still) {
      b.a *= far;
      if (!still) {
        // a beam crackles where it lands, and a pulse runs down it
        const id = s < 0 ? 400 - s : s, beat = 0.5 + 0.5 * Math.sin(now * 23 + id * 2.4) * Math.sin(now * 13.7 + id);
        light(b.x2, b.y2, 17, 0.35 + 0.5 * beat, b);
        const p = (now * 1.8 + id * 0.618) % 1, x = b.x1 + (b.x2 - b.x1) * p, y = b.y1 + (b.y2 - b.y1) * p, l = 0.09;
        hooks.beam(x, y, x + (b.x2 - b.x1) * l * (1 - p), y + (b.y2 - b.y1) * l * (1 - p), 255, 255, 255, 230 * far, b.w * 1.5);
      }
      return true;
    }
    const beat = now * bolt.rate + s * 0.618, p = beat % 1, tracer = (Math.floor(beat) + s) % TRACER === 0;
    if (p > 0.62) return false;
    // out fast, then the tail runs in after the head
    const at = Math.min(1, p / 0.4), head = 1 - (1 - at) * (1 - at), len = tracer ? 0.7 : bolt.len, tail = Math.max(0, head - len) + (at >= 1 ? ((p - 0.4) / 0.22) * len : 0);
    if (tracer) {
      // it flies on past, a little wide: in a melee that is what you see of it
      const X = b.x2 - b.x1, Y = b.y2 - b.y1, q = Math.sin(Math.floor(beat) * 127.1 + s * 311.7) * 43758.5, u = q - Math.floor(q);
      // most stop just behind the target, a few carry on
      const more = 1 + (2 + 13 * u * u * u) / Math.max(8, Math.hypot(X, Y)), off = 0.16 * Math.sin(Math.floor(beat) * 2.4 + s * 7.1);
      b.x2 = b.x1 + (X - Y * off) * more;
      b.y2 = b.y1 + (Y + X * off) * more;
    }
    const dx = b.x2 - b.x1, dy = b.y2 - b.y1, a = Math.max(190, b.a) * far;
    hooks.beam(b.x1 + dx * tail, b.y1 + dy * tail, b.x1 + dx * head, b.y1 + dy * head, b.r, b.g, b.b, a, b.w * bolt.wide * (tracer ? 1.25 : 1));
    // its glow in the air
    hooks.beam(b.x1 + dx * tail, b.y1 + dy * tail, b.x1 + dx * head, b.y1 + dy * head, b.r, b.g, b.b, a * (tracer ? 0.42 : 0.22), b.w * (tracer ? 7 : 4.5));
    // white hot at the front half
    const mid = (tail + head) / 2;
    hooks.beam(b.x1 + dx * mid, b.y1 + dy * mid, b.x1 + dx * head, b.y1 + dy * head, 255, 255, 255, tracer ? 255 * far : a * 0.85, b.w * bolt.wide * (tracer ? 0.95 : 0.6));
    if (p < 0.12) {
      // the muzzle
      hooks.unit(b.x1 + dx * 0.12, b.y1 + dy * 0.12, 3.4 * (1 - p / 0.12) + 1, 255, 250, 235, 210 * far, 0, now * 9 + s);
      light(b.x1, b.y1, tracer ? 24 : 15, (1 - p / 0.12) * 0.9, b);
    } else if (tracer) light(b.x1 + dx * head, b.y1 + dy * head, 26, at < 1 ? 0.75 : 0.95 * (1 - (p - 0.4) / 0.22), b);
    else if (at >= 1) light(b.x2, b.y2, 14, 0.7 * (1 - (p - 0.4) / 0.22), b);
    return false;
  }

  return {
    id: 'mix',
    name: 'Glow',
    blurb: 'Colors hold the ground, and grow bolder as you rise. Dots light what they pass, fights raise a haze, blasts leave craters. From high up, battles glow through clouds. You hear only what is near the middle of the view.',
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
      high = cloudRise(css, cam.fitZoom / r.dpr);
      now = shotClock(now, dt, g.session.paused);
      still = stillMotion();
      if (!still && !g.session.paused) drift += dt;
      lives.update(w, dt);
      const won = finale.update(time), sky = lightAt(w.tick), rot = cam.rot(r['rotU']);
      const low = level === 'low';
      // one of these a frame: together they made a phone miss it
      const busy = front.update(w, dt, g.session.paused) || spill.update(w, dt, low ? 0.2 : 0.08);
      stain.update(w, time, low ? 0.4 : 0.12, busy);
      const fall = shade.update(w, sky.angle, rot, dt, !low && !busy);
      if (low) glare.fill(() => flash(1, true));
      const extra: Record<string, WebGLTexture> = low ? { u_noise: noise.tex, u_glare: glare.tex } : {};
      ground.with(
        cam,
        { u_dye: stain.dye.tex, u_who: stain.who.tex, u_seam: front.map.tex, u_spill: spill.map.tex, u_shade: shade.map.tex, u_burnt: stain.burnt.tex, ...extra },
        { u_cells: [mem.cols * CELL, mem.rows * CELL], u_seamSpan: front.span, u_won: groundColors() ? won : 0, u_winner: stain.winner, u_span: spill.span, u_shadeSpan: shade.cells, u_sun: [-fall[0], -fall[1]], u_star: sky.star, u_day: sky.day, u_move: drift },
        () => drawLayered(r, base, {
          shapes: () => under(w, g.session.alpha),
          overlay: () => {
            if (high < 0.02) return;
            clouds.draw(cam, time, high, { u_spill: spill.map.tex, u_front: front.map.tex, ...extra }, { u_span: spill.span, u_frontSpan: front.span, u_star: sky.star, u_day: sky.day, u_move: drift });
            if (!low) flash(0.55 * high);
            shine(w, g.session.alpha);
          },
        }),
      );
      lights.length = 0;
      ear.update(w, dt, time, won, now);
    },
    setLevel(l) {
      if (l !== level) {
        ground.free();
        clouds.free();
        ground = new Ground(r, mixGround(l === 'low'));
        clouds = new Clouds(r, l === 'low');
      }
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
      clouds.free();
      for (const t of [front.map, spill.map, shade.map, noise, glare]) t.free();
    },
  };
};
export default make;
