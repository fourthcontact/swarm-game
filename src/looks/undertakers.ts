/**
 * The Undertakers (#456), from the wildlife review. Up close every dot is a nervous
 * animal that walks, bites, startles and carries its dead home. From above all that
 * is left is worn threads and grey crumbs on dark ground.
 */
import type { AppContext } from '../app/context';
import { MATCH_RGB } from '../render/palette';
import { UNIT_FS, UNIT_VS, SHAPE_FS, SHAPE_VS } from '../render/shaders';
import { Kind, MAX_UNITS, TICK_HZ, UNIT_RETREAT } from '../sim/index';
import type { World } from '../sim/world';
import { stillMotion } from '../ui/common/motion';
import { Ear } from './ear';
import { Finale } from './finale';
import { Ground, MapTex, type Patch } from './ground';
import { bodySize, Hooks, swapShader, type Dot, type Shot } from './hooks';
import { drawLayered, makeProgram, Stamps } from './kit';
import type { Level, Look, MakeLook } from './look';
import { CELL, HUSKS, type Memory } from './memory';

/** Dots get a front end and turn with it; the glow is turned down so bodies read as bodies. */
const BODY_FS = UNIT_FS.replace(
  '  float sq = max(abs(p.x), abs(p.y));',
  () => `  if (shape < 1.5) { p = vec2(r.x / 1.14, r.y * 1.06); }
  float sq = max(abs(p.x), abs(p.y));`,
)
  .replace('  float core = 1.0 -', () => `  // a dark waist behind the head, so you can see which way it looks
  if (shape < 1.5 && fract(shape) > 0.2) inner *= 1.0 - 0.62 * smoothstep(0.17, 0.08, abs(p.x - 0.30)) * smoothstep(1.0, 0.8, abs(p.y));
  float core = 1.0 -`)
  .replace('* 0.13 * (1.0 - core)', () => '* 0.07 * (1.0 - core)');

/** Nests keep their signs and lose half their glare. */
const DIM_FS = SHAPE_FS.replace('* 0.28 * step(0.0, d);', () => '* 0.10 * step(0.0, d);').replace('  o = vec4(col, 0.0);\n}', () => '  o = vec4(col * (shape == 0 ? 0.72 : 0.86), 0.0);\n}');

/**
 * The ground's memory. r: feet, g: fighting, b: the dead. Colorless, still, dimmer
 * than rock, and only where something walked: bare ground stays bare.
 */
const HEAD = `uniform sampler2D u_marks;
uniform vec2 u_cells;
`;
const END = `  if (inside > 0.5) {
    vec3 m = texture(u_marks, (w + 2.0) / u_cells).rgb;
    float free = 1.0 - g_rock;
    // broken up a little, so a road frays at its edge instead of blurring
    float fray = 0.62 + 0.76 * vnoise(w * 0.21);
    // only heavy traffic shows, so a road is a road and not a plaza
    float road = smoothstep(0.10, 1.0, m.r * fray);
    float churn = smoothstep(0.10, 0.85, m.g * (0.4 + 1.2 * vnoise(w * 0.33 + 9.0)));
    float dead = smoothstep(0.03, 0.8, m.b);
    col += free * vec3(0.092, 0.090, 0.086) * road * (0.75 + 1.9 * u_high);
    col = mix(col, col * 0.40 + vec3(0.034, 0.028, 0.027), free * churn * 0.6 * (1.0 - u_high));
    // from above a battlefield is a pale, scuffed patch
    col += free * vec3(0.230, 0.205, 0.180) * churn * u_high * u_high * 0.75;
    col += free * vec3(0.205, 0.195, 0.180) * dead * (0.10 + 0.75 * u_high);
    // rising, a still haze settles on ground and rock, never on the living
    col = mix(col, vec3(0.036, 0.041, 0.054), 0.55 * u_high * u_high * (1.0 - 0.75 * max(max(road, dead), churn)));
  }
  col *= 1.0 - dot(uv, uv) * 0.25;
`;

const CARRIERS = 40;
/** seconds for the dead to lose their color */
const GREY = 45;
const BONE = [104, 102, 100];

export const UNDERTAKERS_GROUND: Patch = { head: HEAD, grid: '0.55', border: true, end: END };

const make: MakeLook = (app: AppContext, mem: Memory, level: Level, sound: boolean): Look => {
  const r = app.renderer, cam = app.camera, gl = r.gl;
  const ground = new Ground(r, UNDERTAKERS_GROUND);
  const stamps = new Stamps(r), marks = new MapTex(gl);
  let pixels = new Uint8Array(4), shown = -1;
  const undo = [swapShader(r, 'unitPass', makeProgram(gl, UNIT_VS, BODY_FS)), swapShader(r, 'shapePass', makeProgram(gl, SHAPE_VS, DIM_FS))];
  const ear = new Ear(app, { species: 1, shells: 1, feet: 1, rustle: 0.35, step: 14 });
  const finale = new Finale(app);
  ear.setOn(sound);
  ear.setLevel(level);

  // each dot, by slot; a new uid in the slot starts over
  const uid = new Uint32Array(MAX_UNITS), head = new Float32Array(MAX_UNITS), walked = new Float32Array(MAX_UNITS);
  const lx = new Float32Array(MAX_UNITS), ly = new Float32Array(MAX_UNITS), born = new Float32Array(MAX_UNITS), start = new Float32Array(MAX_UNITS), startA = new Float32Array(MAX_UNITS);
  /** the husk a dot carries, + 1 */
  const load = new Int16Array(MAX_UNITS), since = new Float32Array(MAX_UNITS);
  const dead = mem.husks;
  /** each husk's turn, fixed by its place in the ring; a carrier turns its own */
  const ha = Float32Array.from({ length: HUSKS }, (_, h) => (h * 2.399) % 6.283);
  let carrying = 0;
  const cells = new Map<number, number[]>();
  const cellOf = (x: number, y: number) => ((y / 10) | 0) * 4096 + ((x / 10) | 0);
  const alarms: { x: number; y: number; t: number }[] = [];
  let now = 0, dt = 0, still = false, stampIn = 0, first = true, css = 1, body = 1;

  const hooks = new Hooks(r, () => (app.state.game ? { w: app.state.game.world, alpha: app.state.game.session.alpha } : null), dot, ray);

  function dot(i: number, d: Dot, w: World): void {
    if (w.wild[i] || d.shape >= 4) return;
    const x = d.x, y = d.y;
    // (a square with a head: the shader tells it from the pips and beads by this)
    if (w.kind[i] < 2) d.shape += 0.3;
    if (uid[i] !== w.uid[i]) {
      uid[i] = w.uid[i];
      head[i] = Math.atan2(w.vy[i], w.vx[i]);
      walked[i] = (i * 0.618) % 1;
      lx[i] = x;
      ly[i] = y;
      born[i] = first ? -99 : now;
      start[i] = -9;
      load[i] = 0;
    }
    const mx = x - lx[i], my = y - ly[i], step = Math.hypot(mx, my);
    lx[i] = x;
    ly[i] = y;
    if (step < 12) walked[i] += step / Math.max(1.2, d.size * 1.7);
    const fighting = w.engaged[i] !== 0 && w.tgt[i] >= 0, t = w.tgt[i];
    const fast = w.vx[i] * w.vx[i] + w.vy[i] * w.vy[i] > 9;
    let want = head[i];
    if (fighting) want = Math.atan2(w.y[t] - w.y[i], w.x[t] - w.x[i]);
    else if (fast) want = Math.atan2(w.vy[i], w.vx[i]);
    else if (!still) {
      // standing: now and then a short, sudden look somewhere else
      const beat = Math.floor(now / 2.2 + i * 0.37), q = Math.sin(beat * 127.1 + i * 311.7) * 43758.5;
      if ((q - Math.floor(q)) < 0.4) want = head[i] + Math.sin(q) * 0.9 * dt * 9;
    }
    // the fright: heads snap toward where one just died, a ring running outward
    let swell = 0;
    if (!fighting && !still) for (const al of alarms) {
      const ax = al.x - x, ay = al.y - y, dd = Math.hypot(ax, ay);
      const age = now - al.t - dd / 120;
      if (dd < 60 && age > 0 && age < 0.45 && now - start[i] > 2) {
        start[i] = now;
        startA[i] = Math.atan2(ay, ax);
      }
    }
    const fr = now - start[i];
    if (fr < 0.5 && !fighting) {
      want = startA[i];
      swell = Math.sin((Math.min(1, fr / 0.5)) * Math.PI) * 0.14;
    }
    let turn = want - head[i];
    turn -= Math.round(turn / (2 * Math.PI)) * 2 * Math.PI;
    head[i] += turn * Math.min(1, dt * (fr < 0.5 ? 22 : 11));

    const small = d.size * css < 2.5;
    if (!small && !still) {
      const run = w.state[i] === UNIT_RETREAT;
      const s = Math.sin(walked[i] * Math.PI);
      d.angle = head[i] + (fast || fighting ? s * (run ? 0.3 : 0.16) : 0);
      const off = s * d.size * 0.11;
      d.x += -Math.sin(head[i]) * off;
      d.y += Math.cos(head[i]) * off;
      if (fighting) {
        // the lunge: quick in, slow back
        const p = (now * 3.4 + i * 0.618) % 1, k = p < 0.22 ? p / 0.22 : 1 - (p - 0.22) / 0.78;
        d.x += Math.cos(head[i]) * d.size * 0.34 * k;
        d.y += Math.sin(head[i]) * d.size * 0.34 * k;
      }
    } else d.angle = head[i];
    d.size *= 1 + swell;
    // a rout is drama: keep it solid
    if (w.state[i] === UNIT_RETREAT) d.a = 255;
    // callows: the newborn are pale and color up
    const age = now - born[i];
    if (age < 3) {
      const k = 0.45 * (1 - age / 3);
      d.r += (255 - d.r) * k;
      d.g += (255 - d.g) * k;
      d.b += (255 - d.b) * k;
      d.size *= 0.7 + 0.3 * Math.min(1, age / 0.6);
    }
    if (load[i]) {
      const h = load[i] - 1;
      dead.x[h] = d.x + Math.cos(head[i]) * d.size * 1.05;
      dead.y[h] = d.y + Math.sin(head[i]) * d.size * 1.05;
      ha[h] = head[i] + 1.4;
    }
  }

  function ray(s: number, t: number, b: Shot, k: number, w: World): boolean {
    const thin = Math.max(0.5, Math.min(1, css / 2.2));
    // who hits whom: a thread that stays
    hooks.beam(b.x1, b.y1, b.x2, b.y2, b.r, b.g, b.b, b.a * (still ? 0.35 : 0.17), 1.1 * thin);
    if (still) return false;
    // the bite itself: a short dash that snaps across, three or four times a second
    const spear = s >= 0 && w.kind[s] === Kind.Lancer, p = (now * 3.4 + (s < 0 ? k : s) * 0.618) % 1;
    const at = Math.min(1, p / 0.3), len = spear ? 0.55 : 0.34;
    if (p > 0.55) return false;
    const e = 1 - (1 - at) * (1 - at), tail = Math.max(0, e - len) + (at >= 1 ? ((p - 0.3) / 0.25) * len : 0);
    const dx = b.x2 - b.x1, dy = b.y2 - b.y1;
    hooks.beam(b.x1 + dx * tail, b.y1 + dy * tail, b.x1 + dx * e, b.y1 + dy * e, b.r, b.g, b.b, Math.max(170, b.a), b.w * 1.25 * thin);
    return false;
  }

  /** A few times a second: calm dots pick up the dead they step on, and lay them down at home. */
  function carry(w: World): void {
    if (level === 'low') return;
    cells.clear();
    for (let h = 0; h < dead.count; h++) {
      if (dead.state[h] !== 1 || w.tick - dead.t[h] < 6 * TICK_HZ) continue;
      const k = cellOf(dead.x[h], dead.y[h]), c = cells.get(k);
      if (c) c.push(h);
      else cells.set(k, [h]);
    }
    for (let i = 0; i < w.n; i++) {
      if (!w.alive[i]) {
        if (load[i]) drop(i);
        continue;
      }
      if (w.engaged[i]) {
        if (load[i]) drop(i);
        continue;
      }
      if (w.wild[i] || uid[i] !== w.uid[i]) continue;
      if (load[i]) {
        // home: laid just outside the nest's own ground, on the side it came in
        for (const n of w.nests) {
          if (n.owner !== w.owner[i]) continue;
          const dx = w.x[i] - n.x, dy = w.y[i] - n.y, d = Math.hypot(dx, dy), edge = n.r * 1.45;
          if (d > edge * 1.1) continue;
          const h = load[i] - 1, a = Math.atan2(dy, dx) + (Math.random() - 0.5) * 0.5, q = edge * (0.95 + Math.random() * 0.3);
          dead.x[h] = n.x + Math.cos(a) * q;
          dead.y[h] = n.y + Math.sin(a) * q;
          drop(i, 3);
          break;
        }
        if (load[i] && now - since[i] > 60) drop(i);
      } else if (carrying < CARRIERS && now - since[i] > 8) {
        const c = cells.get(cellOf(w.x[i], w.y[i]));
        const at = c?.findIndex((h) => dead.state[h] === 1 && (dead.x[h] - w.x[i]) ** 2 + (dead.y[h] - w.y[i]) ** 2 < 30) ?? -1;
        if (at >= 0) {
          load[i] = c![at] + 1;
          dead.state[c![at]] = 2;
          since[i] = now;
          carrying++;
        }
      }
    }
  }

  /** The ground's memory as a texture: feet, fighting, the dead. */
  function upload(): void {
    if (shown === mem.version) return;
    shown = mem.version;
    const n = mem.feet.length;
    if (pixels.length !== n * 4) pixels = new Uint8Array(n * 4);
    for (let k = 0, o = 0; k < n; k++, o += 4) {
      pixels[o] = mem.feet[k];
      pixels[o + 1] = mem.churn[k];
      pixels[o + 2] = mem.dead[k];
    }
    marks.put(pixels, mem.cols, mem.rows);
  }

  function drop(i: number, to = 1): void {
    const h = load[i] - 1;
    if (dead.state[h] === 2) {
      dead.state[h] = to;
      carrying--;
      ha[h] = Math.random() * Math.PI;
      if (to === 3) mem.bury(dead.x[h], dead.y[h]);
    }
    load[i] = 0;
    since[i] = now;
  }

  function bodies(w: World): void {
    // from high up they are too small to draw one by one: the ground's own grey takes over
    if (css * body < 0.9) return;
    const c = [0, 0, 0];
    for (let h = 0; h < dead.count; h++) {
      if (!dead.state[h]) continue;
      const k = Math.min(1, (w.tick - dead.t[h]) / (GREY * TICK_HZ)), own = MATCH_RGB[dead.owner[h]] ?? BONE;
      for (let q = 0; q < 3; q++) c[q] = BONE[q] + (own[q] * 0.62 - BONE[q]) * 0.75 * (1 - k);
      const s = body * 0.36 * (0.85 + 0.3 * ((h * 0.618) % 1)), a = dead.state[h] === 2 ? 0.95 : 0.85 - 0.25 * k;
      // curled: two short bars at an angle
      const ax = Math.cos(ha[h]), ay = Math.sin(ha[h]);
      stamps.add(dead.x[h] - ax * s * 0.5, dead.y[h] - ay * s * 0.5, s, s * 0.62, 1, ha[h], c, a);
      stamps.add(dead.x[h] + ax * s * 0.6, dead.y[h] + ay * s * 0.6, s * 0.7, s * 0.5, 1, ha[h] + 1.1, c, a);
    }
    stamps.toView(cam);
  }

  function reset(): void {
    carrying = 0;
    // whoever was carrying is someone else now
    for (let h = 0; h < dead.count; h++) if (dead.state[h] === 2) dead.state[h] = 1;
    load.fill(0);
    uid.fill(0);
    alarms.length = 0;
    shown = -1;
    first = true;
    ear.reset();
    finale.reset();
  }

  return {
    id: 'undertakers',
    name: 'Undertakers',
    blurb: 'Every dot is a nervous animal that bites, startles and carries its dead home. From above: worn threads and grey crumbs.',
    reset,
    tap(w) {
      for (let k = 0; k < w.deaths.length; k += 4) {
        const x = w.deaths[k], y = w.deaths[k + 1];
        if (alarms.length < 10 && !alarms.some((a) => Math.abs(a.x - x) + Math.abs(a.y - y) < 25)) alarms.push({ x, y, t: now });
      }
      ear.tap(w);
    },
    draw(base, time, d) {
      const w = app.state.game!.world;
      now = time;
      dt = d;
      still = stillMotion();
      css = cam.zoom / r.dpr;
      body = bodySize();
      while (alarms.length && now - alarms[0].t > 1.2) alarms.shift();
      const won = finale.update(time);
      stampIn += d;
      if (stampIn > 0.12 && !app.state.game!.session.paused) {
        stampIn = 0;
        carry(w);
      }
      upload();
      ground.with(cam, { u_marks: marks.tex }, { u_cells: [mem.cols * CELL, mem.rows * CELL] }, () => drawLayered(r, base, { shapes: () => bodies(w) }));
      first = false;
      ear.update(w, d, time, won);
    },
    setLevel(l) {
      level = l;
      ear.setLevel(l);
    },
    setSound: (on) => ear.setOn(on),
    stop() {
      hooks.stop();
      ear.stop();
      for (const f of undo) f();
      ground.free();
      marks.free();
    },
  };
};
export default make;
