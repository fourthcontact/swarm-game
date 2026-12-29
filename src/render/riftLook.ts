/**
 * Lava rifts (Settings > Display, #456), drawn with any rock style (rockLook.ts): dark crust
 * plates adrift on fire. The plates are the cells of moving points, so cracks
 * open, close and wander; heat runs outward through them; and now and then a
 * plate melts through and sets again. Nothing blinks: every change takes a
 * few seconds. The outline never moves, because the outline is what burns.
 */

/** Plates: each point circles in its square of the grid, at its own pace. */
export const RIFT_HELPERS = `vec2 hash2(vec2 p){
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}
// How far p is from the crack between its plate and the next (0: in it), and the plate's random pair.
float plates(vec2 p, float t, out vec2 id){
  vec2 c = floor(p), f = p - c;
  float d1 = 9.0, d2 = 9.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(i, j), h = hash2(c + g);
    vec2 to = g + 0.5 + 0.38 * sin(t * (0.6 + 0.8 * h.yx) + 6.2832 * h) - f;
    float d = dot(to, to);
    if (d < d1) { d2 = d1; d1 = d; id = h; } else if (d < d2) d2 = d;
  }
  return sqrt(d2) - sqrt(d1);
}
`;

/** A rift's edge is ragged too, as far as the burn on the ground goes: never more than 2 px off. */
export const RAGGED = `    rd += ((vnoise(w * 0.13 + 7.0) - 0.5) * 3.0 + (vnoise(w * 0.4) - 0.5) * 1.6 * near) * (1.0 - smoothstep(5.0, 11.0, abs(rd)));
`;

/** Hotter toward the core, where it burns longest. Far out, where plates are too small to draw, an even red that still beats. */
export const BURN = `    if (rin > 0.0) {
      float heat = smoothstep(2.0, 24.0, depth);
      vec2 wob = vec2(vnoise(w * 0.09), vnoise(w * 0.09 + 40.0));
      // heat comes up in the core and runs out to the rim
      float beat = 0.5 + 0.5 * sin(u_time * 0.55 + depth * 0.16 + 5.0 * vnoise(w * 0.006 + vec2(u_time * 0.035, -u_time * 0.025)) + 2.0 * wob.x);
      float seen = 1.0 - smoothstep(1.8, 4.5, px);
      vec2 id;
      float gap = plates(w / 15.0 + wob * 0.55, u_time * 0.2, id);
      float open = 0.05 + 0.05 * heat + 0.07 * beat * heat;
      float crack = 1.0 - smoothstep(open * 0.35, open + px / 15.0, gap);
      float under = exp(-gap / (0.10 + 0.12 * beat));
      // each plate melts through once in a while, from its edges in
      float melt = smoothstep(0.90, 1.0, sin(u_time * (0.11 + 0.08 * id.y) + 6.2832 * id.x)) * smoothstep(5.0, 14.0, depth);
      float pool = melt * smoothstep(0.75, 0.05, gap - 0.75 * melt);
      crack = mix(0.30, crack, seen);
      under = mix(0.25, under, seen);
      pool = mix(0.06, pool, seen);
      vec3 crust = vec3(0.105, 0.022, 0.026) * (0.60 + 0.5 * id.y * seen + 0.8 * dt.b * near) * (1.0 - 0.35 * dt.g * near);
      vec3 fire = mix(vec3(0.80, 0.09, 0.05), vec3(1.0, 0.44, 0.12), clamp(0.15 + 0.45 * heat * beat + 0.45 * pool, 0.0, 1.0));
      shield = crust + fire * (crack * (0.28 + 0.34 * heat + 0.30 * beat) + under * (0.10 + 0.22 * beat * heat) + pool * 0.42)
        + vec3(1.0, 0.20, 0.13) * rimGlow * (0.10 + 0.08 * beat);
    }
    // heat haze licking off the rim
    col += vec3(0.55, 0.09, 0.05) * exp(-max(rd, 0.0) / 5.0) * (1.0 - rin) * smoothstep(0.35, 0.9, vnoise(w * 0.10 + vec2(u_time * 0.175, -u_time * 0.275))) * 0.45;
`;

/** The rim, dimmed close in as rock's is (EDGE in rockLook.ts). */
export const RIM = '    col += mix(1.0, 0.6, near) * vec3(1.0, 0.30, 0.24) * exp';
